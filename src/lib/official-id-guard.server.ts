import { createHash } from "node:crypto";
import type { Sql } from "@/lib/db";
import { oncePerDb } from "@/lib/db-once";
import { maskNationalId, normalizeDigits, validateIraqiNationalId } from "@/lib/captain-identity";
import { toIraqiPhone } from "@/lib/phone";
import { consumeRate, type RateBucket } from "@/lib/security";
import {
  evaluateOfficialIdPolicy,
  OFFICIAL_ID_GRACE_MS,
  type OfficialIdRecordStatus,
  type OfficialIdStatusView,
} from "@/lib/official-id-guard";
import {
  createSignedVerificationFileUrl,
  decryptPassportNumber,
  encryptPassportNumber,
  ensureResidentVerificationSchema,
  isSafeVaultPath,
  passportBlindHash,
} from "@/lib/resident-verification.server";

const schemaReady = new WeakMap<object, Promise<void>>();
const submitRate = new Map<string, RateBucket>();
const NATIONAL_ID_PATH_RE = /^vault:\/\/resident\/[a-f0-9]{16,32}\/national_id\.(jpg|png|webp)$/;

export type OwnerOfficialIdItem = {
  phone: string;
  name: string;
  harfaaCode: string;
  role: "customer" | "captain" | "owner";
  status: OfficialIdRecordStatus;
  phase: OfficialIdStatusView["phase"];
  teamAllowed: boolean;
  teamAllowedNote: string;
  rejectionReason: string;
  nationalIdDecrypted: string;
  nationalIdMasked: string;
  hasImage: boolean;
  imageSignedUrl: string;
  imageSignedExpiresAt: number;
  registeredAt: number;
  deadlineAt: number;
  remainingMs: number;
  submittedAt: number;
  reviewedAt: number;
  updatedAt: number;
  blocked: boolean;
};

