import { createHmac, createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { getCookie, getRequest, setCookie } from "@tanstack/react-start/server";
import { lockoutMs } from "@/lib/security";

const SESSION_COOKIE = "harfaa-account";
const CODE_MS = 60 * 60 * 1000;
const APPROVAL_MS = 60 * 60 * 1000;
const RESEND_MS = 15 * 60 * 1000;
const SESSION_MS = 12 * 60 * 60 * 1000;
const MAX_TRIES = 5;
const LATER = "محاولات كثيرة. حاول لاحقاً.";

type Role = "customer" | "captain" | "owner";

function hashValue(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function sameHash(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function cleanPhone(value: unknown) {
  const phone = String(value ?? "").replace(/\s/g, "");
  if (!/^07\d{9}$/.test(phone)) throw new Error("رقم الهاتف غير صالح.");
  return phone;
}

function validKey(value: unknown) {
  const key = String(value ?? "");
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(key)) throw new Error("تعذر تثبيت هذا الجهاز.");
  return key;
}

export let cachedSessionSecret = "";

function sessionSecret() {
  const current = (process.env.SESSION_SECRET ?? "").trim();
  if (current.length >= 16) return current;
  if (cachedSessionSecret.length >= 16) return cachedSessionSecret;
  for (const path of [resolve(process.cwd(), ".env"), "/workspace/.env"]) {
    if (!existsSync(path)) continue;
    for (const line of readFileSync(path, "utf8").split("\n")) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("SESSION_SECRET=")) continue;
      const value = trimmed.slice("SESSION_SECRET=".length).trim();
      if (value.length >= 16) {
        process.env.SESSION_SECRET = value;
        return value;
      }
    }
  }
  throw new Error("تعذر فتح الجلسة.");
}

async function warmSessionSecret(sql: Awaited<ReturnType<typeof import("@/lib/db").getSql>>) {
  try {
    sessionSecret();
    return;
  } catch {
    /* يُنشأ سر ثابت في القاعدة إذا لم يُضبط في البيئة */
  }
  await sql`
    create table if not exists app_secret (
      id text primary key,
      value text not null
    )
  `;
  const rows = await sql<{ value: string }>`select value from app_secret where id = ${"session"} limit 1`;
  const found = String(rows[0]?.value ?? "");
  if (found.length >= 16) {
    cachedSessionSecret = found;
    return;
  }
  const value = randomBytes(32).toString("base64url");
  await sql`
    insert into app_secret (id, value) values (${"session"}, ${value})
    on conflict (id) do nothing
  `;
  const again = await sql<{ value: string }>`select value from app_secret where id = ${"session"} limit 1`;
  cachedSessionSecret = String(again[0]?.value ?? value);
}

function signToken(token: string) {
  const mac = createHmac("sha256", sessionSecret()).update(token).digest("base64url");
  return `${token}.${mac}`;
}

function openToken(cookie: string) {
  const cut = cookie.lastIndexOf(".");
  if (cut < 32) return "";
  const token = cookie.slice(0, cut);
  const mac = cookie.slice(cut + 1);
  const expected = createHmac("sha256", sessionSecret()).update(token).digest("base64url");
  if (!sameHash(hashValue(mac), hashValue(expected))) return "";
  return token;
}

function clientIp() {
  try {
    return getRequest()?.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "0";
  } catch {
    return "0";
  }
}

function cookieOptions(maxAge: number) {
  let secure = process.env.NODE_ENV === "production";
  let host = "";
  try {
    const req = getRequest();
    const forwarded = req?.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const proto = forwarded || (req ? new URL(req.url).protocol.replace(":", "") : "");
    if (proto === "https") secure = true;
    host = (req?.headers.get("x-forwarded-host") ?? req?.headers.get("host") ?? "").split(",")[0]?.trim().split(":")[0]?.toLowerCase() ?? "";
  } catch {
    secure = process.env.NODE_ENV === "production";
  }
  const domain = host === "harfaa.com" || host === "www.harfaa.com" ? ".harfaa.com" : undefined;
  return { httpOnly: true, secure, sameSite: "lax" as const, path: "/", maxAge, ...(domain ? { domain } : {}) };
}

