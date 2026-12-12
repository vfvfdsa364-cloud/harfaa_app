import { randomBytes } from "node:crypto";
import type { Sql } from "@/lib/db";
import { fileState, fingerprintsMatch, hideNationalIds, nationalFingerprint, nextExpiry, publicCode, type FileState } from "@/lib/identity-dossier";

const ready = new WeakMap<object, Promise<void>>();

export async function ensureIdentityTables(sql: Sql) {
  const { oncePerDb } = await import("@/lib/db");
  await oncePerDb(ready, sql, async () => {
    await sql`
      create table if not exists identity_links (
        phone text primary key,
        role text not null,
        public_code text not null unique,
        national_id text not null default '',
        national_sha text not null default '',
        verified_at bigint not null default 0,
        expires_at bigint not null default 0,
        work_lat double precision,
        work_lng double precision,
        created_at bigint not null
      )
    `;
    await sql`create unique index if not exists identity_links_sha_uidx on identity_links (national_sha) where national_sha <> ''`;
    await sql`
      create table if not exists identity_audit (
        id text primary key,
        actor text not null,
        action text not null,
        target_phone text not null,
        detail text not null default '',
        created_at bigint not null
      )
    `;
    await sql`
      create or replace function identity_audit_freeze() returns trigger language plpgsql as $fn$
      begin
        raise exception 'identity_audit is append-only';
      end
      $fn$
    `.catch(() => undefined);
    await sql`drop trigger if exists identity_audit_no_change on identity_audit`.catch(() => undefined);
    await sql`
      create trigger identity_audit_no_change
      before update or delete on identity_audit
      for each row execute function identity_audit_freeze()
    `.catch(() => undefined);
    await sql`
      create table if not exists identity_conflicts (
        phone text not null,
        other_phone text not null default '',
        national_sha text not null,
        created_at bigint not null,
        primary key (phone, national_sha)
      )
    `;
    await sql`
      create table if not exists identity_order_codes (
        order_id text primary key,
        public_code text not null unique,
        customer_phone text not null default '',
        captain_phone text not null default '',
        trade_id text not null default '',
        created_at bigint not null
      )
    `;
    await sql`
      create table if not exists judicial_files (
        id text primary key,
        target_phone text not null,
        order_no text not null,
        order_date text not null,
        court text not null,
        requester text not null,
        officer text not null,
        body text not null,
        created_by text not null,
        created_at bigint not null
      )
    `;
  });
}

async function audit(sql: Sql, actor: string, action: string, target: string, detail = "") {
  await sql`
    insert into identity_audit (id, actor, action, target_phone, detail, created_at)
    values (${`aud-${Date.now()}-${randomBytes(4).toString("hex")}`}, ${actor}, ${action}, ${target}, ${detail.slice(0, 400)}, ${Date.now()})
  `;
}

async function freshCode(sql: Sql, prefix: "CAP" | "CUS" | "ORD", seed: string) {
  for (let bump = 0; bump < 8; bump += 1) {
    const code = publicCode(prefix, seed, bump);
    const taken = await sql<{ phone: string }>`select phone from identity_links where public_code = ${code} limit 1`.catch(() => []);
    const orderTaken = prefix === "ORD"
      ? await sql<{ order_id: string }>`select order_id from identity_order_codes where public_code = ${code} limit 1`.catch(() => [])
      : [];
    if (!taken[0] && !orderTaken[0]) return code;
  }
  return publicCode(prefix, `${seed}:${randomBytes(3).toString("hex")}`, 9);
}

export async function ensurePersonCode(sql: Sql, phone: string, role: "captain" | "customer") {
  await ensureIdentityTables(sql);
  const rows = await sql<{ public_code: string }>`select public_code from identity_links where phone = ${phone} limit 1`;
  let saved = rows[0]?.public_code ?? "";
  if (!saved) {
    const code = await freshCode(sql, role === "captain" ? "CAP" : "CUS", phone);
    await sql`
      insert into identity_links (phone, role, public_code, created_at)
      values (${phone}, ${role}, ${code}, ${Date.now()})
      on conflict (phone) do nothing
    `;
    const again = await sql<{ public_code: string }>`select public_code from identity_links where phone = ${phone} limit 1`;
    saved = again[0]?.public_code ?? code;
  }
  if (role === "customer" && saved) {
    const current = await sql<{ expires_at: number }>`select expires_at from identity_links where phone = ${phone} limit 1`;
    if (!Number(current[0]?.expires_at)) {
      const member = await sql<{ created_at: number }>`select created_at from members where phone = ${phone} limit 1`.catch(() => []);
      const start = Number(member[0]?.created_at) || Date.now();
      await sql`
        update identity_links
        set verified_at = case when verified_at = 0 then ${start} else verified_at end,
            expires_at = case when expires_at = 0 then ${nextExpiry(start)} else expires_at end
        where phone = ${phone} and role = 'customer'
      `;
    }
  }
  return saved;
}

