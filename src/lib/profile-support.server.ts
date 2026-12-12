import { randomBytes } from "node:crypto";
import { toIraqiPhone } from "@/lib/phone";
import { consumeRate, type RateBucket } from "@/lib/security";
import {
  cleanFullName,
  evaluateCaptainIdentityForm,
  maskNationalId,
  normalizeDigits,
  type CaptainIdentityStatus,
} from "@/lib/captain-identity";
import type { Sql } from "@/lib/db";
import { fileState, nationalFingerprint, type FileState } from "@/lib/identity-dossier";

const schemaReady = new WeakMap<object, Promise<void>>();
const supportRate = new Map<string, RateBucket>();
const identityRate = new Map<string, RateBucket>();

export type CaptainIdentityRecord = {
  phone: string;
  fullName: string;
  nationalId: string;
  tradeId: string;
  cityId: string;
  address: string;
  age: number | null;
  years: number;
  bio: string;
  photo: string;
  status: CaptainIdentityStatus | "NONE";
  issues: string[];
  ownerNote: string;
  submittedAt: number;
  reviewedAt: number;
  hasForm: boolean;
  publicCode?: string;
  harfaaCode?: string;
  fileState?: FileState;
  expiresAt?: number;
};

export type SupportMessageItem = {
  id: string;
  phone: string;
  role: "customer" | "captain";
  senderName: string;
  direction: "user" | "team";
  body: string;
  readByOwner: boolean;
  createdAt: number;
};

export type SupportThread = {
  phone: string;
  role: "customer" | "captain";
  senderName: string;
  unreadCount: number;
  lastAt: number;
  messages: SupportMessageItem[];
};

function cleanText(raw: unknown, max: number) {
  return String(raw ?? "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function cleanPhoto(raw: unknown) {
  const value = String(raw ?? "").trim();
  if (!value) return "";
  if (value.length > 160_000) throw new Error("حجم الصورة كبير جداً. اختر صورة أصغر.");
  if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(value)) {
    throw new Error("صيغة الصورة غير مدعومة.");
  }
  return value;
}

function parseIssues(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((x) => String(x)).filter(Boolean);
  try {
    const parsed = JSON.parse(String(raw ?? "[]"));
    return Array.isArray(parsed) ? parsed.map((x) => String(x)).filter(Boolean) : [];
  } catch {
    return [];
  }
}

export async function ensureProfileSupportTables(sql: Sql) {
  const { oncePerDb } = await import("@/lib/db");
  await oncePerDb(schemaReady, sql, async () => {
    await sql`
      create table if not exists captain_identity_forms (
        phone text primary key,
        full_name text not null,
        national_id text not null,
        trade_id text not null default '',
        city_id text not null default '',
        address text not null default '',
        age integer,
        years integer not null default 0,
        bio text not null default '',
        photo text not null default '',
        status text not null default 'NEEDS_REVIEW',
        issues text not null default '[]',
        owner_note text not null default '',
        submitted_at bigint not null,
        reviewed_at bigint not null default 0
      )
    `;
    await sql`create index if not exists captain_identity_forms_status_idx on captain_identity_forms (status, submitted_at desc)`;
    await sql`
      create table if not exists support_messages (
        id text primary key,
        phone text not null,
        role text not null,
        sender_name text not null default '',
        direction text not null,
        body text not null,
        read_by_owner boolean not null default false,
        created_at bigint not null
      )
    `;
    await sql`create index if not exists support_messages_phone_idx on support_messages (phone, created_at desc)`;
    await sql`create index if not exists support_messages_unread_idx on support_messages (read_by_owner, created_at desc)`;
    await sql`
      create table if not exists admin_notices (
        id text primary key,
        phone text not null,
        title text not null,
        body text not null,
        created_at bigint not null
      )
    `;
  });
}