async function db() {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await warmSessionSecret(sql);
  await sql`
    create table if not exists sms_codes (
      phone text not null,
      purpose text not null,
      code_hash text not null,
      expires_at bigint not null,
      used_at bigint,
      attempts int not null default 0,
      locked_until bigint not null default 0,
      sent_at bigint not null,
      primary key (phone, purpose)
    )
  `;
  await sql`
    create table if not exists auth_lockouts (
      id text primary key,
      fails int not null default 0,
      locked_until bigint not null default 0
    )
  `;
  await sql`
    create table if not exists account_sessions (
      token_hash text primary key,
      phone text not null,
      expires_at bigint not null
    )
  `;
  await sql`alter table account_sessions add column if not exists device_hash text`;
  await sql`alter table account_sessions add column if not exists role text`;
  await sql`alter table account_sessions add column if not exists user_id text`;
  await sql`alter table account_sessions add column if not exists revoked_at bigint`;
  await sql`
    create table if not exists signed_devices (
      phone text not null,
      key_hash text not null,
      bound_at bigint not null,
      revoked_at bigint,
      primary key (phone, key_hash)
    )
  `;
  return sql;
}

async function assertOpen(sql: Awaited<ReturnType<typeof db>>, phone: string) {
  const now = Date.now();
  const ip = hashValue(clientIp());
  const rows = await sql<{ fails: number; locked_until: number }>`
    select fails, locked_until from auth_lockouts where id = ${`phone:${phone}`} or id = ${`ip:${ip}`}
  `;
  if (rows.some((row) => Number(row.locked_until) > now)) throw new Error(LATER);
}

async function noteFail(sql: Awaited<ReturnType<typeof db>>, phone: string) {
  const now = Date.now();
  const ip = hashValue(clientIp());
  for (const id of [`phone:${phone}`, `ip:${ip}`]) {
    const rows = await sql<{ fails: number }>`select fails from auth_lockouts where id = ${id}`;
    const fails = Number(rows[0]?.fails ?? 0) + 1;
    const locked = fails >= MAX_TRIES ? now + lockoutMs(fails) : 0;
    await sql`
      insert into auth_lockouts (id, fails, locked_until)
      values (${id}, ${fails}, ${locked})
      on conflict (id) do update set fails = ${fails}, locked_until = ${locked}
    `;
    if (id.startsWith("phone:") && fails >= 3) {
      void import("@/lib/intrusion.server")
        .then((mod) => mod.noteIntrusion({ kind: fails >= MAX_TRIES ? "lockout" : "code", ip: clientIp(), path: `حساب •••${phone.slice(-4)}` }))
        .catch(() => undefined);
    }
  }
}

async function clearFails(sql: Awaited<ReturnType<typeof db>>, phone: string) {
  const ip = hashValue(clientIp());
  await sql`delete from auth_lockouts where id = ${`phone:${phone}`} or id = ${`ip:${ip}`}`;
}

export async function readActor() {
  let cookie = "";
  try {
    cookie = getCookie(SESSION_COOKIE) ?? "";
  } catch {
    return null;
  }
  let token = "";
  try {
    token = openToken(cookie);
  } catch {
    return null;
  }
  if (!token) return null;
  const sql = await db();
  const rows = await sql<{ phone: string; expires_at: number; device_hash: string | null; role: string | null; user_id: string | null; revoked_at: number | null }>`
    select phone, expires_at, device_hash, role, user_id, revoked_at
    from account_sessions where token_hash = ${hashValue(token)} limit 1
  `;
  const row = rows[0];
  if (!row || row.revoked_at || !row.device_hash || Number(row.expires_at) < Date.now()) return null;
  const members = await sql<{ role: string }>`select role from members where phone = ${row.phone} limit 1`;
  const role = (members[0]?.role === "captain" ? "captain" : members[0]?.role === "owner" ? "owner" : row.role === "captain" ? "captain" : "customer") as Role;
  return { phone: row.phone, role, userId: row.user_id || row.phone, deviceHash: row.device_hash };
}

export async function requireActor(deviceKey: string, phone?: string) {
  const { readAppOpen } = await import("@/lib/app-power.server");
  if (!(await readAppOpen())) throw new Error("التطبيق مغلق بأمر فريق حرفة.");
  const key = validKey(deviceKey);
  const keyHash = hashValue(key);
  const sql = await db();
  const known = await sql<{ phone: string }>`
    select phone from signed_devices where key_hash = ${keyHash} and revoked_at is null
  `;
  const wanted = phone ? cleanPhone(phone) : "";
  let bound = wanted ? known.find((row) => row.phone === wanted)?.phone ?? "" : known.length === 1 ? known[0]?.phone ?? "" : "";
  if (!bound && wanted) {
    const adopted = await adoptMemberDevice(sql, wanted, keyHash);
    if (adopted) bound = adopted.phone;
  }
  if (!bound) throw new Error(wanted ? "هذه العملية لصاحب الحساب فقط." : "سجل الدخول أولاً.");
  const members = await sql<{ role: string }>`select role from members where phone = ${bound} limit 1`;
  const role = (members[0]?.role === "captain" ? "captain" : members[0]?.role === "owner" ? "owner" : "customer") as Role;
  return { phone: bound, role, userId: bound, deviceHash: keyHash };
}