export async function bindNationalId(sql: Sql, phone: string, nationalId: string, verifiedAt: number) {
  await ensurePersonCode(sql, phone, "captain");
  const clean = nationalId.replace(/\D/g, "");
  if (!/^\d{12}$/.test(clean)) return { ok: false as const, conflict: false };
  const sha = nationalFingerprint(clean);
  const self = await sql<{ national_id: string; national_sha: string }>`
    select national_id, national_sha from identity_links where phone = ${phone} limit 1
  `;
  const current = self[0];
  if (current?.national_id && current.national_id !== clean) {
    return { ok: false as const, conflict: false, locked: true as const };
  }
  if (current?.national_id && current.national_sha && !fingerprintsMatch(current.national_id, current.national_sha)) {
    await audit(sql, "system", "MISMATCH", phone, "البصمة لا تطابق الرقم المخزّن");
    return { ok: false as const, conflict: false, mismatch: true as const };
  }
  const expires = nextExpiry(verifiedAt);
  try {
    await sql`
      update identity_links
      set national_id = ${clean},
          national_sha = ${sha},
          verified_at = case when ${verifiedAt} > verified_at then ${verifiedAt} else verified_at end,
          expires_at = case when ${expires} > expires_at then ${expires} else expires_at end
      where phone = ${phone}
    `;
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
    if (code === "23505") {
      const other = await sql<{ phone: string }>`
        select phone from identity_links where national_sha = ${sha} and phone <> ${phone} limit 1
      `;
      await sql`
        insert into identity_conflicts (phone, other_phone, national_sha, created_at)
        values (${phone}, ${other[0]?.phone ?? ""}, ${sha}, ${Date.now()})
        on conflict (phone, national_sha) do nothing
      `;
      return { ok: false as const, conflict: true as const };
    }
    throw error;
  }
  return { ok: true as const, conflict: false };
}

async function copyWorkPoint(sql: Sql, phone: string) {
  await sql`
    update identity_links i
    set work_lat = cs.last_lat, work_lng = cs.last_lng
    from captain_settings cs
    where i.phone = cs.captain_id
      and i.phone = ${phone}
      and i.work_lat is null
      and cs.last_lat is not null
  `.catch(() => undefined);
}

export async function backfillIdentity(sql: Sql) {
  await ensureIdentityTables(sql);
  const members = await sql<{ phone: string; role: string }>`
    select phone, role from members where trashed_at is null and role in ('captain', 'customer')
  `.catch(() => [] as { phone: string; role: string }[]);
  for (const member of members) {
    if (member.role === "captain" || member.role === "customer") {
      await ensurePersonCode(sql, member.phone, member.role);
    }
  }
  const forms = await sql<{ phone: string; national_id: string; status: string; reviewed_at: number; submitted_at: number }>`
    select phone, national_id, status, reviewed_at, submitted_at from captain_identity_forms
  `.catch(() => [] as { phone: string; national_id: string; status: string; reviewed_at: number; submitted_at: number }[]);
  for (const form of forms) {
    const clean = String(form.national_id || "").replace(/\D/g, "");
    if (!/^\d{12}$/.test(clean)) continue;
    await ensurePersonCode(sql, form.phone, "captain");
    const verified = form.status === "APPROVED" || form.status === "AUTO_APPROVED";
    const at = verified ? Number(form.reviewed_at) || Number(form.submitted_at) || Date.now() : 0;
    await bindNationalId(sql, form.phone, clean, at);
    if (verified) await copyWorkPoint(sql, form.phone);
  }
  const jobs = await sql<{ id: string; phone: string; trade_id: string; payload: string }>`
    select l.id, l.phone, l.trade_id, l.payload
    from live_jobs l
    where not exists (select 1 from identity_order_codes c where c.order_id = l.id)
    limit 200
  `.catch(() => [] as { id: string; phone: string; trade_id: string; payload: string }[]);
  for (const job of jobs) {
    let maker = "";
    let customer = String(job.phone || "").replace(/\s/g, "");
    try {
      const parsed = JSON.parse(job.payload) as { makerId?: string; ownerPhone?: string; phone?: string };
      maker = String(parsed.makerId ?? "").replace(/\s/g, "");
      customer = String(parsed.ownerPhone || parsed.phone || customer).replace(/\s/g, "");
    } catch {
      /* الطلب يبقى بلا رقم حتى الحفظ التالي */
    }
    await assignOrderCode(sql, job.id, customer, maker, job.trade_id || "");
  }
}