async function verifyUserActor(
  phoneRaw: string,
  deviceKey: string,
  wantRole: "customer" | "captain",
) {
  const clean = toIraqiPhone(phoneRaw);
  const { readActor, openCaptain, openCustomer, requireActor } = await import("@/lib/access.server");
  const session = await readActor().catch(() => null);
  if (session?.phone && (!clean || session.phone === clean)) {
    if (wantRole === "captain" && session.role !== "captain" && session.role !== "owner") {
      throw new Error("هذه الاستمارة مخصصة للكابتن فقط.");
    }
    return { phone: session.phone, role: session.role };
  }
  if (!clean) throw new Error("يرجى تسجيل الدخول بحسابك أولاً.");
  if (!deviceKey) throw new Error("تعذر التحقق من جلسة جهازك. أعد فتح حسابك أولاً.");
  if (wantRole === "captain") {
    const actor = await openCaptain(clean, deviceKey);
    return { phone: actor.phone, role: actor.role };
  }
  try {
    const actor = await openCustomer(clean, deviceKey);
    return { phone: actor.phone, role: actor.role };
  } catch {
    const actor = await requireActor(deviceKey, clean);
    return { phone: actor.phone, role: actor.role };
  }
}

async function applyVerifiedCaptainProfile(
  sql: Sql,
  data: {
    phone: string;
    fullName: string;
    tradeId: string;
    cityId: string;
    address: string;
    age: number | null;
    photo: string;
  },
  now: number,
) {
  await sql`
    update members
    set
      name = case when ${data.fullName} <> '' then ${data.fullName} else name end,
      trade_id = case when ${data.tradeId} <> '' then ${data.tradeId} else trade_id end,
      city_id = case when ${data.cityId} <> '' then ${data.cityId} else city_id end,
      address = case when ${data.address} <> '' then ${data.address} else address end,
      age = case when ${data.age} is not null then ${data.age} else age end,
      photo = case when ${data.photo} <> '' then ${data.photo} else photo end,
      updated_at = ${now}
    where phone = ${data.phone}
  `.catch(() => undefined);

  if (data.tradeId) {
    await sql`
      update captain_settings
      set craft_id = ${data.tradeId}
      where captain_id = ${data.phone}
    `.catch(() => undefined);
  }

  if (data.fullName) {
    await sql`
      update desk_codes
      set name = ${data.fullName}
      where phone = ${data.phone} and purpose = 'captain'
    `.catch(() => undefined);
  }
}