function cleanNote(raw: unknown, max = 240): string {
  return String(raw ?? "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export async function ensureOfficialNationalIdSchema(sql: Sql): Promise<void> {
  await oncePerDb(schemaReady, sql, async () => {
    await sql`
      create table if not exists user_national_id_records (
        phone text primary key,
        role text not null default 'customer',
        registered_at bigint not null,
        deadline_at bigint not null,
        national_id_encrypted text not null default '',
        national_id_hash text unique,
        national_id_masked text not null default '',
        national_id_image_path text not null default '',
        status text not null default 'pending',
        team_allowed boolean not null default false,
        team_allowed_at bigint not null default 0,
        team_allowed_note text not null default '',
        rejection_reason text not null default '',
        submitted_at bigint not null default 0,
        reviewed_at bigint not null default 0,
        updated_at bigint not null
      )
    `;
    await sql`create index if not exists user_national_id_records_status_idx on user_national_id_records (status, deadline_at asc)`;
    await sql`create index if not exists user_national_id_records_team_allowed_idx on user_national_id_records (team_allowed, deadline_at asc)`;
  });
}

async function resolveRegisteredAt(
  sql: Sql,
  phone: string,
  nowMs: number,
): Promise<{ registeredAt: number; role: "customer" | "captain" | "owner" }> {
  const memberRows = await sql<{ role: string; created_at: number }>`
    select role, created_at from members where phone = ${phone} limit 1
  `.catch(() => []);
  const deskRows = await sql<{ purpose: string; created_at: number; rejected_at: number | null }>`
    select purpose, created_at, rejected_at from desk_codes where phone = ${phone} order by created_at asc
  `.catch(() => []);

  const candidates = [
    Number(memberRows[0]?.created_at ?? 0),
    ...deskRows.map((d) => Number(d.created_at ?? 0)),
  ].filter((v) => Number.isFinite(v) && v > 0);

  const registeredAt = candidates.length > 0 ? Math.min(...candidates) : nowMs;
  const hasActiveCaptainDesk = deskRows.some(
    (d) => d.purpose === "captain" && !(Number(d.rejected_at ?? 0) > 0),
  );
  const role: "customer" | "captain" | "owner" =
    memberRows[0]?.role === "owner"
      ? "owner"
      : memberRows[0]?.role === "captain" || hasActiveCaptainDesk
        ? "captain"
        : "customer";
  return { registeredAt, role };
}

export async function readOfficialIdStatusServer(
  sql: Sql,
  phoneRaw: string,
  roleHint?: "customer" | "captain" | "owner",
  nowMs = Date.now(),
): Promise<OfficialIdStatusView> {
  const phone = toIraqiPhone(phoneRaw);
  if (!phone) throw new Error("رقم الهاتف غير صالح.");

  await ensureOfficialNationalIdSchema(sql);
  await ensureResidentVerificationSchema(sql);

  const resolved = await resolveRegisteredAt(sql, phone, nowMs);
  const role = roleHint === "owner" || resolved.role === "owner"
    ? "owner"
    : roleHint === "captain" || resolved.role === "captain"
      ? "captain"
      : "customer";

  if (role === "customer" || role === "owner") {
    return evaluateOfficialIdPolicy({
      phone,
      role,
      registeredAt: resolved.registeredAt,
      nowMs,
      status: "approved",
    });
  }

  const existing = await sql<{
    phone: string;
    role: string;
    registered_at: number;
    national_id_encrypted: string;
    national_id_masked: string;
    national_id_image_path: string;
    status: string;
    team_allowed: boolean;
    team_allowed_note: string;
    rejection_reason: string;
    submitted_at: number;
    reviewed_at: number;
  }>`
    select phone, role, registered_at, national_id_encrypted, national_id_masked,
           national_id_image_path, status, team_allowed, team_allowed_note,
           rejection_reason, submitted_at, reviewed_at
    from user_national_id_records
    where phone = ${phone}
    limit 1
  `;

  let row = existing[0];
  if (!row) {
    const regAt = resolved.registeredAt;
    await sql`
      insert into user_national_id_records (
        phone, role, registered_at, deadline_at, updated_at
      ) values (
        ${phone}, ${role}, ${regAt}, ${regAt + OFFICIAL_ID_GRACE_MS}, ${nowMs}
      )
      on conflict (phone) do nothing
    `;
    const again = await sql<typeof row & {}>`
      select phone, role, registered_at, national_id_encrypted, national_id_masked,
             national_id_image_path, status, team_allowed, team_allowed_note,
             rejection_reason, submitted_at, reviewed_at
      from user_national_id_records
      where phone = ${phone}
      limit 1
    `;
    row = again[0];
  }

  const foreignRows = await sql<{ nationality_type: string; verification_status: string }>`
    select nationality_type, verification_status from user_verifications
    where phone = ${phone}
    limit 1
  `.catch(() => []);
  const isForeignResident =
    foreignRows[0]?.nationality_type === "foreign" &&
    foreignRows[0]?.verification_status === "approved";

  const legacyCaptainRows = await sql<{ status: string; national_id: string }>`
    select status, national_id from captain_identity_forms
    where phone = ${phone}
    limit 1
  `.catch(() => []);
  const legacyCaptainApproved = Boolean(
    legacyCaptainRows[0] &&
    (legacyCaptainRows[0].status === "APPROVED" || legacyCaptainRows[0].status === "AUTO_APPROVED") &&
    validateIraqiNationalId(legacyCaptainRows[0].national_id).ok,
  );

  const recStatus: OfficialIdRecordStatus =
    row?.status === "approved" || row?.status === "submitted" || row?.status === "rejected"
      ? row.status
      : "pending";

  const registeredAt = Number(row?.registered_at ?? resolved.registeredAt) || resolved.registeredAt;
  const maskedFromLegacy = legacyCaptainRows[0]?.national_id
    ? maskNationalId(legacyCaptainRows[0].national_id)
    : "";

  return evaluateOfficialIdPolicy({
    phone,
    role,
    registeredAt,
    nowMs,
    status: recStatus,
    hasNationalIdNumber: Boolean(row?.national_id_encrypted),
    hasNationalIdImage: Boolean(row?.national_id_image_path && NATIONAL_ID_PATH_RE.test(row.national_id_image_path)),
    maskedNationalId: row?.national_id_masked || maskedFromLegacy,
    teamAllowed: Boolean(row?.team_allowed),
    teamAllowedNote: row?.team_allowed_note || "",
    rejectionReason: row?.rejection_reason || "",
    submittedAt: Number(row?.submitted_at ?? 0),
    reviewedAt: Number(row?.reviewed_at ?? 0),
    isForeignResident,
    legacyCaptainApproved,
  });
}

export async function assertOfficialNationalIdAllowedServer(
  sql: Sql,
  phoneRaw: string,
  roleHint?: "customer" | "captain" | "owner",
  nowMs = Date.now(),
): Promise<OfficialIdStatusView> {
  const status = await readOfficialIdStatusServer(sql, phoneRaw, roleHint, nowMs);
  if (status.blocked) {
    if (status.phase === "CAPTAIN_ID_REQUIRED") {
      throw new Error(
        "مطلوب إرفاق الرقم الوطني وصورة البطاقة الوطنية لفتح حساب الكابتن فوراً، إلا إذا سمح فريق حرفة بذلك أو تجاهل الموافقة.",
      );
    }
    throw new Error(
      "ملفك ناقص: سيتوقف حسابك إن لم تكمل التسجيل الرسمي. انتهت مهلة الثلاثة أيام لرفع الرقم الوطني، وقد رفض النظام الطلب — أكمل رفع الرقم الوطني في الإعدادات أو اطلب سماح فريق حرفة.",
    );
  }
  return status;
}

export async function hasCaptainOfficialIdOrTeamBypassServer(
  sql: Sql,
  phoneRaw: string,
  nowMs = Date.now(),
): Promise<boolean> {
  const status = await readOfficialIdStatusServer(sql, phoneRaw, "captain", nowMs);
  return !status.blocked;
}

async function storeNationalIdRecord(
  sql: Sql,
  input: {
    phone: string;
    role: "customer" | "captain" | "owner";
    deviceHash: string;
    nationalId: string;
    nationalIdImagePath: string;
    nowMs: number;
    auditDetailPrefix: string;
  },
): Promise<{ masked: string }> {
  const check = validateIraqiNationalId(input.nationalId);
  if (!check.ok) {
    throw new Error(check.issue);
  }
  const cleanId = normalizeDigits(check.clean);
  const imagePath = String(input.nationalIdImagePath ?? "").trim();
  if (!NATIONAL_ID_PATH_RE.test(imagePath) || !isSafeVaultPath(imagePath)) {
    throw new Error("يرجى رفع صورة البطاقة الوطنية (JPG أو PNG أو WEBP) أولاً.");
  }

  await ensureOfficialNationalIdSchema(sql);
  await ensureResidentVerificationSchema(sql);

  const fileRows = await sql<{
    storage_path: string;
    phone: string;
    slot: string;
    device_hash: string;
  }>`
    select storage_path, phone, slot, device_hash
    from private_verification_files
    where storage_path = ${imagePath}
    limit 1
  `;
  const file = fileRows[0];
  if (!file || file.phone !== input.phone || file.slot !== "national_id") {
    throw new Error("صورة البطاقة الوطنية غير صالحة أو لا تطابق رقم الهاتف.");
  }
  if (file.device_hash && input.deviceHash && file.device_hash !== input.deviceHash) {
    throw new Error("صورة البطاقة الوطنية مرفوعة من جهاز آخر.");
  }

  const idHash = await passportBlindHash(sql, `iq_nid:${cleanId}`);
  const dupRecord = await sql<{ phone: string }>`
    select phone from user_national_id_records
    where national_id_hash = ${idHash} and phone <> ${input.phone}
    limit 1
  `;
  if (dupRecord[0]) {
    throw new Error("هذا الرقم الوطني مسجّل مسبقاً لحساب آخر.");
  }

  const dupLegacy = await sql<{ phone: string }>`
    select phone from captain_identity_forms
    where national_id = ${cleanId} and phone <> ${input.phone}
    limit 1
  `.catch(() => []);
  if (dupLegacy[0]) {
    throw new Error("هذا الرقم الوطني مسجّل مسبقاً في استمارة حساب آخر.");
  }

  const encrypted = await encryptPassportNumber(sql, cleanId);
  const masked = maskNationalId(cleanId);
  const resolved = await resolveRegisteredAt(sql, input.phone, input.nowMs);
  const effectiveRole = input.role === "owner" ? "owner" : input.role === "captain" ? "captain" : resolved.role;

  await sql`
    insert into user_national_id_records (
      phone, role, registered_at, deadline_at,
      national_id_encrypted, national_id_hash, national_id_masked,
      national_id_image_path, status, rejection_reason, submitted_at, updated_at
    ) values (
      ${input.phone}, ${effectiveRole}, ${resolved.registeredAt}, ${resolved.registeredAt + OFFICIAL_ID_GRACE_MS},
      ${encrypted}, ${idHash}, ${masked},
      ${imagePath}, 'submitted', '', ${input.nowMs}, ${input.nowMs}
    )
    on conflict (phone) do update set
      role = excluded.role,
      national_id_encrypted = excluded.national_id_encrypted,
      national_id_hash = excluded.national_id_hash,
      national_id_masked = excluded.national_id_masked,
      national_id_image_path = excluded.national_id_image_path,
      status = 'submitted',
      rejection_reason = '',
      submitted_at = ${input.nowMs},
      updated_at = ${input.nowMs}
  `;

  await sql`
    delete from private_verification_files
    where phone = ${input.phone}
      and slot = 'national_id'
      and storage_path <> ${imagePath}
  `.catch(() => undefined);

  void import("@/lib/security-rate.server")
    .then((m) =>
      m.appendShieldAuditLog(sql, {
        actor: input.phone,
        category: "official-national-id",
        action: "national_id_uploaded",
        target: input.phone,
        ok: true,
        detail: `${input.auditDetailPrefix} · ${effectiveRole} · masked:${masked}`,
      }),
    )
    .catch(() => undefined);

  return { masked };
}

export async function attachCaptainNationalIdDuringRegistrationServer(
  sql: Sql,
  input: {
    phone: string;
    deviceHash: string;
    nationalId: string;
    nationalIdImagePath: string;
    nowMs?: number;
  },
): Promise<{ masked: string }> {
  const phone = toIraqiPhone(input.phone);
  if (!phone) throw new Error("رقم الهاتف غير صالح.");
  const now = input.nowMs ?? Date.now();
  return storeNationalIdRecord(sql, {
    phone,
    role: "captain",
    deviceHash: input.deviceHash,
    nationalId: input.nationalId,
    nationalIdImagePath: input.nationalIdImagePath,
    nowMs: now,
    auditDetailPrefix: "captain_signup",
  });
}

async function verifyAuthenticatedOwnerOfPhone(
  phoneRaw: string,
  deviceKey: string,
): Promise<{ phone: string; role: "customer" | "captain" | "owner"; deviceHash: string }> {
  const clean = toIraqiPhone(phoneRaw);
  const { readActor, openCaptain, openCustomer, requireActor } = await import("@/lib/access.server");
  const session = await readActor().catch(() => null);
  const deviceHash = deviceKey ? createHash("sha256").update(deviceKey).digest("hex") : "";

  if (session?.phone && (!clean || session.phone === clean)) {
    return {
      phone: session.phone,
      role: session.role,
      deviceHash: session.deviceHash || deviceHash,
    };
  }
  if (!clean) throw new Error("يرجى تسجيل الدخول بحسابك أولاً.");
  if (!deviceKey) throw new Error("تعذر التحقق من جلسة جهازك.");

  try {
    const cust = await openCustomer(clean, deviceKey);
    return { phone: cust.phone, role: cust.role, deviceHash: cust.deviceHash };
  } catch {
    try {
      const cap = await openCaptain(clean, deviceKey);
      return { phone: cap.phone, role: cap.role, deviceHash: cap.deviceHash };
    } catch {
      const act = await requireActor(deviceKey, clean);
      return { phone: act.phone, role: act.role, deviceHash: act.deviceHash };
    }
  }
}

export async function readMyOfficialIdStatusServer(input: {
  phone: string;
  deviceKey: string;
}): Promise<OfficialIdStatusView> {
  const actor = await verifyAuthenticatedOwnerOfPhone(input.phone, input.deviceKey);
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  return readOfficialIdStatusServer(sql, actor.phone, actor.role);
}

export async function submitMyOfficialNationalIdServer(input: {
  phone: string;
  deviceKey: string;
  nationalId: string;
  nationalIdImagePath: string;
}): Promise<OfficialIdStatusView> {
  const actor = await verifyAuthenticatedOwnerOfPhone(input.phone, input.deviceKey);
  const now = Date.now();
  const rate = consumeRate(submitRate, actor.phone, 8, 10 * 60 * 1000, now);
  if (!rate.ok) {
    throw new Error("محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.");
  }

  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const { masked } = await storeNationalIdRecord(sql, {
    phone: actor.phone,
    role: actor.role,
    deviceHash: actor.deviceHash,
    nationalId: input.nationalId,
    nationalIdImagePath: input.nationalIdImagePath,
    nowMs: now,
    auditDetailPrefix: "profile_upload",
  });

  // If this user has a pending captain desk registration waiting on National ID, open it immediately!
  const pendingCaptainDesk = await sql<{ phone: string }>`
    select phone from desk_codes
    where phone = ${actor.phone}
      and purpose = 'captain'
      and coalesce(approved_at, 0) <= 0
      and coalesce(rejected_at, 0) <= 0
    limit 1
  `.catch(() => []);
  if (pendingCaptainDesk[0]) {
    const { getForeignVerificationBlock } = await import("@/lib/resident-verification.server");
    const foreignBlock = await getForeignVerificationBlock(sql, actor.phone).catch(() => null);
    if (!foreignBlock) {
      const { sealRegistration } = await import("@/lib/access.server");
      await sealRegistration(sql, { phone: actor.phone, purpose: "captain" }, input.deviceKey).catch(() => undefined);
    }
  }

  void import("@/lib/push-dispatch.server")
    .then(({ alertPhones }) =>
      import("@/lib/admin-phone.server").then(({ ADMIN_PHONE }) =>
        alertPhones([ADMIN_PHONE], {
          title: "رفع الرقم الوطني من مستخدم",
          body: `أكمل المستخدم ${actor.phone} رفع الرقم الوطني وصورة البطاقة الوطنية (${masked}).`,
          url: "/owner",
        }),
      ),
    )
    .catch(() => undefined);

  return readOfficialIdStatusServer(sql, actor.phone, actor.role, now);
}

export async function listOwnerOfficialIdsServer(): Promise<OwnerOfficialIdItem[]> {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("official-ids");
  await ensureOfficialNationalIdSchema(sql);
  await ensureResidentVerificationSchema(sql);

  const now = Date.now();
  // Ensure existing captains without a record row yet appear cleanly for Owner oversight
  const captainMembers = await sql<{ phone: string; name: string; role: string; created_at: number }>`
    select phone, name, role, created_at
    from members
    where trashed_at is null and role = 'captain'
    order by created_at desc
    limit 200
  `.catch(() => []);

  for (const m of captainMembers) {
    const regAt = Number(m.created_at) > 0 ? Number(m.created_at) : now;
    await sql`
      insert into user_national_id_records (
        phone, role, registered_at, deadline_at, updated_at
      ) values (
        ${m.phone}, 'captain', ${regAt}, ${regAt + OFFICIAL_ID_GRACE_MS}, ${now}
      )
      on conflict (phone) do update set role = 'captain'
    `.catch(() => undefined);
  }

  // Also ensure captains pending in desk_codes (waiting because National ID is missing) appear in the Owner queue
  const pendingCaptainDesk = await sql<{ phone: string; name: string; created_at: number }>`
    select phone, name, created_at
    from desk_codes
    where purpose = 'captain'
      and coalesce(rejected_at, 0) <= 0
    order by created_at desc
    limit 120
  `.catch(() => []);

  const deskNameByPhone = new Map<string, string>();
  for (const d of pendingCaptainDesk) {
    if (d.name) deskNameByPhone.set(d.phone, d.name);
    const regAt = Number(d.created_at) > 0 ? Number(d.created_at) : now;
    await sql`
      insert into user_national_id_records (
        phone, role, registered_at, deadline_at, updated_at
      ) values (
        ${d.phone}, 'captain', ${regAt}, ${regAt + OFFICIAL_ID_GRACE_MS}, ${now}
      )
      on conflict (phone) do update set role = 'captain'
    `.catch(() => undefined);
  }

  const { backfillMissingHarfaaCodesServer, getHarfaaCodesMapServer } = await import(
    "@/lib/harfaa-code.server"
  );
  await backfillMissingHarfaaCodesServer(sql, now).catch(() => undefined);
  const codesMap = await getHarfaaCodesMapServer(sql).catch(() => new Map<string, string>());

  const rows = await sql<{
    phone: string;
    role: string;
    registered_at: number;
    deadline_at: number;
    national_id_encrypted: string;
    national_id_masked: string;
    national_id_image_path: string;
    status: string;
    team_allowed: boolean;
    team_allowed_note: string;
    rejection_reason: string;
    submitted_at: number;
    reviewed_at: number;
    updated_at: number;
    member_name: string | null;
  }>`
    select r.phone, r.role, r.registered_at, r.deadline_at,
           r.national_id_encrypted, r.national_id_masked, r.national_id_image_path,
           r.status, r.team_allowed, r.team_allowed_note, r.rejection_reason,
           r.submitted_at, r.reviewed_at, r.updated_at,
           m.name as member_name
    from user_national_id_records r
    left join members m on m.phone = r.phone
    where r.role = 'captain'
      and coalesce(m.role, 'captain') <> 'owner'
    order by
      case
        when r.status = 'submitted' then 0
        when r.team_allowed = false and r.status in ('pending', 'rejected') then 0
        when r.status in ('pending', 'rejected') then 1
        else 2
      end,
      r.updated_at desc
    limit 200
  `;

  const out: OwnerOfficialIdItem[] = [];
  for (const row of rows) {
    const policy = await readOfficialIdStatusServer(sql, row.phone, "captain", now);
    let nationalIdDecrypted = "";
    if (row.national_id_encrypted) {
      nationalIdDecrypted = await decryptPassportNumber(sql, row.national_id_encrypted).catch(() => "");
    }
    let imageSignedUrl = "";
    let imageSignedExpiresAt = 0;
    if (row.national_id_image_path && NATIONAL_ID_PATH_RE.test(row.national_id_image_path)) {
      const signed = await createSignedVerificationFileUrl(sql, row.national_id_image_path, now).catch(() => null);
      if (signed) {
        imageSignedUrl = signed.url;
        imageSignedExpiresAt = signed.expiresAt;
      }
    }
    const cleanPhone = toIraqiPhone(row.phone) || row.phone;
    out.push({
      phone: row.phone,
      name: row.member_name || deskNameByPhone.get(row.phone) || "بدون اسم",
      harfaaCode: codesMap.get(`${cleanPhone}:captain`) || "",
      role: "captain",
      status: policy.status,
      phase: policy.phase,
      teamAllowed: policy.teamAllowed,
      teamAllowedNote: policy.teamAllowedNote,
      rejectionReason: policy.rejectionReason,
      nationalIdDecrypted,
      nationalIdMasked: policy.maskedNationalId,
      hasImage: policy.hasImage,
      imageSignedUrl,
      imageSignedExpiresAt,
      registeredAt: policy.registeredAt,
      deadlineAt: policy.deadlineAt,
      remainingMs: policy.remainingMs,
      submittedAt: policy.submittedAt,
      reviewedAt: policy.reviewedAt,
      updatedAt: Number(row.updated_at ?? 0),
      blocked: policy.blocked,
    });
  }
  return out;
}

export async function decideOwnerOfficialIdServer(input: {
  phone: string;
  action: "allow_team" | "revoke_team" | "approve" | "reject";
  note?: string;
}): Promise<{ ok: true }> {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("official-ids");
  await ensureOfficialNationalIdSchema(sql);

  const phone = toIraqiPhone(input.phone);
  if (!phone) throw new Error("رقم الهاتف غير صالح.");

  const now = Date.now();
  const note = cleanNote(input.note, 240);
  const resolved = await resolveRegisteredAt(sql, phone, now);

  await sql`
    insert into user_national_id_records (
      phone, role, registered_at, deadline_at, updated_at
    ) values (
      ${phone}, ${resolved.role}, ${resolved.registeredAt}, ${resolved.registeredAt + OFFICIAL_ID_GRACE_MS}, ${now}
    )
    on conflict (phone) do nothing
  `;

  let noticeBody = "";
  const isCaptain = resolved.role === "captain";
  if (input.action === "allow_team") {
    await sql`
      update user_national_id_records
      set team_allowed = true,
          team_allowed_at = ${now},
          team_allowed_note = ${note || (isCaptain ? "سماح وتجاهل الموافقة من فريق حرفة" : "")},
          updated_at = ${now}
      where phone = ${phone}
    `;
    if (isCaptain) {
      const { getForeignVerificationBlock } = await import("@/lib/resident-verification.server");
      const foreignBlock = await getForeignVerificationBlock(sql, phone).catch(() => null);
      if (!foreignBlock) {
        const pendingCaptain = await sql<{ phone: string }>`
          select phone from desk_codes
          where phone = ${phone} and purpose = 'captain' and coalesce(rejected_at, 0) <= 0
          limit 1
        `.catch(() => []);
        if (pendingCaptain[0]) {
          const { sealRegistration } = await import("@/lib/access.server");
          await sealRegistration(sql, { phone, purpose: "captain" }).catch(() => undefined);
          await sql`update desk_codes set reviewed_at = ${now} where phone = ${phone} and purpose = 'captain'`.catch(() => undefined);
        }
      }
    }
    noticeBody = note
      ? `سمح فريق حرفة لحسابك بفتح الحساب ومواصلة الطلبات: ${note}`
      : isCaptain
        ? "سمح فريق حرفة لحسابك ككابتن بفتح الحساب والعمل فوراً وتجاوز شرط الرقم الوطني."
        : "سمح فريق حرفة لحسابك بمواصلة استخدام التطبيق والطلبات رغم مهلة الرقم الوطني.";
  } else if (input.action === "revoke_team") {
    await sql`
      update user_national_id_records
      set team_allowed = false,
          team_allowed_note = ${note},
          updated_at = ${now}
      where phone = ${phone}
    `;
    noticeBody = "انتهى استثناء فريق حرفة المؤقت. يرجى رفع الرقم الوطني من الإعدادات لإبقاء الحساب فعّالاً.";
  } else if (input.action === "approve") {
    await sql`
      update user_national_id_records
      set status = 'approved',
          rejection_reason = '',
          reviewed_at = ${now},
          updated_at = ${now}
      where phone = ${phone}
    `;
    if (isCaptain) {
      const { getForeignVerificationBlock } = await import("@/lib/resident-verification.server");
      const foreignBlock = await getForeignVerificationBlock(sql, phone).catch(() => null);
      if (!foreignBlock) {
        const pendingCaptain = await sql<{ phone: string }>`
          select phone from desk_codes
          where phone = ${phone} and purpose = 'captain' and coalesce(rejected_at, 0) <= 0
          limit 1
        `.catch(() => []);
        if (pendingCaptain[0]) {
          const { sealRegistration } = await import("@/lib/access.server");
          await sealRegistration(sql, { phone, purpose: "captain" }).catch(() => undefined);
          await sql`update desk_codes set reviewed_at = ${now} where phone = ${phone} and purpose = 'captain'`.catch(() => undefined);
        }
      }
    }
    noticeBody = "تمت الموافقة الرسمية على رقمك الوطني واكتمل توثيق ملفك الشخصي في حرفة.";
  } else {
    if (note.length < 3) {
      throw new Error("اكتب سبب الرفض (3 أحرف على الأقل) ليصل للمستخدم.");
    }
    await sql`
      update user_national_id_records
      set status = 'rejected',
          rejection_reason = ${note},
          team_allowed = false,
          reviewed_at = ${now},
          updated_at = ${now}
      where phone = ${phone}
    `;
    noticeBody = `رُفض ملف الرقم الوطني: ${note}. افتح ملفك الشخصي في الإعدادات وأعد رفع البطاقة الوطنية بشكل واضح.`;
  }

  await sql`
    create table if not exists admin_notices (
      id text primary key,
      phone text not null,
      title text not null,
      body text not null,
      created_at bigint not null
    )
  `.catch(() => undefined);

  await sql`
    insert into admin_notices (id, phone, title, body, created_at)
    values (${`nid-${input.action}-${phone}-${now}`.slice(0, 80)}, ${phone}, ${"إدارة فريق حرفة"}, ${noticeBody}, ${now})
    on conflict (id) do update set body = excluded.body, created_at = excluded.created_at
  `.catch(() => undefined);

  void import("@/lib/security-rate.server")
    .then((m) =>
      m.appendShieldAuditLog(sql, {
        actor: "owner",
        category: "official-national-id",
        action: `owner_${input.action}`,
        target: phone,
        ok: true,
        detail: note || input.action,
      }),
    )
    .catch(() => undefined);

  void import("@/lib/push-dispatch.server")
    .then(({ alertPhones }) =>
      alertPhones([phone], {
        title: "تحديث التسجيل الرسمي في حرفة",
        body: noticeBody,
        url: "/settings",
      }),
    )
    .catch(() => undefined);

  return { ok: true as const };
}