export async function assignOrderCode(sql: Sql, orderId: string, customerPhone: string, captainPhone: string, tradeId: string) {
  if (!orderId) return "";
  await ensureIdentityTables(sql);
  const existing = await sql<{ public_code: string }>`select public_code from identity_order_codes where order_id = ${orderId} limit 1`;
  if (existing[0]?.public_code) return existing[0].public_code;
  const code = await freshCode(sql, "ORD", orderId);
  await sql`
    insert into identity_order_codes (order_id, public_code, customer_phone, captain_phone, trade_id, created_at)
    values (${orderId}, ${code}, ${customerPhone}, ${captainPhone}, ${tradeId}, ${Date.now()})
    on conflict (order_id) do nothing
  `;
  const again = await sql<{ public_code: string }>`select public_code from identity_order_codes where order_id = ${orderId} limit 1`;
  return again[0]?.public_code ?? code;
}

export async function expiredCaptainPhones(sql: Sql, now = Date.now()) {
  await ensureIdentityTables(sql);
  const rows = await sql<{ phone: string }>`
    select phone from identity_links
    where role = 'captain' and expires_at > 0 and expires_at < ${now}
  `.catch(() => [] as { phone: string }[]);
  return new Set(rows.map((row) => row.phone));
}

async function ownerSql() {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  return requireOwner("identity");
}

function stateOf(expiresAt: number): FileState {
  return fileState(Number(expiresAt) || 0);
}

export async function listIdentityDeskServer(filter: FileState | "all") {
  const sql = await ownerSql();
  await backfillIdentity(sql);
  const members = await sql<{ phone: string; role: string; name: string }>`
    select phone, role, name from members where trashed_at is null and role in ('captain', 'customer')
  `.catch(() => [] as { phone: string; role: string; name: string }[]);
  const rows = await sql<{
    phone: string;
    role: string;
    public_code: string;
    national_id: string;
    expires_at: number;
    verified_at: number;
  }>`
    select phone, role, public_code, national_id, expires_at, verified_at
    from identity_links
    order by created_at desc
    limit 300
  `;
  const conflicts = await sql<{ phone: string; other_phone: string }>`
    select phone, other_phone from identity_conflicts order by created_at desc limit 50
  `;
  const list = rows
    .map((row) => ({
      phone: row.phone,
      role: row.role,
      name: members.find((member) => member.phone === row.phone)?.name ?? "",
      publicCode: row.public_code,
      hasNationalId: row.role === "captain" && /^\d{12}$/.test(row.national_id),
      fileState: stateOf(row.expires_at),
      expiresAt: Number(row.expires_at) || 0,
      verifiedAt: Number(row.verified_at) || 0,
    }))
    .filter((row) => filter === "all" || row.fileState === filter);
  return { rows: list, conflicts };
}

export async function revealNationalIdServer(phone: string) {
  const sql = await ownerSql();
  await ensureIdentityTables(sql);
  const rows = await sql<{ national_id: string; national_sha: string; role: string }>`
    select national_id, national_sha, role from identity_links where phone = ${phone} limit 1
  `;
  const row = rows[0];
  if (!row || row.role !== "captain" || !row.national_id) {
    const forms = await sql<{ national_id: string }>`
      select national_id from captain_identity_forms where phone = ${phone} limit 1
    `.catch(() => [] as { national_id: string }[]);
    const clean = String(forms[0]?.national_id ?? "").replace(/\D/g, "");
    if (!/^\d{12}$/.test(clean)) throw new Error("لا يوجد رقم وطني لهذا الكابتن.");
    const bound = await bindNationalId(sql, phone, clean, 0);
    if (!bound.ok && "conflict" in bound && bound.conflict) {
      throw new Error("هذا الرقم متعارض مع كابتن آخر. راجع تقرير التعارض. لم يُحذف شيء.");
    }
    if (!bound.ok && "mismatch" in bound && bound.mismatch) {
      throw new Error("البصمة لا تطابق الرقم الوطني. أُبلغ المالك ولم يُعرض الرقم.");
    }
    if (!bound.ok && "locked" in bound && bound.locked) {
      throw new Error("الرقم الوطني مقفل. التعديل من المالك مع سبب مسجّل.");
    }
  }
  const fresh = await sql<{ national_id: string; national_sha: string; role: string }>`
    select national_id, national_sha, role from identity_links where phone = ${phone} limit 1
  `;
  const open = fresh[0];
  if (!open || open.role !== "captain" || !open.national_id) throw new Error("لا يوجد رقم وطني لهذا الكابتن.");
  if (!fingerprintsMatch(open.national_id, open.national_sha)) {
    await audit(sql, "owner", "MISMATCH", phone, "رفض فتح الرقم لأن البصمة لا تطابق");
    throw new Error("البصمة لا تطابق الرقم الوطني. أُبلغ المالك ولم يُعرض الرقم.");
  }
  await audit(sql, "owner", "VIEW_NATIONAL_ID", phone, "");
  return { nationalId: open.national_id };
}