export async function readCaptainIdentityProfileServer(input: {
  phone: string;
  deviceKey: string;
}): Promise<CaptainIdentityRecord> {
  const actor = await verifyUserActor(input.phone, input.deviceKey, "captain");
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await ensureProfileSupportTables(sql);

  const forms = await sql<{
    phone: string;
    full_name: string;
    national_id: string;
    trade_id: string;
    city_id: string;
    address: string;
    age: number | null;
    years: number;
    bio: string;
    photo: string;
    status: string;
    issues: string;
    owner_note: string;
    submitted_at: number;
    reviewed_at: number;
  }>`
    select phone, full_name, national_id, trade_id, city_id, address, age, years, bio, photo,
           status, issues, owner_note, submitted_at, reviewed_at
    from captain_identity_forms
    where phone = ${actor.phone}
    limit 1
  `;

  const row = forms[0];
  const { bindNationalId, ensurePersonCode, maybeRenewalNotice } = await import("@/lib/identity-dossier.server");
  const publicCode = await ensurePersonCode(sql, actor.phone, "captain");
  const link = await sql<{ national_id: string; expires_at: number }>`
    select national_id, expires_at from identity_links where phone = ${actor.phone} limit 1
  `.catch(() => [] as { national_id: string; expires_at: number }[]);
  const linkedId = String(link[0]?.national_id ?? "").replace(/\D/g, "");
  if (row && /^\d{12}$/.test(row.national_id) && !/^\d{12}$/.test(linkedId)) {
    const verified = row.status === "APPROVED" || row.status === "AUTO_APPROVED";
    await bindNationalId(sql, actor.phone, row.national_id, verified ? Number(row.reviewed_at) || Number(row.submitted_at) || Date.now() : 0);
  }
  await maybeRenewalNotice(sql, actor.phone);
  const fresh = await sql<{ national_id: string; expires_at: number }>`
    select national_id, expires_at from identity_links where phone = ${actor.phone} limit 1
  `.catch(() => link);
  const ownId = String(fresh[0]?.national_id ?? "").replace(/\D/g, "");
  const expiresAt = Number(fresh[0]?.expires_at) || 0;
  const identity = {
    publicCode,
    fileState: fileState(expiresAt),
    expiresAt,
  };
  if (row) {
    const status = (
      row.status === "AUTO_APPROVED" ||
      row.status === "APPROVED" ||
      row.status === "REJECTED" ||
      row.status === "NEEDS_REVIEW"
        ? row.status
        : "NEEDS_REVIEW"
    ) as CaptainIdentityStatus;
    return {
      phone: row.phone,
      fullName: row.full_name || "",
      nationalId: /^\d{12}$/.test(ownId) ? ownId : row.national_id || "",
      tradeId: row.trade_id || "",
      cityId: row.city_id || "",
      address: row.address || "",
      age: row.age == null ? null : Number(row.age),
      years: Number(row.years || 0),
      bio: row.bio || "",
      photo: row.photo || "",
      status,
      issues: parseIssues(row.issues),
      ownerNote: row.owner_note || "",
      submittedAt: Number(row.submitted_at || 0),
      reviewedAt: Number(row.reviewed_at || 0),
      hasForm: true,
      ...identity,
    };
  }

  const members = await sql<{
    name: string;
    trade_id: string;
    city_id: string;
    address: string;
    age: number | null;
    photo: string;
  }>`
    select name, trade_id, city_id, address, age, photo
    from members
    where phone = ${actor.phone}
    limit 1
  `.catch(() => []);

  const m = members[0];
  return {
    phone: actor.phone,
    fullName: m?.name || "",
    nationalId: "",
    tradeId: m?.trade_id || "",
    cityId: m?.city_id || "",
    address: m?.address || "",
    age: m?.age == null ? null : Number(m.age),
    years: 0,
    bio: "",
    photo: m?.photo || "",
    status: "NONE",
    issues: [],
    ownerNote: "",
    submittedAt: 0,
    reviewedAt: 0,
    hasForm: false,
    ...identity,
  };
}