export async function openCustomer(phone: string, deviceKey: string) {
  return openPhone(phone, deviceKey, "customer");
}

export async function openCaptain(phone: string, deviceKey: string) {
  return openPhone(phone, deviceKey, "captain");
}

async function openPhone(phone: string, deviceKey: string, kind: Role) {
  const { readAppOpen } = await import("@/lib/app-power.server");
  if (!(await readAppOpen())) throw new Error("التطبيق مغلق بأمر فريق حرفة.");
  const clean = cleanPhone(phone);
  const keyHash = hashValue(validKey(deviceKey));
  const sql = await db();
  const members = await sql<{ role: string; trashed_at: number | null }>`
    select role, trashed_at from members where phone = ${clean} limit 1
  `;
  const member = members[0];
  if (!member || member.trashed_at) {
    const held = await accountHold(sql, clean, kind === "captain" ? "captain" : "customer");
    throw new Error(held ? "حسابك قيد المراجعة" : "الحساب غير مفعّل. انتظر موافقة فريق حرفة.");
  }
  const devices = await sql<{ revoked_at: number | null }>`
    select revoked_at from signed_devices where phone = ${clean} and key_hash = ${keyHash} limit 1
  `;
  if (!devices[0] || devices[0].revoked_at) {
    const adopted = devices[0]?.revoked_at ? null : await adoptMemberDevice(sql, clean, keyHash);
    if (!adopted) throw new Error("هذا الحساب مؤمَّن على جهاز آخر. أعد التسجيل وانتظر موافقة فريق حرفة.");
  }
  const role: Role = member.role === "owner" ? "owner" : member.role === "captain" ? "captain" : "customer";
  if (kind === "captain" && role !== "captain" && role !== "owner") throw new Error("هذه العملية للكابتن فقط.");
  try {
    await issueSession(sql, clean, role === "owner" ? "captain" : role, keyHash);
  } catch {
    /* الطلب يكمل حتى لو الكوكي ما انحفظ */
  }
  return { phone: clean, role, userId: clean, deviceHash: keyHash };
}

async function adoptMemberDevice(sql: Awaited<ReturnType<typeof db>>, phone: string, keyHash: string) {
  const members = await sql<{ role: string; trashed_at: number | null }>`
    select role, trashed_at from members where phone = ${phone} limit 1
  `;
  const member = members[0];
  if (!member || member.trashed_at) return null;
  const now = Date.now();
  await sql`
    create table if not exists signed_devices (
      phone text not null,
      key_hash text not null,
      bound_at bigint not null,
      revoked_at bigint,
      primary key (phone, key_hash)
    )
  `;
  await sql`
    insert into signed_devices (phone, key_hash, bound_at, revoked_at)
    values (${phone}, ${keyHash}, ${now}, null)
    on conflict (phone, key_hash) do update set revoked_at = null, bound_at = ${now}
  `;
  const role: Role = member.role === "owner" ? "owner" : member.role === "captain" ? "captain" : "customer";
  return { phone, role };
}

async function issueSession(sql: Awaited<ReturnType<typeof db>>, phone: string, role: Role, keyHash: string) {
  await warmSessionSecret(sql);
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  await sql`
    insert into account_sessions (token_hash, phone, expires_at, device_hash, role, user_id, revoked_at)
    values (${hashValue(token)}, ${phone}, ${now + SESSION_MS}, ${keyHash}, ${role}, ${phone}, null)
  `;
  setCookie(SESSION_COOKIE, signToken(token), cookieOptions(SESSION_MS / 1000));
}

export async function deskReady(sql: Awaited<ReturnType<typeof db>>) {
  await sql`
    create table if not exists desk_codes (
      phone text not null,
      purpose text not null,
      name text not null default '',
      code text not null,
      device_hash text not null default '',
      created_at bigint not null,
      approved_at bigint,
      primary key (phone, purpose)
    )
  `;
  await sql`alter table desk_codes add column if not exists email text not null default ''`.catch(() => undefined);
  await sql`alter table desk_codes add column if not exists address text not null default ''`.catch(() => undefined);
  await sql`alter table desk_codes add column if not exists rejected_at bigint`.catch(() => undefined);
  await sql`
    create table if not exists join_queue (
      phone text not null,
      purpose text not null,
      name text not null default '',
      address text not null default '',
      email text not null default '',
      code text not null default '',
      created_at bigint not null,
      decided_at bigint,
      primary key (phone, purpose)
    )
  `;
}