function pdfBytes(text: string) {
  const lines = text.split("\n").slice(0, 48);
  const escaped = lines.map((line) => line.replace(/[^\x20-\x7E]/g, "?")).join(") Tj T* (");
  const stream = `BT /F1 11 Tf 40 800 Td 14 TL (${escaped}) Tj ET`;
  const embedded = Buffer.from(text, "utf8");
  const objects = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [(dossier.txt) 6 0 R] >> >> >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj",
    `4 0 obj << /Length ${Buffer.byteLength(stream)} >> stream\n${stream}\nendstream endobj`,
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj",
    `6 0 obj << /Type /EmbeddedFile /Length ${embedded.length} >> stream\n${embedded.toString("latin1")}\nendstream endobj`,
  ];
  let body = "%PDF-1.4\n";
  const offsets = [0];
  for (const object of objects) {
    offsets.push(Buffer.byteLength(body));
    body += `${object}\n`;
  }
  const xref = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) body += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  body += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(body, "latin1").toString("base64");
}

async function dossierText(sql: Sql, phone: string, judicial?: { orderNo: string; orderDate: string; court: string; requester: string; officer: string }) {
  const people = await sql<{
    phone: string;
    role: string;
    public_code: string;
    national_id: string;
    national_sha: string;
    verified_at: number;
    expires_at: number;
    work_lat: number | null;
    work_lng: number | null;
  }>`
    select phone, role, public_code, national_id, national_sha, verified_at, expires_at, work_lat, work_lng
    from identity_links where phone = ${phone} limit 1
  `;
  const person = people[0];
  if (!person) throw new Error("الملف غير موجود.");
  if (person.role === "captain" && person.national_id && !fingerprintsMatch(person.national_id, person.national_sha)) {
    await audit(sql, "owner", "MISMATCH", phone, "رفض ملف لأن البصمة لا تطابق");
    throw new Error("البصمة لا تطابق الرقم الوطني. لم يُنشأ الملف.");
  }
  const member = await sql<{ name: string; trade_id: string; created_at: number }>`
    select name, trade_id, created_at from members where phone = ${phone} limit 1
  `.catch(() => [] as { name: string; trade_id: string; created_at: number }[]);
  await copyWorkPoint(sql, phone);
  const spot = await sql<{ last_lat: number | null; last_lng: number | null }>`
    select last_lat, last_lng from captain_settings where captain_id = ${phone} limit 1
  `.catch(() => [] as { last_lat: number | null; last_lng: number | null }[]);
  const orders = await sql<{ public_code: string; trade_id: string; created_at: number }>`
    select public_code, trade_id, created_at from identity_order_codes
    where customer_phone = ${phone} or captain_phone = ${phone}
    order by created_at desc
    limit 40
  `;
  const lines = [
    "HARFAA IDENTITY FILE",
    `code ${person.public_code}`,
    `phone ${person.phone}`,
    `role ${person.role}`,
    `name ${member[0]?.name ?? ""}`,
    `trade ${member[0]?.trade_id ?? ""}`,
    `registered ${member[0]?.created_at ?? 0}`,
    person.role === "captain" ? `national ${person.national_id}` : "national hidden",
    `verified ${person.verified_at || 0}`,
    `expires ${person.expires_at || 0}`,
    `work ${person.work_lat ?? spot[0]?.last_lat ?? ""} ${person.work_lng ?? spot[0]?.last_lng ?? ""}`,
    ...orders.map((order) => `order ${order.public_code} ${order.trade_id} ${order.created_at}`),
  ];
  if (judicial) {
    lines.push(`court-order ${judicial.orderNo}`, `court-date ${judicial.orderDate}`, `court ${judicial.court}`, `requester ${judicial.requester}`, `officer ${judicial.officer}`);
  }
  const arabic = [
    `ملف ${person.role === "captain" ? "الكابتن" : "الزبون"} ${member[0]?.name ?? ""}`,
    `الرمز ${person.public_code}`,
    `الهاتف ${person.phone}`,
    person.role === "captain" ? `الحرفة ${member[0]?.trade_id ?? ""}` : "لا رقم وطني للزبون",
    person.role === "captain" ? `الرقم الوطني ${person.national_id}` : "",
    `انتهاء الصلاحية ${person.expires_at ? new Date(Number(person.expires_at)).toISOString().slice(0, 10) : "غير محدد"}`,
    `الإحداثيات ${person.work_lat ?? spot[0]?.last_lat ?? "—"} , ${person.work_lng ?? spot[0]?.last_lng ?? "—"}`,
    ...orders.map((order) => `طلب ${order.public_code} فئة ${order.trade_id || "—"}`),
    judicial ? `أمر قضائي ${judicial.orderNo} بتاريخ ${judicial.orderDate} محكمة ${judicial.court} الجهة ${judicial.requester} الموظف ${judicial.officer}` : "",
  ].filter(Boolean);
  return { text: `${lines.join("\n")}\n\n${arabic.join("\n")}`, role: person.role, national: person.role === "captain" ? person.national_id : "" };
}