export async function submitCaptainIdentityProfileServer(input: {
  phone: string;
  deviceKey: string;
  fullName: string;
  nationalId: string;
  tradeId: string;
  cityId: string;
  address: string;
  age: number | null;
  years: number;
  bio: string;
  photo: string;
}) {
  const actor = await verifyUserActor(input.phone, input.deviceKey, "captain");
  const now = Date.now();
  const limit = consumeRate(identityRate, actor.phone, 8, 10 * 60 * 1000, now);
  if (!limit.ok) {
    throw new Error("أرسلت الاستمارة عدة مرات. انتظر قليلاً ثم أعد المحاولة.");
  }

  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await ensureProfileSupportTables(sql);

  const cleanName = cleanFullName(input.fullName);
  const cleanId = normalizeDigits(input.nationalId).slice(0, 20);
  const tradeId = cleanText(input.tradeId, 40);
  const cityId = cleanText(input.cityId, 40);
  const address = cleanText(input.address, 140);
  const ageNum = input.age == null || Number.isNaN(Number(input.age)) ? null : Math.trunc(Number(input.age));
  const yearsNum = Math.max(0, Math.min(60, Math.trunc(Number(input.years) || 0)));
  const bio = cleanText(input.bio, 260);
  const photo = cleanPhoto(input.photo);

  const { bindNationalId, ensurePersonCode, maybeRenewalNotice } = await import("@/lib/identity-dossier.server");
  const publicCode = await ensurePersonCode(sql, actor.phone, "captain");
  const linked = await sql<{ national_id: string }>`
    select national_id from identity_links where phone = ${actor.phone} limit 1
  `.catch(() => [] as { national_id: string }[]);
  const savedForm = await sql<{ national_id: string }>`
    select national_id from captain_identity_forms where phone = ${actor.phone} limit 1
  `.catch(() => [] as { national_id: string }[]);
  const locked = [linked[0]?.national_id, savedForm[0]?.national_id]
    .map((value) => String(value ?? "").replace(/\D/g, ""))
    .find((value) => /^\d{12}$/.test(value)) ?? "";
  if (locked && cleanId && cleanId !== locked) {
    throw new Error("الرقم الوطني والرمز لا يُعدَّلان إلا من المالك مع سبب مسجّل.");
  }
  const idForForm = locked || cleanId;

  let duplicateNationalId = false;
  if (idForForm.length === 12) {
    const dup = await sql<{ phone: string }>`
      select phone from captain_identity_forms
      where national_id = ${idForForm} and phone <> ${actor.phone}
      limit 1
    `;
    const sha = nationalFingerprint(idForForm);
    const other = await sql<{ phone: string }>`
      select phone from identity_links where national_sha = ${sha} and phone <> ${actor.phone} limit 1
    `.catch(() => [] as { phone: string }[]);
    duplicateNationalId = Boolean(dup[0] || other[0]);
  }

  const evalResult = evaluateCaptainIdentityForm({
    fullName: cleanName,
    nationalId: idForForm,
    tradeId,
    cityId,
    address,
    age: ageNum,
    duplicateNationalId,
  });

  const issuesJson = JSON.stringify(evalResult.issues);
  const reviewedAt = evalResult.status === "AUTO_APPROVED" ? now : 0;
  const storedId = locked || evalResult.cleanNationalId;

  await sql`
    insert into captain_identity_forms (
      phone, full_name, national_id, trade_id, city_id, address, age, years, bio, photo,
      status, issues, owner_note, submitted_at, reviewed_at
    )
    values (
      ${actor.phone}, ${evalResult.cleanFullName}, ${storedId}, ${tradeId}, ${cityId},
      ${address}, ${ageNum}, ${yearsNum}, ${bio}, ${photo},
      ${evalResult.status}, ${issuesJson}, ${""}, ${now}, ${reviewedAt}
    )
    on conflict (phone) do update set
      full_name = excluded.full_name,
      national_id = case
        when captain_identity_forms.national_id ~ '^[0-9]{12}$' then captain_identity_forms.national_id
        else excluded.national_id
      end,
      trade_id = excluded.trade_id,
      city_id = excluded.city_id,
      address = excluded.address,
      age = excluded.age,
      years = excluded.years,
      bio = excluded.bio,
      photo = case when excluded.photo <> '' then excluded.photo else captain_identity_forms.photo end,
      status = excluded.status,
      issues = excluded.issues,
      owner_note = '',
      submitted_at = excluded.submitted_at,
      reviewed_at = excluded.reviewed_at
  `;

  if (/^\d{12}$/.test(storedId)) {
    const verifiedAt = evalResult.status === "AUTO_APPROVED" || locked ? now : 0;
    const bound = await bindNationalId(sql, actor.phone, storedId, verifiedAt);
    if (!bound.ok && "mismatch" in bound && bound.mismatch) {
      throw new Error("البصمة لا تطابق الرقم الوطني. أُبلغ المالك ولم يُحفظ التعديل.");
    }
  }
  await maybeRenewalNotice(sql, actor.phone);

  if (evalResult.status === "AUTO_APPROVED") {
    await applyVerifiedCaptainProfile(
      sql,
      {
        phone: actor.phone,
        fullName: evalResult.cleanFullName,
        tradeId,
        cityId,
        address,
        age: ageNum,
        photo,
      },
      now,
    );
  }

  void import("@/lib/push-dispatch.server")
    .then(({ alertPhones }) =>
      import("@/lib/admin-phone.server").then(({ ADMIN_PHONE }) =>
        alertPhones([ADMIN_PHONE], {
          title:
            evalResult.status === "AUTO_APPROVED"
              ? "استمارة كابتن قُبلت تلقائياً"
              : "استمارة كابتن تحتاج فحص وموافقة نهائية",
          body:
            evalResult.status === "AUTO_APPROVED"
              ? `${evalResult.cleanFullName} (${actor.phone}) أكمل استمارة الاسم الصريح والرقم الوطني.`
              : `${evalResult.cleanFullName || actor.phone} أرسل استمارة فيها نقص/خلل وتنتظر فحصك في اللوحة.`,
          url: "/owner",
        }),
      ),
    )
    .catch(() => undefined);

  return {
    ok: true as const,
    status: evalResult.status,
    issues: evalResult.issues,
    record: {
      phone: actor.phone,
      fullName: evalResult.cleanFullName,
      nationalId: storedId,
      tradeId,
      cityId,
      address,
      age: ageNum,
      years: yearsNum,
      bio,
      photo,
      status: evalResult.status,
      issues: evalResult.issues,
      ownerNote: "",
      submittedAt: now,
      reviewedAt,
      hasForm: true,
      publicCode,
      fileState: fileState(evalResult.status === "AUTO_APPROVED" ? now + 183 * 24 * 60 * 60 * 1000 : 0),
      expiresAt: evalResult.status === "AUTO_APPROVED" ? now + 183 * 24 * 60 * 60 * 1000 : 0,
    } satisfies CaptainIdentityRecord,
  };
}