export async function accountHold(sql: Awaited<ReturnType<typeof db>>, phone: string, purpose: "customer" | "captain") {
  const pending = await sql<{ phone: string }>`
    select phone from desk_codes
    where phone = ${phone} and purpose = ${purpose} and approved_at is null and rejected_at is null
    limit 1
  `.catch(() => []);
  if (!pending[0]) return false;
  const role = purpose === "captain" ? "captain" : "customer";
  const members = await sql<{ role: string; trashed_at: number | null }>`
    select role, trashed_at from members where phone = ${phone} limit 1
  `.catch(() => []);
  const member = members[0];
  if (member && !member.trashed_at && (member.role === role || member.role === "owner")) return false;
  return true;
}

export async function heldDevice(sql: Awaited<ReturnType<typeof db>>, deviceKey: string, purpose: "customer" | "captain") {
  let hash = "";
  try {
    hash = hashValue(validKey(deviceKey));
  } catch {
    return false;
  }
  const rows = await sql<{ phone: string }>`
    select phone from desk_codes
    where purpose = ${purpose} and device_hash = ${hash} and approved_at is null and rejected_at is null
    limit 1
  `.catch(() => []);
  if (!rows[0]) return false;
  return accountHold(sql, rows[0].phone, purpose);
}

async function saveDesk(
  sql: Awaited<ReturnType<typeof db>>,
  data: { phone: string; purpose: string; name?: string; deviceKey?: string; email?: string; address?: string },
  code: string,
  now: number,
) {
  await deskReady(sql);
  const name = String(data.name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  let deviceHash = "";
  if (data.deviceKey) {
    try {
      deviceHash = hashValue(validKey(data.deviceKey));
    } catch {
      deviceHash = "";
    }
  }
  const email = String(data.email ?? "").trim().toLowerCase().slice(0, 80);
  const address = String(data.address ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  await sql`
    insert into desk_codes (phone, purpose, name, code, device_hash, created_at, approved_at, email, address)
    values (${data.phone}, ${data.purpose}, ${name}, ${code}, ${deviceHash}, ${now}, null, ${email}, ${address})
    on conflict (phone, purpose) do update set
      name = excluded.name,
      code = excluded.code,
      device_hash = excluded.device_hash,
      created_at = excluded.created_at,
      approved_at = null,
      rejected_at = null,
      email = excluded.email,
      address = excluded.address
  `;
  await sql`
    insert into join_queue (phone, purpose, name, address, email, code, created_at, decided_at)
    values (${data.phone}, ${data.purpose}, ${name}, ${address}, ${email}, ${code}, ${now}, null)
    on conflict (phone, purpose) do update set
      name = excluded.name,
      address = excluded.address,
      email = excluded.email,
      code = excluded.code,
      created_at = excluded.created_at,
      decided_at = null
  `;
}

export async function readDeskStatus(data: { phone: string; purpose: "customer" | "captain"; deviceKey: string }) {
  const sql = await db();
  await deskReady(sql);
  const deviceHash = hashValue(validKey(data.deviceKey));
  const rows = await sql<{ code: string; approved_at: number | null; rejected_at: number | null; device_hash: string; created_at: number }>`
    select code, approved_at, rejected_at, device_hash, created_at from desk_codes where phone = ${data.phone} and purpose = ${data.purpose} limit 1
  `;
  const row = rows[0];
  if (!row) return { state: "wait" as const, retryAt: Date.now(), expiresAt: 0 };
  const started = Number(row.created_at);
  const retryAt = started + RESEND_MS;
  const expiresAt = started + CODE_MS;
  if (row.rejected_at) return { state: "rejected" as const, retryAt: Date.now(), expiresAt: 0 };
  if (!row.approved_at) return { state: "pending" as const, retryAt, expiresAt };
  if (row.device_hash && row.device_hash !== deviceHash) {
    await sql`update desk_codes set device_hash = ${deviceHash} where phone = ${data.phone} and purpose = ${data.purpose}`;
  }
  return { state: "approved" as const, code: row.code || "000000", retryAt, expiresAt };
}

export async function pendingJoins(sql: Awaited<ReturnType<typeof db>>) {
  await deskReady(sql);
  await sql`
    insert into join_queue (phone, purpose, name, address, email, code, created_at, decided_at)
    select phone, purpose, coalesce(name, ''), coalesce(address, ''), coalesce(email, ''), coalesce(code, ''), created_at, null
    from desk_codes
    where coalesce(approved_at, 0) = 0 and coalesce(rejected_at, 0) = 0
    on conflict (phone, purpose) do update set
      name = excluded.name,
      address = excluded.address,
      email = excluded.email,
      code = excluded.code,
      created_at = excluded.created_at,
      decided_at = null
  `.catch(() => undefined);
  const queued = await sql<{ phone: string; name: string; address: string; purpose: string; email: string; code: string; created_at: number }>`
    select phone, name, address, purpose, email, code, created_at
    from join_queue
    where decided_at is null
    order by created_at desc
    limit 80
  `.catch(() => []);
  if (queued.length) return queued;
  const desk = await sql<{ phone: string; name: string; address: string; purpose: string; created_at: number }>`
    select phone, coalesce(name, '') as name, coalesce(address, '') as address, purpose, created_at
    from desk_codes
    where coalesce(approved_at, 0) = 0
    order by created_at desc
    limit 80
  `.catch(() => []);
  return desk.map((row) => ({ ...row, email: "", code: "", created_at: Number(row.created_at) || Date.now() }));
}

export async function listDeskCodes() {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("desk");
  const rows = await pendingJoins(sql);
  return rows.map((row) => ({
    phone: row.phone,
    purpose: row.purpose === "captain" ? "captain" as const : "customer" as const,
    name: row.name,
    code: row.code,
    email: row.email || "",
    address: row.address || "",
    createdAt: Number(row.created_at),
  }));
}

async function sealRegistration(
  sql: Awaited<ReturnType<typeof db>>,
  data: { phone: string; purpose: "customer" | "captain" },
  deviceKey?: string,
) {
  await deskReady(sql);
  const forms = await sql<{ name: string; email: string; address: string; device_hash: string }>`
    select name, email, address, device_hash from desk_codes where phone = ${data.phone} and purpose = ${data.purpose} limit 1
  `;
  const form = forms[0];
  if (!form) throw new Error("لا توجد استمارة لحفظها.");
  const now = Date.now();
  const role: Role = data.purpose === "captain" ? "captain" : "customer";
  const name = String(form.name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  const address = [form.address, form.email].map((part) => String(part ?? "").trim()).filter(Boolean).join(" · ").slice(0, 120);
  const prior = await sql<{ role: string }>`select role from members where phone = ${data.phone} limit 1`.catch(() => []);
  const stored: Role = prior[0]?.role === "owner" ? "owner" : role;
  await sql`
    insert into members (phone, name, role, trade_id, city_id, address, age, fitness, photo, created_at, updated_at, trashed_at)
    values (${data.phone}, ${name}, ${stored}, ${""}, ${""}, ${address}, ${null}, ${""}, ${""}, ${now}, ${now}, null)
    on conflict (phone) do update set
      role = case when members.role = 'owner' then members.role else excluded.role end,
      name = case when excluded.name <> '' then excluded.name else members.name end,
      address = case when excluded.address <> '' then excluded.address else members.address end,
      trashed_at = null,
      updated_at = ${now}
  `;
  let keyHash = String(form.device_hash ?? "");
  if (deviceKey) {
    try { keyHash = hashValue(validKey(deviceKey)); } catch { /* يبقى جهاز الاستمارة */ }
  }
  if (keyHash) {
    await sql`
      create table if not exists signed_devices (
        phone text not null,
        key_hash text not null,
        bound_at bigint not null,
        revoked_at bigint,
        primary key (phone, key_hash)
      )
    `;
    await sql`
      insert into signed_devices (phone, key_hash, bound_at, revoked_at)
      values (${data.phone}, ${keyHash}, ${now}, null)
      on conflict (phone, key_hash) do update set revoked_at = null, bound_at = ${now}
    `;
    await sql`update signed_devices set revoked_at = ${now} where phone = ${data.phone} and key_hash <> ${keyHash} and revoked_at is null`;
  }
  await sql`update desk_codes set approved_at = ${now}, rejected_at = null where phone = ${data.phone} and purpose = ${data.purpose}`;
  await sql`update join_queue set decided_at = ${now} where phone = ${data.phone} and purpose = ${data.purpose}`.catch(() => undefined);
  return { now, role: stored, name, keyHash };
}

export async function approveDeskCode(data: { phone: string; purpose: "customer" | "captain" }) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("desk");
  const saved = await sealRegistration(sql, data);
  const body = "تمت الموافقة على انضمامك لعائلة حرفة بنجاح";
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
    values (${`join-${data.purpose}-${data.phone}`.slice(0, 80)}, ${data.phone}, ${"إدارة فريق حرفة"}, ${body}, ${saved.now})
    on conflict (id) do update set body = excluded.body, created_at = excluded.created_at
  `.catch(() => undefined);
  const { alertPhones } = await import("@/lib/push-server");
  await alertPhones([data.phone], { title: "إدارة فريق حرفة", body, url: data.purpose === "captain" ? "/captain" : "/" }).catch(() => undefined);
  return { ok: true as const };
}

export async function rejectDeskCode(data: { phone: string; purpose: "customer" | "captain" }) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("desk");
  await deskReady(sql);
  const now = Date.now();
  await sql`update desk_codes set approved_at = null, rejected_at = ${now} where phone = ${data.phone} and purpose = ${data.purpose}`;
  await sql`update join_queue set decided_at = ${now} where phone = ${data.phone} and purpose = ${data.purpose}`.catch(() => undefined);
  const body = data.purpose === "captain" ? "رفض فريق حرفة استمارة الكابتن. صحّح البيانات وأعد الإرسال." : "رفض فريق حرفة استمارة الزبون. صحّح البيانات وأعد الإرسال.";
  await sql`
    insert into admin_notices (id, phone, title, body, created_at)
    values (${`join-no-${data.purpose}-${data.phone}`.slice(0, 80)}, ${data.phone}, ${"إدارة فريق حرفة"}, ${body}, ${now})
    on conflict (id) do update set body = excluded.body, created_at = excluded.created_at
  `.catch(() => undefined);
  const { alertPhones } = await import("@/lib/push-server");
  await alertPhones([data.phone], { title: "إدارة فريق حرفة", body, url: "/settings" }).catch(() => undefined);
  return { ok: true as const };
}

export async function dropDeskCode(data: { phone: string; purpose: "customer" | "captain" }) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("desk");
  await deskReady(sql);
  await sql`delete from desk_codes where phone = ${data.phone} and purpose = ${data.purpose}`;
  await sql`delete from join_queue where phone = ${data.phone} and purpose = ${data.purpose}`.catch(() => undefined);
  await sql`delete from sms_codes where phone = ${data.phone} and purpose = ${data.purpose}`.catch(() => undefined);
  return { ok: true as const };
}

export async function sendAccessCode(data: { phone: string; purpose: "customer" | "captain"; name?: string; deviceKey?: string; code?: string; email?: string; address?: string }) {
    const sql = await db();
    const given = String(data.name ?? "").replace(/\s+/g, " ").trim();
    if (data.purpose === "captain" && given.split(" ").filter(Boolean).length < 2) throw new Error("اكتب اسم الكابتن الكامل، اسمين على الأقل.");
    if (data.purpose === "customer" && given.length < 2) throw new Error("اكتب الاسم أو الكنية.");
    const now = Date.now();
    await deskReady(sql);
    const role = data.purpose === "captain" ? "captain" : "customer";
    const members = await sql<{ role: string; trashed_at: number | null }>`
      select role, trashed_at from members where phone = ${data.phone} limit 1
    `.catch(() => []);
    const member = members[0];
    if (member && !member.trashed_at && (member.role === role || member.role === "owner")) {
      return { ok: true as const, state: "active" as const, retryAt: now, expiresAt: now };
    }
    const open = await sql<{ created_at: number; approved_at: number | null; rejected_at: number | null; device_hash: string; code: string }>`
      select created_at, approved_at, rejected_at, device_hash, code from desk_codes where phone = ${data.phone} and purpose = ${data.purpose} limit 1
    `.catch(() => []);
    const codeRow = await sql<{ expires_at: number; used_at: number | null }>`
      select expires_at, used_at from sms_codes where phone = ${data.phone} and purpose = ${data.purpose} limit 1
    `.catch(() => []);
    const desk = open[0];
    const sms = codeRow[0];
    const started = Number(desk?.created_at ?? 0);
    const pendingAge = started ? now - started : RESEND_MS;
    let deviceHash = "";
    if (data.deviceKey) {
      try { deviceHash = hashValue(validKey(data.deviceKey)); } catch { deviceHash = ""; }
    }
    if (desk?.approved_at && !desk.rejected_at) {
      const code = /^\d{6}$/.test(String(desk.code ?? "")) ? String(desk.code) : "000000";
      if (deviceHash) {
        await sql`update desk_codes set device_hash = ${deviceHash} where phone = ${data.phone} and purpose = ${data.purpose}`;
      }
      return { ok: true as const, state: "approved" as const, code, retryAt: now, expiresAt: now + CODE_MS };
    }
    const code = /^\d{6}$/.test(String(desk?.code ?? "")) && sms && !sms.used_at ? String(desk?.code) : /^\d{6}$/.test(data.code ?? "") ? String(data.code) : randomInt(0, 1_000_000).toString().padStart(6, "0");
    const remind = Boolean(desk && !desk.approved_at && !desk.rejected_at && pendingAge >= RESEND_MS && pendingAge < CODE_MS);
    if (desk && !desk.approved_at && !desk.rejected_at && pendingAge < RESEND_MS) {
      await sql`
        update desk_codes set
          name = ${given.slice(0, 80)},
          address = ${String(data.address ?? "").replace(/\s+/g, " ").trim().slice(0, 120)},
          email = ${String(data.email ?? "").trim().toLowerCase().slice(0, 80)},
          device_hash = case when ${deviceHash} <> '' then ${deviceHash} else device_hash end,
          approved_at = null,
          rejected_at = null
        where phone = ${data.phone} and purpose = ${data.purpose}
      `;
      const kept = await sql<{ phone: string }>`
        select phone from desk_codes where phone = ${data.phone} and purpose = ${data.purpose} and approved_at is null and rejected_at is null limit 1
      `;
      if (kept[0]) {
        const holdName = given.slice(0, 80);
        const holdAddress = String(data.address ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
        const holdEmail = String(data.email ?? "").trim().toLowerCase().slice(0, 80);
        await sql`
          insert into join_queue (phone, purpose, name, address, email, code, created_at, decided_at)
          values (${data.phone}, ${data.purpose}, ${holdName}, ${holdAddress}, ${holdEmail}, ${String(desk?.code ?? "")}, ${started || now}, null)
          on conflict (phone, purpose) do update set
            name = excluded.name,
            address = excluded.address,
            email = excluded.email,
            decided_at = null
        `;
        return { ok: true as const, state: "hold" as const, retryAt: started + RESEND_MS, expiresAt: started + CODE_MS };
      }
    }
    await sql`
      insert into sms_codes (phone, purpose, code_hash, expires_at, used_at, attempts, locked_until, sent_at)
      values (${data.phone}, ${data.purpose}, ${hashValue(code)}, ${now + CODE_MS}, null, 0, 0, ${now})
      on conflict (phone, purpose) do update set
        code_hash = case when ${remind} then sms_codes.code_hash else excluded.code_hash end,
        expires_at = excluded.expires_at,
        used_at = null,
        attempts = 0,
        locked_until = 0,
        sent_at = excluded.sent_at
    `.catch(() => undefined);
    await saveDesk(sql, data, remind ? String(desk?.code ?? code) : code, now);
    const stored = await sql<{ phone: string }>`
      select phone from desk_codes where phone = ${data.phone} and purpose = ${data.purpose} and approved_at is null and rejected_at is null limit 1
    `;
    if (!stored[0]) throw new Error("لم تصل الاستمارة إلى لوحة فريق حرفة. أعد الإرسال.");
    {
      const { ADMIN_PHONE } = await import("@/lib/admin-phone.server");
      const { alertPhones } = await import("@/lib/push-server");
      const who = given || "بدون اسم";
      const captain = data.purpose === "captain";
      await alertPhones([ADMIN_PHONE], {
        title: remind ? "تذكير موافقة" : "طلب تسجيل جديد",
        body: remind
          ? `${who} أعاد الإرسال. الجولة ساعة جديدة، والرمز نفسه.`
          : captain
            ? `${who} أرسل استمارة انضمام. افتح اللوحة ووافق أو ارفض.`
            : `${who} أرسل استمارة زبون. افتح اللوحة ووافق أو ارفض.`,
        url: "/owner",
      }).catch(() => undefined);
    }
    return { ok: true as const, state: remind ? "remind" as const : "round" as const, retryAt: now + RESEND_MS, expiresAt: now + CODE_MS };
}

export async function confirmAccessCode(data: { phone: string; code: string; deviceKey: string; purpose: "customer" | "captain" }) {
    const sql = await db();
    await assertOpen(sql, data.phone);
    await deskReady(sql);
    const desk = await sql<{ approved_at: number | null; rejected_at: number | null; device_hash: string }>`
      select approved_at, rejected_at, device_hash from desk_codes where phone = ${data.phone} and purpose = ${data.purpose} limit 1
    `.catch(() => []);
    if (desk[0]?.rejected_at) throw new Error("رفض فريق حرفة هذه الاستمارة. صحّح البيانات وأعد الإرسال.");
    if (!desk[0]?.approved_at) throw new Error("حسابك قيد المراجعة");
    const keyHash = hashValue(validKey(data.deviceKey));
    if (desk[0].device_hash && desk[0].device_hash !== keyHash) throw new Error("هذه العملية لصاحب الحساب فقط.");
    const saved = await sealRegistration(sql, data, data.deviceKey);
    await clearFails(sql, data.phone);
    await issueSession(sql, data.phone, saved.role === "owner" ? "captain" : saved.role, saved.keyHash || keyHash);
    return { ok: true as const, role: saved.role === "owner" ? "captain" as const : saved.role };
}

export async function resumeDeviceSession(data: { phone: string; deviceKey: string }) {
  const sql = await db();
  const keyHash = hashValue(validKey(data.deviceKey));
  const phone = cleanPhone(data.phone);
  const devices = await sql<{ revoked_at: number | null }>`
    select revoked_at from signed_devices where phone = ${phone} and key_hash = ${keyHash} limit 1
  `;
  const device = devices[0];
  if (!device || device.revoked_at) {
    const member = (await sql<{ phone: string }>`select phone from members where phone = ${phone} and trashed_at is null limit 1`)[0];
    if (member) {
      void import("@/lib/intrusion.server")
        .then((mod) => mod.noteIntrusion({ kind: "device", ip: clientIp(), path: `حساب •••${phone.slice(-4)}` }))
        .catch(() => undefined);
    }
    throw new Error("هذا الحساب مؤمَّن على جهاز آخر. أعد التسجيل وانتظر موافقة فريق حرفة.");
  }
  const members = await sql<{ role: string; trashed_at: number | null }>`select role, trashed_at from members where phone = ${phone} limit 1`;
  const member = members[0];
  if (!member || member.trashed_at) throw new Error("حُذفت معلوماتك. حدّثها وأعد إرسال الاستمارة إلى فريق حرفة حتى يُفتح التطبيق.");
  const role: Role = member.role === "captain" ? "captain" : member.role === "owner" ? "owner" : "customer";
  await issueSession(sql, phone, role, keyHash);
  return { ok: true as const, role };
}

export async function openDeviceForPayment(phone: string, deviceKey: string) {
  const sql = await db();
  const clean = cleanPhone(phone);
  const keyHash = hashValue(validKey(deviceKey));
  const byKey = await sql<{ phone: string; revoked_at: number | null }>`
    select phone, revoked_at from signed_devices where key_hash = ${keyHash} and revoked_at is null limit 1
  `;
  if (byKey[0] && byKey[0].phone !== clean) throw new Error("هذا الجهاز مرتبط بحساب آخر.");
  const byPhone = await sql<{ key_hash: string }>`
    select key_hash from signed_devices where phone = ${clean} and revoked_at is null limit 1
  `;
  if (byPhone[0] && byPhone[0].key_hash !== keyHash) throw new Error("سجل الدخول أولاً.");
  if (!byPhone[0]) throw new Error("هذا الحساب مؤمَّن. أعد التسجيل وانتظر موافقة فريق حرفة.");
  const members = await sql<{ trashed_at: number | null }>`select trashed_at from members where phone = ${clean} limit 1`;
  if (!members[0] || members[0].trashed_at) throw new Error("الحساب غير مفعّل. انتظر موافقة فريق حرفة.");
  await issueSession(sql, clean, "captain", keyHash);
  return { phone: clean };
}

export async function lockAccountToDevice(data: { phone: string; deviceKey: string }) {
  const sql = await db();
  const phone = cleanPhone(data.phone);
  const keyHash = hashValue(validKey(data.deviceKey));
  const devices = await sql<{ revoked_at: number | null }>`
    select revoked_at from signed_devices where phone = ${phone} and key_hash = ${keyHash} limit 1
  `;
  if (!devices[0] || devices[0].revoked_at) throw new Error("هذا الجهاز غير معتمد على الحساب.");
  const members = await sql<{ role: string; trashed_at: number | null }>`select role, trashed_at from members where phone = ${phone} limit 1`;
  const member = members[0];
  if (!member || member.trashed_at) throw new Error("حُذفت معلوماتك. حدّثها وأعد إرسال الاستمارة إلى فريق حرفة حتى يُفتح التطبيق.");
  const now = Date.now();
  await sql`update signed_devices set revoked_at = ${now} where phone = ${phone} and key_hash <> ${keyHash} and revoked_at is null`;
  await sql`update account_sessions set revoked_at = ${now} where phone = ${phone} and (device_hash is null or device_hash <> ${keyHash}) and revoked_at is null`;
  const role: Role = member.role === "captain" ? "captain" : member.role === "owner" ? "owner" : "customer";
  await issueSession(sql, phone, role === "owner" ? "captain" : role, keyHash);
  return { ok: true as const };
}

export async function releaseThisDevice(data: { phone: string; deviceKey: string }) {
  const sql = await db();
  const phone = cleanPhone(data.phone);
  const keyHash = hashValue(validKey(data.deviceKey));
  const now = Date.now();
  await sql`update signed_devices set revoked_at = ${now} where phone = ${phone} and key_hash = ${keyHash} and revoked_at is null`;
  await sql`update account_sessions set revoked_at = ${now} where phone = ${phone} and device_hash = ${keyHash} and revoked_at is null`;
  return { ok: true as const };
}

export async function ownerLockAccount(data: { phone: string }) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("lock");
  const phone = cleanPhone(data.phone);
  const now = Date.now();
  await sql`update signed_devices set revoked_at = ${now} where phone = ${phone} and revoked_at is null`;
  await sql`update account_sessions set revoked_at = ${now} where phone = ${phone} and revoked_at is null`;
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
    values (${`lock-${phone}-${now}`}, ${phone}, ${"تأمين الحساب"}, ${"أُمّن حسابك. سجّل من جهازك من جديد وانتظر موافقة فريق حرفة."}, ${now})
  `.catch(() => undefined);
  return { ok: true as const };
}