export async function downloadDossierServer(phone: string) {
  const sql = await ownerSql();
  const file = await dossierText(sql, phone);
  await audit(sql, "owner", "DOWNLOAD_PDF", phone, "");
  return { filename: `harfaa-${phone}.pdf`, pdf: pdfBytes(file.text) };
}

export async function exportJudicialServer(input: { phone: string; orderNo: string; orderDate: string; court: string; requester: string; officer: string }) {
  const missing = !input.orderNo || !input.orderDate || !input.court || !input.requester || !input.officer;
  if (missing) throw new Error("التصدير القضائي يحتاج رقم الأمر وتاريخه واسم المحكمة والجهة الطالبة واسم موظف حرفة.");
  const sql = await ownerSql();
  const file = await dossierText(sql, input.phone, input);
  const id = `jud-${Date.now()}-${randomBytes(3).toString("hex")}`;
  await sql`
    insert into judicial_files (id, target_phone, order_no, order_date, court, requester, officer, body, created_by, created_at)
    values (${id}, ${input.phone}, ${input.orderNo}, ${input.orderDate}, ${input.court}, ${input.requester}, ${input.officer}, ${file.text}, ${"owner"}, ${Date.now()})
  `;
  await audit(sql, "owner", "JUDICIAL_EXPORT", input.phone, input.orderNo);
  return { id, filename: `judicial-${input.orderNo}.pdf`, pdf: pdfBytes(file.text) };
}

export async function ownerCorrectNationalIdServer(phone: string, nationalId: string, reason: string) {
  if (reason.trim().length < 3) throw new Error("اكتب سبب التعديل.");
  const clean = nationalId.replace(/\D/g, "");
  if (!/^\d{12}$/.test(clean)) throw new Error("الرقم الوطني ١٢ رقماً.");
  const sql = await ownerSql();
  await ensurePersonCode(sql, phone, "captain");
  const sha = nationalFingerprint(clean);
  const other = await sql<{ phone: string }>`
    select phone from identity_links where national_sha = ${sha} and phone <> ${phone} limit 1
  `;
  if (other[0]) throw new Error("هذا الرقم الوطني مرتبط بكابتن آخر. لم يُحذف شيء.");
  await sql`
    update identity_links
    set national_id = ${clean}, national_sha = ${sha}, verified_at = ${Date.now()}, expires_at = ${nextExpiry(Date.now())}
    where phone = ${phone}
  `;
  await sql`
    update captain_identity_forms set national_id = ${clean} where phone = ${phone}
  `.catch(() => undefined);
  await audit(sql, "owner", "EDIT_NATIONAL_ID", phone, reason.trim().slice(0, 300));
  return { ok: true as const };
}