export async function listOwnerCaptainIdentityFormsServer(): Promise<CaptainIdentityRecord[]> {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("memberFile");
  await ensureProfileSupportTables(sql);

  const rows = await sql<{
    phone: string;
    full_name: string;
    national_id: string;
    trade_id: string;
    city_id: string;
    address: string;
    age: number | null;
    years: number;
    bio: string;
    photo: string;
    status: string;
    issues: string;
    owner_note: string;
    submitted_at: number;
    reviewed_at: number;
  }>`
    select phone, full_name, national_id, trade_id, city_id, address, age, years, bio, photo,
           status, issues, owner_note, submitted_at, reviewed_at
    from captain_identity_forms
    order by
      case status
        when 'NEEDS_REVIEW' then 0
        when 'AUTO_APPROVED' then 1
        when 'APPROVED' then 2
        else 3
      end,
      submitted_at desc
    limit 200
  `;

  const { ensurePersonCode } = await import("@/lib/identity-dossier.server");
  const codes = await sql<{ phone: string; public_code: string }>`
    select phone, public_code from identity_links where role = 'captain'
  `.catch(() => [] as { phone: string; public_code: string }[]);
  const codeOf = new Map(codes.map((row) => [row.phone, row.public_code]));
  for (const row of rows) {
    if (!codeOf.get(row.phone)) codeOf.set(row.phone, await ensurePersonCode(sql, row.phone, "captain"));
  }

  return rows.map((row) => ({
    phone: row.phone,
    fullName: row.full_name || "",
    nationalId: /^\d{12}$/.test(row.national_id) ? maskNationalId(row.national_id) : "",
    tradeId: row.trade_id || "",
    cityId: row.city_id || "",
    address: row.address || "",
    age: row.age == null ? null : Number(row.age),
    years: Number(row.years || 0),
    bio: row.bio || "",
    photo: row.photo || "",
    status: (
      row.status === "AUTO_APPROVED" ||
      row.status === "APPROVED" ||
      row.status === "REJECTED" ||
      row.status === "NEEDS_REVIEW"
        ? row.status
        : "NEEDS_REVIEW"
    ) as CaptainIdentityStatus,
    issues: parseIssues(row.issues),
    ownerNote: row.owner_note || "",
    submittedAt: Number(row.submitted_at || 0),
    reviewedAt: Number(row.reviewed_at || 0),
    hasForm: true,
    publicCode: codeOf.get(row.phone) || "",
  }));
}

export async function decideOwnerCaptainIdentityFormServer(input: {
  phone: string;
  decision: "APPROVED" | "REJECTED";
  ownerNote?: string;
}) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("memberFile");
  await ensureProfileSupportTables(sql);

  const phone = toIraqiPhone(input.phone);
  if (!phone) throw new Error("رقم الهاتف غير صالح.");
  const decision = input.decision === "APPROVED" ? "APPROVED" : "REJECTED";
  const ownerNote = cleanText(input.ownerNote, 240);
  const now = Date.now();

  const existing = await sql<{
    phone: string;
    full_name: string;
    trade_id: string;
    city_id: string;
    address: string;
    age: number | null;
    photo: string;
    national_id: string;
  }>`
    select phone, full_name, trade_id, city_id, address, age, photo, national_id
    from captain_identity_forms
    where phone = ${phone}
    limit 1
  `;
  const row = existing[0];
  if (!row) throw new Error("لا توجد استمارة هوية لهذا الكابتن.");

  await sql`
    update captain_identity_forms
    set status = ${decision},
        owner_note = ${ownerNote},
        reviewed_at = ${now}
    where phone = ${phone}
  `;

  if (decision === "APPROVED") {
    await applyVerifiedCaptainProfile(
      sql,
      {
        phone,
        fullName: row.full_name || "",
        tradeId: row.trade_id || "",
        cityId: row.city_id || "",
        address: row.address || "",
        age: row.age == null ? null : Number(row.age),
        photo: row.photo || "",
      },
      now,
    );
    const clean = String(row.national_id || "").replace(/\D/g, "");
    if (/^\d{12}$/.test(clean)) {
      const { bindNationalId } = await import("@/lib/identity-dossier.server");
      await bindNationalId(sql, phone, clean, now);
    }
  }

  const noticeBody =
    decision === "APPROVED"
      ? ownerNote
        ? `تمت الموافقة النهائية على استمارة ملفك الشخصي. ملاحظة الإدارة: ${ownerNote}`
        : "تمت الموافقة النهائية على استمارة الاسم الصريح والرقم الوطني في ملفك الشخصي."
      : ownerNote
        ? `تحتاج استمارة ملفك الشخصي إلى تصحيح: ${ownerNote}`
        : "رُفضت استمارة الهوية لوجود نقص أو خطأ. افتح ملفك الشخصي وصحّح البيانات وأعد الإرسال.";

  await sql`
    insert into admin_notices (id, phone, title, body, created_at)
    values (${`idform-${phone}-${now}`.slice(0, 80)}, ${phone}, ${"إدارة فريق حرفة"}, ${noticeBody}, ${now})
    on conflict (id) do update set body = excluded.body, created_at = excluded.created_at
  `.catch(() => undefined);

  void import("@/lib/push-dispatch.server")
    .then(({ alertPhones }) =>
      alertPhones([phone], {
        title: decision === "APPROVED" ? "تمت الموافقة النهائية على ملفك" : "ملاحظة حول استمارة ملفك",
        body: noticeBody,
        url: "/profile",
      }),
    )
    .catch(() => undefined);

  return { ok: true as const, status: decision };
}

export async function listMySupportMessagesServer(input: {
  phone: string;
  role: "customer" | "captain";
  deviceKey: string;
}): Promise<SupportMessageItem[]> {
  const actor = await verifyUserActor(input.phone, input.deviceKey, input.role);
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await ensureProfileSupportTables(sql);

  const rows = await sql<{
    id: string;
    phone: string;
    role: string;
    sender_name: string;
    direction: string;
    body: string;
    read_by_owner: boolean;
    created_at: number;
  }>`
    select id, phone, role, sender_name, direction, body, read_by_owner, created_at
    from support_messages
    where phone = ${actor.phone}
    order by created_at desc
    limit 60
  `;

  const { redactStoredNationalIds } = await import("@/lib/identity-dossier.server");
  const items = [];
  for (const row of rows.reverse()) {
    items.push({
      id: row.id,
      phone: row.phone,
      role: row.role === "captain" ? "captain" as const : "customer" as const,
      senderName: row.sender_name || "",
      direction: row.direction === "team" ? "team" as const : "user" as const,
      body: actor.role === "customer"
        ? (await redactStoredNationalIds(sql, row.body)).replace(/\d{12}/g, "************")
        : await redactStoredNationalIds(sql, row.body),
      readByOwner: Boolean(row.read_by_owner),
      createdAt: Number(row.created_at || 0),
    });
  }
  return items;
}