export async function maybeRenewalNotice(sql: Sql, phone: string) {
  await ensureIdentityTables(sql);
  const rows = await sql<{ expires_at: number; public_code: string }>`
    select expires_at, public_code from identity_links where phone = ${phone} limit 1
  `;
  const row = rows[0];
  if (!row) return;
  const state = fileState(Number(row.expires_at) || 0);
  if (state !== "soon" && state !== "expired") return;
  const id = `idexp-${phone}-${row.expires_at}`;
  const title = state === "expired" ? "ملف الهوية منتهٍ" : "ملف الهوية يقترب من الانتهاء";
  const body = state === "expired"
    ? "جدّد ملفك من الحساب. الكابتن لا يستلم طلبات جديدة حتى التجديد، والطلبات الجارية تكمل."
    : "بقي أقل من أسبوعين على انتهاء ملف الهوية. أكّد بياناتك لتجديده.";
  await sql`
    insert into admin_notices (id, phone, title, body, created_at)
    values (${id}, ${phone}, ${title}, ${body}, ${Date.now()})
    on conflict (id) do nothing
  `.catch(() => undefined);
}

export async function redactStoredNationalIds(sql: Sql, text: string) {
  const hits = [...new Set(String(text ?? "").match(/\d{12}/g) ?? [])];
  if (!hits.length) return text;
  const rows = await sql.query<{ national_id: string }>(
    `select national_id from identity_links where national_id = any($1::text[])
     union
     select national_id from captain_identity_forms where national_id = any($1::text[])`,
    [hits],
  ).catch(() => [] as { national_id: string }[]);
  return hideNationalIds(text, rows.map((row) => row.national_id));
}

async function userActor(phone: string, deviceKey: string) {
  const { readActor, openCaptain, openCustomer, requireActor } = await import("@/lib/access.server");
  const { toIraqiPhone } = await import("@/lib/phone");
  const clean = toIraqiPhone(phone);
  const session = await readActor().catch(() => null);
  if (session?.phone && (!clean || session.phone === clean)) return session;
  if (!clean || !deviceKey) throw new Error("يرجى تسجيل الدخول بحسابك أولاً.");
  try {
    return await openCaptain(clean, deviceKey);
  } catch {
    try {
      return await openCustomer(clean, deviceKey);
    } catch {
      return requireActor(deviceKey, clean);
    }
  }
}

export async function readMyIdentityServer(phone: string, deviceKey: string, want: "captain" | "customer" = "customer") {
  const actor = await userActor(phone, deviceKey);
  if (want === "captain" && actor.role !== "captain" && actor.role !== "owner") {
    throw new Error("رمز الكابتن لا يُعرض للزبون.");
  }
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const role = want === "captain" ? "captain" : "customer";
  const publicCodeValue = await ensurePersonCode(sql, actor.phone, role);
  await maybeRenewalNotice(sql, actor.phone);
  const rows = await sql<{ role: string; expires_at: number; public_code: string }>`
    select role, expires_at, public_code from identity_links where phone = ${actor.phone} limit 1
  `;
  const row = rows[0];
  return {
    publicCode: row?.public_code || publicCodeValue,
    role: row?.role === "captain" ? "captain" as const : "customer" as const,
    fileState: fileState(Number(row?.expires_at) || 0),
    expiresAt: Number(row?.expires_at) || 0,
  };
}

export async function renewMyFileServer(phone: string, deviceKey: string, want: "captain" | "customer" = "customer") {
  const actor = await userActor(phone, deviceKey);
  if (want === "captain" && actor.role !== "captain" && actor.role !== "owner") {
    throw new Error("تجديد ملف الكابتن من حسابه فقط.");
  }
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const role = want === "captain" ? "captain" : "customer";
  await ensurePersonCode(sql, actor.phone, role);
  if (role === "captain") {
    const rows = await sql<{ national_id: string }>`select national_id from identity_links where phone = ${actor.phone} limit 1`;
    const clean = String(rows[0]?.national_id ?? "").replace(/\D/g, "");
    if (!/^\d{12}$/.test(clean)) throw new Error("أكمل الرقم الوطني من ملفك أولاً. لا يُجدَّد ملف الكابتن بدونه.");
    const bound = await bindNationalId(sql, actor.phone, clean, Date.now());
    if (!bound.ok) throw new Error("تعذر تجديد الملف. إذا تغيّر الرقم الوطني فالمالك وحده يعدّله مع سبب مسجّل.");
  } else {
    const now = Date.now();
    await sql`
      update identity_links
      set verified_at = ${now}, expires_at = ${nextExpiry(now)}
      where phone = ${actor.phone} and role = 'customer'
    `;
  }
  await maybeRenewalNotice(sql, actor.phone);
  return readMyIdentityServer(phone, deviceKey, want);
}