export async function sendMySupportMessageServer(input: {
  phone: string;
  role: "customer" | "captain";
  senderName: string;
  body: string;
  deviceKey: string;
}): Promise<SupportMessageItem> {
  const actor = await verifyUserActor(input.phone, input.deviceKey, input.role);
  const now = Date.now();
  const limit = consumeRate(supportRate, actor.phone, 10, 10 * 60 * 1000, now);
  if (!limit.ok) {
    throw new Error("أرسلت عدة رسائل متتالية. انتظر قليلاً ثم أعد المحاولة.");
  }

  const body = cleanText(input.body, 800);
  if (body.length < 2) {
    throw new Error("اكتب رسالتك لفريق حرفة أولاً.");
  }
  const senderName = cleanText(input.senderName, 80);
  const role: "customer" | "captain" =
    input.role === "captain" || actor.role === "captain" ? "captain" : "customer";

  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await ensureProfileSupportTables(sql);

  const id = `sup_${now}_${randomBytes(4).toString("hex")}`;
  await sql`
    insert into support_messages (id, phone, role, sender_name, direction, body, read_by_owner, created_at)
    values (${id}, ${actor.phone}, ${role}, ${senderName}, ${"user"}, ${body}, ${false}, ${now})
  `;

  void import("@/lib/push-dispatch.server")
    .then(({ alertPhones }) =>
      import("@/lib/admin-phone.server").then(({ ADMIN_PHONE }) =>
        alertPhones([ADMIN_PHONE], {
          title: role === "captain" ? "رسالة جديدة من كابتن" : "رسالة جديدة من زبون",
          body: `${senderName || actor.phone}: ${body.replace(/\d{12}/g, "************").slice(0, 110)}`,
          url: "/owner",
        }),
      ),
    )
    .catch(() => undefined);

  return {
    id,
    phone: actor.phone,
    role,
    senderName,
    direction: "user",
    body,
    readByOwner: false,
    createdAt: now,
  };
}

export async function listOwnerSupportInboxServer(): Promise<SupportThread[]> {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("mail");
  await ensureProfileSupportTables(sql);

  const rows = await sql<{
    id: string;
    phone: string;
    role: string;
    sender_name: string;
    direction: string;
    body: string;
    read_by_owner: boolean;
    created_at: number;
  }>`
    select id, phone, role, sender_name, direction, body, read_by_owner, created_at
    from support_messages
    order by created_at desc
    limit 300
  `;

  const { redactStoredNationalIds } = await import("@/lib/identity-dossier.server");
  const grouped = new Map<string, SupportThread>();
  for (const row of rows) {
    const item: SupportMessageItem = {
      id: row.id,
      phone: row.phone,
      role: row.role === "captain" ? "captain" : "customer",
      senderName: row.sender_name || "",
      direction: row.direction === "team" ? "team" : "user",
      body: await redactStoredNationalIds(sql, row.body),
      readByOwner: Boolean(row.read_by_owner),
      createdAt: Number(row.created_at || 0),
    };
    const existing = grouped.get(row.phone);
    if (!existing) {
      grouped.set(row.phone, {
        phone: row.phone,
        role: item.role,
        senderName: item.senderName,
        unreadCount: item.direction === "user" && !item.readByOwner ? 1 : 0,
        lastAt: item.createdAt,
        messages: [item],
      });
    } else {
      if (!existing.senderName && item.senderName) existing.senderName = item.senderName;
      if (item.role === "captain") existing.role = "captain";
      if (item.direction === "user" && !item.readByOwner) existing.unreadCount += 1;
      if (item.createdAt > existing.lastAt) existing.lastAt = item.createdAt;
      existing.messages.push(item);
    }
  }

  const threads = [...grouped.values()].map((thread) => ({
    ...thread,
    messages: [...thread.messages].sort((a, b) => a.createdAt - b.createdAt),
  }));

  threads.sort((a, b) => {
    if ((b.unreadCount > 0 ? 1 : 0) !== (a.unreadCount > 0 ? 1 : 0)) {
      return (b.unreadCount > 0 ? 1 : 0) - (a.unreadCount > 0 ? 1 : 0);
    }
    return b.lastAt - a.lastAt;
  });

  return threads;
}

export async function replyOwnerSupportThreadServer(input: {
  phone: string;
  body: string;
}): Promise<SupportMessageItem> {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("mail");
  await ensureProfileSupportTables(sql);

  const phone = toIraqiPhone(input.phone);
  if (!phone) throw new Error("رقم الهاتف غير صالح.");
  const body = cleanText(input.body, 800);
  if (body.length < 2) throw new Error("اكتب الرد قبل الإرسال.");

  const now = Date.now();
  const prev = await sql<{ role: string; sender_name: string }>`
    select role, sender_name from support_messages
    where phone = ${phone}
    order by created_at desc
    limit 1
  `;
  const role: "customer" | "captain" = prev[0]?.role === "captain" ? "captain" : "customer";
  const senderName = prev[0]?.sender_name || "";

  await sql`
    update support_messages
    set read_by_owner = true
    where phone = ${phone} and direction = 'user' and read_by_owner = false
  `;

  const id = `rep_${now}_${randomBytes(4).toString("hex")}`;
  await sql`
    insert into support_messages (id, phone, role, sender_name, direction, body, read_by_owner, created_at)
    values (${id}, ${phone}, ${role}, ${"فريق حرفة"}, ${"team"}, ${body}, ${true}, ${now})
  `;

  await sql`
    insert into admin_notices (id, phone, title, body, created_at)
    values (${`sup-rep-${now}-${randomBytes(3).toString("hex")}`.slice(0, 80)}, ${phone}, ${"رد فريق حرفة"}, ${body}, ${now})
    on conflict (id) do update set body = excluded.body, created_at = excluded.created_at
  `.catch(() => undefined);

  void import("@/lib/push-dispatch.server")
    .then(({ alertPhones }) =>
      alertPhones([phone], {
        title: "رد من فريق حرفة",
        body: body.slice(0, 140),
        url: "/profile",
      }),
    )
    .catch(() => undefined);

  return {
    id,
    phone,
    role,
    senderName: senderName || "فريق حرفة",
    direction: "team",
    body,
    readByOwner: true,
    createdAt: now,
  };
}

export async function deleteOwnerSupportEntryServer(input: {
  mode: "message" | "thread";
  id?: string;
  phone?: string;
}): Promise<{ ok: true; deleted: number }> {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("ownerDelete");
  await ensureProfileSupportTables(sql);

  if (input.mode === "thread") {
    const phone = toIraqiPhone(input.phone);
    if (!phone) throw new Error("رقم الهاتف غير صالح.");
    const rows = await sql<{ id: string }>`
      delete from support_messages where phone = ${phone} returning id
    `;
    if (rows.length === 0) throw new Error("المحادثة غير موجودة أو حُذفت مسبقاً.");
    return { ok: true as const, deleted: rows.length };
  }

  const id = String(input.id ?? "").trim();
  if (!id || id.length > 128 || !/^[a-z0-9_.:|-]+$/i.test(id)) {
    throw new Error("معرّف الرسالة غير صالح.");
  }
  const rows = await sql<{ id: string }>`
    delete from support_messages where id = ${id} returning id
  `;
  if (!rows[0]) throw new Error("الرسالة غير موجودة أو حُذفت مسبقاً.");
  return { ok: true as const, deleted: rows.length };
}

