import { createHmac, createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { deleteCookie, getCookie, getRequest, setCookie } from "@tanstack/react-start/server";
import { consumeRate, lockoutMs, type RateBucket } from "@/lib/security";
import { readOpenDeskRows } from "@/lib/desk-rows";
import { toIraqiPhone } from "@/lib/phone";

const SESSION_COOKIE = "harfaa-account";
const CODE_MS = 60 * 60 * 1000;
const APPROVAL_MS = 60 * 60 * 1000;
const RESEND_MS = 15 * 60 * 1000;
const SESSION_MS = 12 * 60 * 60 * 1000;
const ACCOUNT_IDLE_MS = 4 * 60 * 60 * 1000;
const MAX_TRIES = 5;
const LATER = "محاولات كثيرة. حاول لاحقاً.";
const accessSendHits = new Map<string, RateBucket>();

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
  const phone = toIraqiPhone(value);
  if (!phone) throw new Error("رقم الهاتف عراقي من 11 خانة ويبدأ بـ 07.");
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

function clientUa() {
  try {
    return getRequest()?.headers.get("user-agent") ?? "";
  } catch {
    return "";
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

export function clearSessionCookie() {
  const opts = cookieOptions(0);
  try {
    deleteCookie(SESSION_COOKIE, opts);
  } catch {
    /* ignore outside request context */
  }
  if (opts.domain) {
    try {
      const { domain: _ignored, ...hostOnly } = opts;
      deleteCookie(SESSION_COOKIE, hostOnly);
    } catch {
      /* ignore */
    }
  }
}

const accessSchemaReady = new WeakMap<object, Promise<void>>();

async function db() {
  const { getSql, oncePerDb } = await import("@/lib/db");
  const sql = await getSql();
  await warmSessionSecret(sql);
  await oncePerDb(accessSchemaReady, sql, async () => {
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
    await sql`alter table account_sessions add column if not exists ua_hash text not null default ''`;
    await sql`alter table account_sessions add column if not exists seen_at bigint not null default 0`;
    await sql`
      create table if not exists signed_devices (
        phone text not null,
        key_hash text not null,
        bound_at bigint not null,
        revoked_at bigint,
        primary key (phone, key_hash)
      )
    `;
  });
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
  const tokenHash = hashValue(token);
  const rows = await sql<{
    phone: string;
    expires_at: number;
    device_hash: string | null;
    role: string | null;
    user_id: string | null;
    revoked_at: number | null;
    ua_hash?: string | null;
    seen_at?: number | null;
  }>`
    select phone, expires_at, device_hash, role, user_id, revoked_at, ua_hash, seen_at
    from account_sessions where token_hash = ${tokenHash} limit 1
  `;
  const row = rows[0];
  const now = Date.now();
  if (!row || row.revoked_at || !row.device_hash || Number(row.expires_at) < now) return null;
  const currentUa = clientUa();
  const uaMismatch = Boolean(row.ua_hash && currentUa && !sameHash(row.ua_hash, hashValue(currentUa)));
  const lastSeen = Number(row.seen_at ?? 0);
  const idleExpired = lastSeen > 0 && now - lastSeen > ACCOUNT_IDLE_MS;
  if (uaMismatch || idleExpired) {
    await sql`update account_sessions set revoked_at = ${now} where token_hash = ${tokenHash} and revoked_at is null`.catch(() => undefined);
    clearSessionCookie();
    return null;
  }
  const bound = await sql<{ key_hash: string }>`
    select key_hash from signed_devices
    where phone = ${row.phone} and key_hash = ${row.device_hash} and revoked_at is null
    limit 1
  `.catch(() => []);
  if (!bound[0]) return null;
  const members = await sql<{ role: string; trashed_at: number | null }>`
    select role, trashed_at from members where phone = ${row.phone} limit 1
  `;
  if (members[0]?.trashed_at) return null;
  const role = (members[0]?.role === "captain" ? "captain" : members[0]?.role === "owner" ? "owner" : row.role === "captain" ? "captain" : "customer") as Role;
  if (role !== "owner") {
    const { getForeignVerificationBlock } = await import("@/lib/resident-verification.server");
    if (await getForeignVerificationBlock(sql, row.phone)) return null;
  }
  if (now - lastSeen > 60_000) {
    await sql`update account_sessions set seen_at = ${now} where token_hash = ${tokenHash}`.catch(() => undefined);
  }
  return { phone: row.phone, role, userId: row.user_id || row.phone, deviceHash: row.device_hash };
}

async function reviveApproved(sql: Awaited<ReturnType<typeof db>>, phone: string, keyHash: string) {
  await deskReady(sql);
  const { getForeignVerificationBlock } = await import("@/lib/resident-verification.server");
  if (await getForeignVerificationBlock(sql, phone)) return null;
  const rows = await sql<{ purpose: string; name: string }>`
    select purpose, name from desk_codes
    where phone = ${phone}
      and coalesce(approved_at, 0) > 0
      and coalesce(rejected_at, 0) <= 0
    limit 1
  `.catch(() => []);
  const row = rows[0];
  if (!row) return null;
  const now = Date.now();
  const role: Role = row.purpose === "captain" ? "captain" : "customer";
  const name = String(row.name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  await sql`
    insert into members (phone, name, role, trade_id, city_id, address, age, fitness, photo, created_at, updated_at, trashed_at)
    values (${phone}, ${name}, ${role}, ${""}, ${""}, ${""}, ${null}, ${""}, ${""}, ${now}, ${now}, null)
    on conflict (phone) do update set
      role = case when members.role = 'owner' then members.role else excluded.role end,
      name = case when excluded.name <> '' then excluded.name else members.name end,
      trashed_at = null,
      updated_at = ${now}
  `;
  return adoptMemberDevice(sql, phone, keyHash);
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
    const adopted = (await adoptMemberDevice(sql, wanted, keyHash)) ?? (await reviveApproved(sql, wanted, keyHash));
    if (adopted) bound = adopted.phone;
  }
  if (!bound) {
    if (wanted) {
      const pending = await sql<{ phone: string }>`
        select phone from desk_codes
        where phone = ${wanted} and coalesce(approved_at, 0) <= 0 and coalesce(rejected_at, 0) <= 0
        limit 1
      `.catch(() => []);
      if (pending[0]) throw new Error("حسابك قيد المراجعة");
    }
    throw new Error(wanted ? "هذه العملية لصاحب الحساب فقط." : "سجل الدخول أولاً.");
  }
  const members = await sql<{ role: string }>`select role from members where phone = ${bound} limit 1`;
  const role = (members[0]?.role === "captain" ? "captain" : members[0]?.role === "owner" ? "owner" : "customer") as Role;
  if (role !== "owner") {
    const { getForeignVerificationBlock } = await import("@/lib/resident-verification.server");
    const foreignBlock = await getForeignVerificationBlock(sql, bound);
    if (foreignBlock) throw new Error(foreignBlock);
  }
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
  let member = members[0];
  if (member?.role !== "owner") {
    const { getForeignVerificationBlock } = await import("@/lib/resident-verification.server");
    const foreignBlock = await getForeignVerificationBlock(sql, clean);
    if (foreignBlock) throw new Error(foreignBlock);
  }
  if (!member || member.trashed_at) {
    const revived = await reviveApproved(sql, clean, keyHash);
    if (revived) {
      const again = await sql<{ role: string; trashed_at: number | null }>`
        select role, trashed_at from members where phone = ${clean} limit 1
      `;
      member = again[0];
    }
  }
  if (!member || member.trashed_at) {
    const held = await accountHold(sql, clean, kind === "captain" ? "captain" : "customer");
    throw new Error(held ? "حسابك قيد المراجعة" : "الحساب غير مفعّل. انتظر موافقة فريق حرفة.");
  }
  const devices = await sql<{ revoked_at: number | null }>`
    select revoked_at from signed_devices where phone = ${clean} and key_hash = ${keyHash} limit 1
  `;
  if (!devices[0] || devices[0].revoked_at) {
    const adopted = devices[0]?.revoked_at ? null : await adoptMemberDevice(sql, clean, keyHash);
    const reclaimed = adopted ?? (await reclaimVerifiedDevice(sql, clean, keyHash));
    if (!reclaimed) throw new Error("هذا الحساب مؤمَّن على جهاز آخر. أعد التسجيل وانتظر موافقة فريق حرفة.");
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
  const known = await sql<{ key_hash: string; revoked_at: number | null }>`
    select key_hash, revoked_at from signed_devices where phone = ${phone}
  `;
  const self = known.find((row) => row.key_hash === keyHash);
  if (self?.revoked_at) return null;
  if (known.some((row) => row.key_hash !== keyHash)) return null;
  await sql`
    insert into signed_devices (phone, key_hash, bound_at, revoked_at)
    values (${phone}, ${keyHash}, ${now}, null)
    on conflict (phone, key_hash) do update set bound_at = ${now}
  `;
  const role: Role = member.role === "owner" ? "owner" : member.role === "captain" ? "captain" : "customer";
  return { phone, role };
}

/** إذا لم يكن للحساب أي جهاز نشط مربوط مسبقاً (أو فك المالك ربطه) وكان الحساب موافقاً عليه، يُربط الجهاز الحالي دون طرد جهاز آخر. */
async function reclaimVerifiedDevice(sql: Awaited<ReturnType<typeof db>>, phone: string, keyHash: string) {
  const members = await sql<{ role: string; trashed_at: number | null }>`
    select role, trashed_at from members where phone = ${phone} limit 1
  `;
  const member = members[0];
  if (!member || member.trashed_at) return null;
  const desks = await sql<{ approved_at: number | null; rejected_at: number | null; device_hash: string }>`
    select approved_at, rejected_at, coalesce(device_hash, '') as device_hash from desk_codes where phone = ${phone}
  `.catch(() => []);
  const { deskAllowsDevice } = await import("@/lib/account-guard");
  const verified = deskAllowsDevice(desks, keyHash);
  if (!verified) return null;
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
  const known = await sql<{ key_hash: string; revoked_at: number | null }>`
    select key_hash, revoked_at from signed_devices where phone = ${phone}
  `;
  const self = known.find((row) => row.key_hash === keyHash);
  if (self?.revoked_at) return null;
  // Never silently revoke an active device belonging to the legitimate account owner.
  if (known.some((row) => row.key_hash !== keyHash && !row.revoked_at)) return null;
  await sql`
    insert into signed_devices (phone, key_hash, bound_at, revoked_at)
    values (${phone}, ${keyHash}, ${now}, null)
    on conflict (phone, key_hash) do update set bound_at = ${now}, revoked_at = null
  `;
  const role: Role = member.role === "owner" ? "owner" : member.role === "captain" ? "captain" : "customer";
  return { phone, role };
}

async function issueSession(sql: Awaited<ReturnType<typeof db>>, phone: string, role: Role, keyHash: string) {
  await warmSessionSecret(sql);
  const now = Date.now();
  await sql`
    update account_sessions
    set revoked_at = ${now}
    where phone = ${phone} and device_hash = ${keyHash} and revoked_at is null
  `.catch(() => undefined);
  const token = randomBytes(32).toString("base64url");
  const ua = clientUa();
  const uaHash = ua ? hashValue(ua) : "";
  await sql`
    insert into account_sessions (token_hash, phone, expires_at, device_hash, role, user_id, revoked_at, ua_hash, seen_at)
    values (${hashValue(token)}, ${phone}, ${now + SESSION_MS}, ${keyHash}, ${role}, ${phone}, null, ${uaHash}, ${now})
  `;
  setCookie(SESSION_COOKIE, signToken(token), cookieOptions(SESSION_MS / 1000));
}

const deskSchemaReady = new WeakMap<object, Promise<void>>();

export async function deskReady(sql: Awaited<ReturnType<typeof db>>) {
  const { oncePerDb } = await import("@/lib/db");
  await oncePerDb(deskSchemaReady, sql, async () => {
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
    await sql`alter table desk_codes add column if not exists email text not null default ''`;
    await sql`alter table desk_codes add column if not exists address text not null default ''`;
    await sql`alter table desk_codes add column if not exists rejected_at bigint`;
    await sql`alter table desk_codes add column if not exists reviewed_at bigint`;
    await sql`alter table desk_codes add column if not exists fix_at bigint`;
  });
}

export async function accountHold(sql: Awaited<ReturnType<typeof db>>, phone: string, purpose: "customer" | "captain") {
  await deskReady(sql);
  const { getForeignVerificationBlock } = await import("@/lib/resident-verification.server");
  if (await getForeignVerificationBlock(sql, phone)) return true;
  const pending = await sql<{ phone: string }>`
    select phone from desk_codes
    where phone = ${phone} and purpose = ${purpose} and approved_at is null and rejected_at is null
    limit 1
  `;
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
  await deskReady(sql);
  const rows = await sql<{ phone: string }>`
    select phone from desk_codes
    where purpose = ${purpose} and device_hash = ${hash} and approved_at is null and rejected_at is null
    limit 1
  `;
  if (!rows[0]) return false;
  return accountHold(sql, rows[0].phone, purpose);
}

async function saveDesk(
  sql: Awaited<ReturnType<typeof db>>,
  data: { phone: string; purpose: string; name?: string; deviceKey?: string; email?: string; address?: string },
  code: string,
  now: number,
  keepApproval = false,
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
  const address = String(data.address ?? "").replace(/\s+/g, " ").trim().slice(0, 240);
  await sql`
    insert into desk_codes (phone, purpose, name, code, device_hash, created_at, approved_at, email, address)
    values (${data.phone}, ${data.purpose}, ${name}, ${code}, ${deviceHash}, ${now}, null, ${email}, ${address})
    on conflict (phone, purpose) do update set
      name = excluded.name,
      code = excluded.code,
      device_hash = excluded.device_hash,
      created_at = excluded.created_at,
      approved_at = case when ${keepApproval} then desk_codes.approved_at else null end,
      rejected_at = case when ${keepApproval} then desk_codes.rejected_at else null end,
      email = excluded.email,
      address = excluded.address
  `;
}

async function openIfComplete(
  sql: Awaited<ReturnType<typeof db>>,
  phone: string,
  purpose: "customer" | "captain",
  deviceKey?: string,
) {
  const { getForeignVerificationBlock } = await import("@/lib/resident-verification.server");
  if (await getForeignVerificationBlock(sql, phone)) return false;
  const forms = await sql<{ name: string; address: string }>`
    select name, address from desk_codes where phone = ${phone} and purpose = ${purpose} limit 1
  `;
  const form = forms[0];
  const name = String(form?.name ?? "").replace(/\s+/g, " ").trim();
  if (name.length < 2) return false;
  if (purpose === "captain") {
    const { isRealPersonName } = await import("@/lib/real-name");
    if (!isRealPersonName(name)) return false;
    const facts = await captainFacts(String(form?.address ?? ""));
    if (facts.gaps.length) return false;
    const { hasCaptainOfficialIdOrTeamBypassServer } = await import("@/lib/official-id-guard.server");
    if (!(await hasCaptainOfficialIdOrTeamBypassServer(sql, phone))) return false;
  }
  await sealRegistration(sql, { phone, purpose }, deviceKey);
  await sql`update desk_codes set reviewed_at = null where phone = ${phone} and purpose = ${purpose} and coalesce(reviewed_at, 0) <= 0`;
  const who = name;
  void import("@/lib/push-dispatch.server")
    .then(({ alertPhones }) => import("@/lib/admin-phone.server").then(({ ADMIN_PHONE }) => alertPhones([ADMIN_PHONE], {
      title: "تسجيل فُتح تلقائياً",
      body: purpose === "captain"
        ? `${who} استوفى شروط الكابتن وفُتح حسابه. راجعه في اللوحة.`
        : `${who} استوفى شروط الزبون وفُتح حسابه. راجعه في اللوحة.`,
      url: "/owner",
    })))
    .catch(() => undefined);
  return true;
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
  // Never disclose approval status/code or overwrite device_hash for a foreign device.
  if (row.device_hash && row.device_hash !== deviceHash) {
    return { state: "wait" as const, retryAt: Date.now(), expiresAt: 0 };
  }
  const { ensureMemberHarfaaCodeServer } = await import("@/lib/harfaa-code.server");
  const harfaaCode = await ensureMemberHarfaaCodeServer(sql, data.phone, data.purpose, started || Date.now()).catch(() => "");
  const { getResidentVerificationStatusByDevice } = await import("@/lib/resident-verification.server");
  const foreign = await getResidentVerificationStatusByDevice(sql, data.phone, deviceHash);
  if (foreign) {
    if (foreign.status === "rejected") {
      return {
        state: "rejected" as const,
        retryAt: Date.now(),
        expiresAt: 0,
        harfaaCode,
        nationalityType: "foreign" as const,
        rejectionReason: foreign.rejectionReason,
      };
    }
    if (foreign.status === "pending") {
      return {
        state: "pending" as const,
        retryAt,
        expiresAt,
        harfaaCode,
        nationalityType: "foreign" as const,
      };
    }
  }
  if (Number(row.rejected_at) > 0) return { state: "rejected" as const, retryAt: Date.now(), expiresAt: 0, harfaaCode };
  if (!(Number(row.approved_at) > 0)) {
    const opened = await openIfComplete(sql, data.phone, data.purpose, data.deviceKey).catch(() => false);
    if (!opened) return { state: "pending" as const, retryAt, expiresAt, harfaaCode };
    const again = await sql<{ code: string; approved_at: number | null; device_hash: string }>`
      select code, approved_at, device_hash from desk_codes where phone = ${data.phone} and purpose = ${data.purpose} limit 1
    `;
    if (!(Number(again[0]?.approved_at) > 0)) return { state: "pending" as const, retryAt, expiresAt, harfaaCode };
    if (again[0]?.device_hash && again[0].device_hash !== deviceHash) {
      return { state: "wait" as const, retryAt: Date.now(), expiresAt: 0 };
    }
    return { state: "approved" as const, code: again[0]?.code || "000000", retryAt, expiresAt, harfaaCode };
  }
  if (!row.device_hash) {
    const activeOther = await sql<{ key_hash: string }>`
      select key_hash from signed_devices where phone = ${data.phone} and key_hash <> ${deviceHash} and revoked_at is null limit 1
    `.catch(() => []);
    if (activeOther[0]) return { state: "wait" as const, retryAt: Date.now(), expiresAt: 0 };
    await sql`update desk_codes set device_hash = ${deviceHash} where phone = ${data.phone} and purpose = ${data.purpose} and device_hash = ''`;
  }
  return { state: "approved" as const, code: row.code || "000000", retryAt, expiresAt, harfaaCode };
}

export async function readDeskByDevice(data: { deviceKey: string; purpose: "customer" | "captain" }) {
  const sql = await db();
  await deskReady(sql);
  const deviceHash = hashValue(validKey(data.deviceKey));
  const rows = await sql<{ phone: string; name: string; code: string; address: string; approved_at: number | null; rejected_at: number | null }>`
    select phone, name, code, address, approved_at, rejected_at
    from desk_codes
    where purpose = ${data.purpose} and device_hash = ${deviceHash}
    order by created_at desc
    limit 1
  `;
  const row = rows[0];
  if (!row) return { state: "none" as const };
  const phone = row.phone;
  const name = row.name || "";
  const address = row.address || "";
  const { ensureMemberHarfaaCodeServer } = await import("@/lib/harfaa-code.server");
  const harfaaCode = await ensureMemberHarfaaCodeServer(sql, phone, data.purpose).catch(() => "");
  const { getResidentVerificationStatusByDevice } = await import("@/lib/resident-verification.server");
  const foreign = await getResidentVerificationStatusByDevice(sql, phone, deviceHash);
  if (foreign) {
    if (foreign.status === "rejected") {
      return {
        state: "rejected" as const,
        phone,
        name,
        address,
        harfaaCode,
        nationalityType: "foreign" as const,
        rejectionReason: foreign.rejectionReason,
      };
    }
    if (foreign.status === "pending") {
      return {
        state: "pending" as const,
        phone,
        name,
        address,
        harfaaCode,
        nationalityType: "foreign" as const,
      };
    }
  }
  if (Number(row.rejected_at) > 0) return { state: "rejected" as const, phone, name, address, harfaaCode };
  if (!(Number(row.approved_at) > 0)) return { state: "pending" as const, phone, name, address, harfaaCode };
  return { state: "approved" as const, phone, name, address, code: row.code || "000000", harfaaCode };
}

async function captainFacts(address: string, stored?: { tradeId?: string; cityId?: string; age?: number | null }) {
  const { readCaptainFacts } = await import("@/lib/captain-form");
  const { TRADES, CITIES } = await import("@/data/catalog");
  return readCaptainFacts(address, TRADES, CITIES, stored);
}

async function refuseCaptainForm(sql: Awaited<ReturnType<typeof db>>, phone: string, gaps: string[]) {
  const now = Date.now();
  await sql`update desk_codes set approved_at = null, rejected_at = ${now} where phone = ${phone} and purpose = 'captain'`;
  await sql`update captain_settings set radar_enabled = false where captain_id = ${phone}`.catch(() => undefined);
  const body = `رُفضت استمارة الكابتن لأنها ناقصة: ${gaps.join(" و")}. أكملها وأعد الإرسال.`;
  await sql`
    insert into admin_notices (id, phone, title, body, created_at)
    values (${`join-gap-${phone}`.slice(0, 80)}, ${phone}, ${"إدارة فريق حرفة"}, ${body}, ${now})
    on conflict (id) do update set body = excluded.body, created_at = excluded.created_at
  `.catch(() => undefined);
  return body;
}

const settleSweep = new WeakMap<object, { at: number; pending?: Promise<void> }>();

/** ينسخ الحرفة والمحافظة والعمر إلى بطاقة اللوحة، ويرفض الاستمارة إذا بقي نقص. */
export async function settleCaptainForms(sql: Awaited<ReturnType<typeof db>>, force = false) {
  await deskReady(sql);
  const now = Date.now();
  const prev = settleSweep.get(sql);
  if (!force) {
    if (prev?.pending) return prev.pending;
    if (prev && now - prev.at < 30_000) return;
  }
  const run = (async () => {
    const rows = await sql<{ phone: string; name: string; address: string; trade_id: string; city_id: string; age: number | null }>`
      select d.phone, d.name, coalesce(d.address, '') as address,
             coalesce(m.trade_id, '') as trade_id,
             coalesce(m.city_id, '') as city_id,
             m.age
      from desk_codes d
      left join members m on m.phone = d.phone and m.trashed_at is null
      where d.purpose = 'captain'
        and coalesce(d.approved_at, 0) > 0
        and coalesce(d.rejected_at, 0) <= 0
        and (
          m.phone is null
          or m.trashed_at is not null
          or m.role not in ('captain', 'owner')
          or coalesce(m.trade_id, '') = ''
          or coalesce(m.city_id, '') = ''
          or m.age is null
          or m.age < 18
          or coalesce(m.address, '') = ''
        )
    `.catch(() => []);
    for (const row of rows) {
      const phone = String(row.phone ?? "").replace(/\s/g, "");
      if (!/^07\d{9}$/.test(phone)) {
        await refuseCaptainForm(sql, row.phone, ["الهاتف"]);
        continue;
      }
      const facts = await captainFacts(row.address, { tradeId: row.trade_id, cityId: row.city_id, age: row.age });
      if (facts.gaps.length) continue;
      const name = String(row.name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
      await sql`
        insert into members (phone, name, role, trade_id, city_id, address, age, fitness, photo, created_at, updated_at, trashed_at)
        values (${row.phone}, ${name}, ${"captain"}, ${facts.tradeId}, ${facts.cityId}, ${row.address}, ${facts.age}, ${""}, ${""}, ${now}, ${now}, null)
        on conflict (phone) do update set
          role = case when members.role = 'owner' then members.role else 'captain' end,
          name = case when members.name <> '' then members.name else excluded.name end,
          trade_id = case when coalesce(members.trade_id, '') = '' then excluded.trade_id else members.trade_id end,
          city_id = case when coalesce(members.city_id, '') = '' then excluded.city_id else members.city_id end,
          age = case when members.age is null or members.age < 18 then excluded.age else members.age end,
          address = case when coalesce(members.address, '') = '' then excluded.address else members.address end,
          trashed_at = null,
          updated_at = ${now}
      `;
    }
    settleSweep.set(sql, { at: Date.now() });
  })().catch((err) => {
    settleSweep.delete(sql);
    throw err;
  });
  settleSweep.set(sql, { at: prev?.at ?? 0, pending: run });
  return run;
}

function deskOpen(approved: unknown, rejected: unknown) {
  return !(Number(approved) > 0) && !(Number(rejected) > 0);
}

export async function openDeskRows(sql: Awaited<ReturnType<typeof db>>) {
  await deskReady(sql);
  const { ensureResidentVerificationSchema } = await import("@/lib/resident-verification.server");
  await ensureResidentVerificationSchema(sql);
  const rows = await readOpenDeskRows(sql);
  const detail = await sql<{ phone: string; purpose: string; email: string; address: string }>`
    select phone, purpose, email, address from desk_codes
  `;
  const foreignRows = await sql<{ phone: string }>`
    select phone from user_verifications
    where nationality_type = 'foreign' and verification_status <> 'approved'
  `.catch(() => []);
  const foreignBlocked = new Set(foreignRows.map((item) => item.phone));
  const extra = new Map(detail.map((row) => [`${row.purpose}:${row.phone}`, row]));
  return rows
    .filter((row) => deskOpen(row.approved_at, row.rejected_at) && !foreignBlocked.has(row.phone))
    .map((row) => {
      const more = extra.get(`${row.purpose}:${row.phone}`);
      return {
        phone: row.phone,
        purpose: row.purpose === "captain" ? "captain" as const : "customer" as const,
        name: row.name || "",
        code: row.code || "",
        email: more?.email || "",
        address: more?.address || "",
        createdAt: Number(row.created_at) || Date.now(),
      };
    });
}

export async function listDeskCodes() {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("desk");
  await deskReady(sql);
  const { backfillMissingHarfaaCodesServer, getHarfaaCodesMapServer } = await import("@/lib/harfaa-code.server");
  await backfillMissingHarfaaCodesServer(sql).catch(() => undefined);
  const codesMap = await getHarfaaCodesMapServer(sql).catch(() => new Map<string, string>());
  const pending = await openDeskRows(sql);
  const autos = await sql<{
    phone: string;
    purpose: string;
    name: string;
    code: string;
    email: string;
    address: string;
    created_at: number;
    fix_at: number | null;
  }>`
    select phone, purpose, name, code, email, address, created_at, fix_at
    from desk_codes
    where coalesce(approved_at, 0) > 0
      and coalesce(rejected_at, 0) <= 0
      and coalesce(reviewed_at, 0) <= 0
    order by created_at desc
    limit 80
  `;
  const opened = autos.map((row) => {
    const purpose = row.purpose === "captain" ? ("captain" as const) : ("customer" as const);
    return {
      phone: row.phone,
      purpose,
      name: row.name || "",
      code: row.code || "",
      harfaaCode: codesMap.get(`${row.phone}:${purpose}`) || "",
      email: row.email || "",
      address: row.address || "",
      createdAt: Number(row.created_at) || Date.now(),
      review: "auto" as const,
      fixAsked: Number(row.fix_at) > 0,
    };
  });
  const waiting = pending.map((row) => ({
    ...row,
    harfaaCode: codesMap.get(`${row.phone}:${row.purpose}`) || "",
    review: "pending" as const,
    fixAsked: false,
  }));
  return [...opened, ...waiting];
}

export async function sealRegistration(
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
  const prior = await sql<{ role: string; trade_id: string; city_id: string; age: number | null }>`
    select role, trade_id, city_id, age from members where phone = ${data.phone} limit 1
  `.catch(() => []);
  const stored: Role = prior[0]?.role === "owner" ? "owner" : role;
  const tradeBits = role === "captain"
    ? await captainFacts(String(form.address ?? ""), { tradeId: prior[0]?.trade_id, cityId: prior[0]?.city_id, age: prior[0]?.age })
    : null;
  if (role === "captain" && tradeBits && tradeBits.gaps.length) {
    const body = await refuseCaptainForm(sql, data.phone, tradeBits.gaps);
    throw new Error(body);
  }
  const tradeId = tradeBits?.tradeId ?? "";
  const cityId = tradeBits?.cityId ?? "";
  const age = tradeBits?.age ?? null;
  await sql`
    insert into members (phone, name, role, trade_id, city_id, address, age, fitness, photo, created_at, updated_at, trashed_at)
    values (${data.phone}, ${name}, ${stored}, ${tradeId}, ${cityId}, ${address}, ${age}, ${""}, ${""}, ${now}, ${now}, null)
    on conflict (phone) do update set
      role = case when members.role = 'owner' then members.role else excluded.role end,
      name = case when excluded.name <> '' then excluded.name else members.name end,
      trade_id = case when excluded.trade_id <> '' then excluded.trade_id else members.trade_id end,
      city_id = case when excluded.city_id <> '' then excluded.city_id else members.city_id end,
      age = case when excluded.age is not null then excluded.age else members.age end,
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
  const { ensureMemberHarfaaCodeServer } = await import("@/lib/harfaa-code.server");
  const harfaaCode = await ensureMemberHarfaaCodeServer(sql, data.phone, data.purpose, now).catch(() => "");
  return { now, role: stored, name, keyHash, harfaaCode };
}

export async function approveDeskCode(data: { phone: string; purpose: "customer" | "captain" }) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("desk");
  const { getForeignVerificationBlock } = await import("@/lib/resident-verification.server");
  if (await getForeignVerificationBlock(sql, data.phone)) {
    throw new Error("هذا الحساب لمقيم أو أجنبي — راجعه ووافق عليه من تبويب «توثيق الأجانب» بعد فحص الوثائق.");
  }
  if (data.purpose === "captain") {
    const { ensureOfficialNationalIdSchema } = await import("@/lib/official-id-guard.server");
    const { OFFICIAL_ID_GRACE_MS } = await import("@/lib/official-id-guard");
    await ensureOfficialNationalIdSchema(sql);
    const now = Date.now();
    await sql`
      insert into user_national_id_records (
        phone, role, registered_at, deadline_at, team_allowed, team_allowed_at, team_allowed_note, updated_at
      ) values (
        ${data.phone}, 'captain', ${now}, ${now + OFFICIAL_ID_GRACE_MS}, true, ${now}, ${"تجاهل الموافقة / سماح فريق حرفة"}, ${now}
      )
      on conflict (phone) do update set
        role = 'captain',
        team_allowed = case
          when user_national_id_records.status in ('submitted', 'approved')
           and coalesce(user_national_id_records.national_id_encrypted, '') <> ''
          then user_national_id_records.team_allowed
          else true
        end,
        team_allowed_at = case
          when user_national_id_records.status in ('submitted', 'approved')
           and coalesce(user_national_id_records.national_id_encrypted, '') <> ''
          then user_national_id_records.team_allowed_at
          else ${now}
        end,
        team_allowed_note = case
          when user_national_id_records.status in ('submitted', 'approved')
           and coalesce(user_national_id_records.national_id_encrypted, '') <> ''
          then user_national_id_records.team_allowed_note
          else ${"تجاهل الموافقة / سماح فريق حرفة"}
        end,
        updated_at = ${now}
    `;
  }
  const saved = await sealRegistration(sql, data);
  await sql`update desk_codes set reviewed_at = ${saved.now} where phone = ${data.phone} and purpose = ${data.purpose}`;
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
  const { alertPhones } = await import("@/lib/push-dispatch.server");
  await alertPhones([data.phone], { title: "إدارة فريق حرفة", body, url: data.purpose === "captain" ? "/captain" : "/" }).catch(() => undefined);
  return { ok: true as const };
}

export async function rejectDeskCode(data: { phone: string; purpose: "customer" | "captain" }) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("desk");
  await deskReady(sql);
  const now = Date.now();
  await sql`update desk_codes set approved_at = null, rejected_at = ${now} where phone = ${data.phone} and purpose = ${data.purpose}`;
  const body = data.purpose === "captain" ? "رفض فريق حرفة استمارة الكابتن. صحّح البيانات وأعد الإرسال." : "رفض فريق حرفة استمارة الزبون. صحّح البيانات وأعد الإرسال.";
  await sql`
    insert into admin_notices (id, phone, title, body, created_at)
    values (${`join-no-${data.purpose}-${data.phone}`.slice(0, 80)}, ${data.phone}, ${"إدارة فريق حرفة"}, ${body}, ${now})
    on conflict (id) do update set body = excluded.body, created_at = excluded.created_at
  `.catch(() => undefined);
  const { alertPhones } = await import("@/lib/push-dispatch.server");
  await alertPhones([data.phone], { title: "إدارة فريق حرفة", body, url: "/settings" }).catch(() => undefined);
  return { ok: true as const };
}

export async function dropDeskCode(data: { phone: string; purpose: "customer" | "captain" }) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("desk");
  await deskReady(sql);
  const now = Date.now();
  await sql`delete from desk_codes where phone = ${data.phone} and purpose = ${data.purpose}`;
  await sql`delete from sms_codes where phone = ${data.phone} and purpose = ${data.purpose}`.catch(() => undefined);
  const rest = await sql<{ purpose: string; name: string }>`
    select purpose, name from desk_codes where phone = ${data.phone} limit 1
  `;
  if (!rest[0]) {
    await sql`update members set trashed_at = ${now}, updated_at = ${now} where phone = ${data.phone} and role <> 'owner'`.catch(() => undefined);
    await sql`update signed_devices set revoked_at = ${now} where phone = ${data.phone} and revoked_at is null`.catch(() => undefined);
    await sql`update account_sessions set revoked_at = ${now} where phone = ${data.phone} and revoked_at is null`.catch(() => undefined);
  } else if (rest[0].purpose === "customer" || rest[0].purpose === "captain") {
    const role = rest[0].purpose;
    const name = String(rest[0].name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
    await sql`
      update members set role = ${role}, name = ${name}, updated_at = ${now}
      where phone = ${data.phone} and role <> 'owner'
    `.catch(() => undefined);
  }
  return { ok: true as const };
}

export async function markDeskReviewed(data: { phone: string; purpose: "customer" | "captain" }) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("desk");
  await deskReady(sql);
  const now = Date.now();
  await sql`
    update desk_codes set reviewed_at = ${now}
    where phone = ${data.phone} and purpose = ${data.purpose} and coalesce(approved_at, 0) > 0
  `;
  return { ok: true as const };
}

export async function askDeskFix(data: { phone: string; purpose: "customer" | "captain" }) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("desk");
  await deskReady(sql);
  const now = Date.now();
  const body = data.purpose === "captain"
    ? "راجع ملفك الشخصي وصحّح بيانات الكابتن. الحساب يبقى مفتوحاً إلى أن ينهي فريق حرفة المراجعة."
    : "راجع ملفك الشخصي وصحّح الاسم أو البيانات. الحساب يبقى مفتوحاً إلى أن ينهي فريق حرفة المراجعة.";
  await sql`update desk_codes set fix_at = ${now} where phone = ${data.phone} and purpose = ${data.purpose}`;
  await sql`
    insert into admin_notices (id, phone, title, body, created_at)
    values (${`join-fix-${data.purpose}-${data.phone}`.slice(0, 80)}, ${data.phone}, ${"إدارة فريق حرفة"}, ${body}, ${now})
    on conflict (id) do update set body = excluded.body, created_at = excluded.created_at
  `.catch(() => undefined);
  const { alertPhones } = await import("@/lib/push-dispatch.server");
  await alertPhones([data.phone], { title: "إدارة فريق حرفة", body, url: "/settings" }).catch(() => undefined);
  return { ok: true as const };
}

export async function sendAccessCode(data: {
  phone: string;
  purpose: "customer" | "captain";
  name?: string;
  deviceKey?: string;
  code?: string;
  email?: string;
  address?: string;
  revise?: boolean;
  nationalityType?: "iraqi" | "foreign";
  captainNationalId?: string;
  captainNationalIdImagePath?: string;
  resident?: {
    passportNumber?: string;
    residencyExpiryDate?: string;
    passportImagePath?: string;
    residencyImagePath?: string;
    selfieWithPassportPath?: string;
  };
}) {
    const sql = await db();
    const now = Date.now();
    const ipGate = consumeRate(accessSendHits, `send-ip:${hashValue(clientIp())}`, 15, 10 * 60 * 1000, now);
    const phoneGate = consumeRate(accessSendHits, `send-phone:${data.phone}`, 8, 10 * 60 * 1000, now);
    if (!ipGate.ok || !phoneGate.ok) throw new Error(LATER);
    const given = String(data.name ?? "").replace(/\s+/g, " ").trim();
    if (given.length < 2) throw new Error(data.purpose === "captain" ? "اكتب اسم الكابتن." : "اكتب الاسم أو الكنية.");
    if (data.purpose === "captain") {
      const { assertRealPersonName } = await import("@/lib/real-name");
      assertRealPersonName(given);
      const facts = await captainFacts(String(data.address ?? ""));
      if (facts.gaps.length) throw new Error(`الاستمارة ناقصة: ${facts.gaps.join(" و")}. أكملها قبل الإرسال.`);
    }
    const nationalityType = data.nationalityType === "foreign" ? ("foreign" as const) : ("iraqi" as const);
    await deskReady(sql);
    const { accountNameClash } = await import("@/lib/account-name");
    const members = await sql<{ role: string; name: string; trashed_at: number | null }>`
      select role, name, trashed_at from members where phone = ${data.phone} limit 1
    `.catch(() => []);
    const member = members[0];
    const open = await sql<{ name: string; created_at: number; approved_at: number | null; rejected_at: number | null; device_hash: string; code: string }>`
      select name, created_at, approved_at, rejected_at, device_hash, code from desk_codes where phone = ${data.phone} and purpose = ${data.purpose} limit 1
    `;
    const desk = open[0];
    let deviceHash = "";
    if (data.deviceKey) {
      try { deviceHash = hashValue(validKey(data.deviceKey)); } catch { deviceHash = ""; }
    }
    const activeDevices = await sql<{ key_hash: string }>`
      select key_hash from signed_devices where phone = ${data.phone} and revoked_at is null
    `.catch(() => []);
    const ownedByCallerDevice = Boolean(deviceHash && activeDevices.some((row) => sameHash(row.key_hash, deviceHash)));
    const boundToOtherDevice = Boolean(activeDevices.length > 0 && !ownedByCallerDevice);
    const deskForeign = Boolean(desk?.device_hash && (!deviceHash || !sameHash(desk.device_hash, deviceHash)));
    if (data.revise) {
      const session = await readActor().catch(() => null);
      const ownsSession = Boolean(session && (session.phone === data.phone || session.role === "owner"));
      const ownsDesk = Boolean(deviceHash && desk?.device_hash && sameHash(desk.device_hash, deviceHash) && !boundToOtherDevice);
      if (!ownsSession && !ownedByCallerDevice && !ownsDesk) {
        throw new Error("هذه العملية لصاحب الحساب فقط.");
      }
    }
    const role = data.purpose === "captain" ? "captain" : "customer";
    const live = Boolean(desk && Number(desk.approved_at) > 0 && !(Number(desk.rejected_at) > 0));
    const memberLive = Boolean(member && !member.trashed_at && (member.role === role || member.role === "owner"));
    const prior = String(desk?.name || (memberLive ? member?.name : "") || "");
    const clash = accountNameClash({ given, prior, live: live || (memberLive && !desk), revise: Boolean(data.revise) });
    if (clash === "clash") throw new Error("هذا الرقم مربوط باسم واحد. لا يُفتح حساب ثانٍ. عدّل الملف من الإعدادات.");
    const { ensureMemberHarfaaCodeServer } = await import("@/lib/harfaa-code.server");
    const harfaaCode = await ensureMemberHarfaaCodeServer(sql, data.phone, data.purpose, now).catch(() => "");
    if (nationalityType === "iraqi" && clash === "same" && memberLive) {
      if (boundToOtherDevice || deskForeign) {
        throw new Error("هذا الحساب مؤمَّن على جهاز آخر. أعد التسجيل وانتظر موافقة فريق حرفة.");
      }
      return { ok: true as const, state: "active" as const, retryAt: now, expiresAt: now, harfaaCode };
    }
    const codeRow = await sql<{ expires_at: number; used_at: number | null }>`
      select expires_at, used_at from sms_codes where phone = ${data.phone} and purpose = ${data.purpose} limit 1
    `.catch(() => []);
    const sms = codeRow[0];
    if (deviceHash && !data.revise) {
      const clashDevice = await sql<{ phone: string }>`
        select phone from desk_codes
        where purpose = ${data.purpose} and device_hash = ${deviceHash} and phone <> ${data.phone}
          and coalesce(approved_at, 0) > 0 and coalesce(rejected_at, 0) <= 0
        limit 1
      `;
      if (clashDevice[0]) throw new Error("هذا الجهاز مربوط بحساب آخر من نفس النوع.");
    }
    if (!data.revise && (boundToOtherDevice || deskForeign)) {
      throw new Error("هذا الحساب مؤمَّن على جهاز آخر. أعد التسجيل وانتظر موافقة فريق حرفة.");
    }
    if (nationalityType === "foreign" && !data.revise) {
      if (!deviceHash) throw new Error("تعذر تثبيت هذا الجهاز.");
      const resident = data.resident ?? {};
      const { submitForeignVerification } = await import("@/lib/resident-verification.server");
      await submitForeignVerification(sql, {
        phone: data.phone,
        purpose: data.purpose,
        deviceHash,
        passportNumber: String(resident.passportNumber ?? ""),
        residencyExpiryDate: String(resident.residencyExpiryDate ?? ""),
        passportImagePath: String(resident.passportImagePath ?? ""),
        residencyImagePath: String(resident.residencyImagePath ?? ""),
        selfieWithPassportPath: String(resident.selfieWithPassportPath ?? ""),
      });
    } else if (nationalityType === "iraqi") {
      const { clearForeignVerificationIfIraqi } = await import("@/lib/resident-verification.server");
      await clearForeignVerificationIfIraqi(sql, data.phone);
      if (data.purpose === "captain" && !data.revise && (data.captainNationalId || data.captainNationalIdImagePath)) {
        const { attachCaptainNationalIdDuringRegistrationServer } = await import("@/lib/official-id-guard.server");
        await attachCaptainNationalIdDuringRegistrationServer(sql, {
          phone: data.phone,
          deviceHash,
          nationalId: String(data.captainNationalId ?? ""),
          nationalIdImagePath: String(data.captainNationalIdImagePath ?? ""),
          nowMs: now,
        });
      }
    }
    if (nationalityType === "iraqi" && !data.revise && desk?.approved_at && !desk.rejected_at && sms && !sms.used_at && Number(sms.expires_at) > now) {
      const captainCanOpen =
        data.purpose !== "captain"
          ? true
          : await (await import("@/lib/official-id-guard.server")).hasCaptainOfficialIdOrTeamBypassServer(sql, data.phone, now);
      if (captainCanOpen) {
        if (deviceHash && !desk.device_hash) {
          await sql`update desk_codes set device_hash = ${deviceHash} where phone = ${data.phone} and purpose = ${data.purpose} and device_hash = ''`;
        }
        return { ok: true as const, state: "approved" as const, code: desk.code || "000000", retryAt: now, expiresAt: Number(sms.expires_at), harfaaCode };
      }
    }
    const code = /^\d{6}$/.test(String(desk?.code ?? "")) && sms && !sms.used_at ? String(desk?.code) : /^\d{6}$/.test(data.code ?? "") ? String(data.code) : randomInt(0, 1_000_000).toString().padStart(6, "0");
    const remind = !data.revise && Boolean(desk && deskOpen(desk.approved_at, desk.rejected_at));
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
    await saveDesk(sql, data, remind ? String(desk?.code ?? code) : code, now, Boolean(data.revise));
    const who = given || "بدون اسم";
    const captain = data.purpose === "captain";
    if (data.revise) {
      await sql`update members set name = ${given}, updated_at = ${now} where phone = ${data.phone} and role <> 'owner'`.catch(() => undefined);
      await sql`update desk_codes set name = ${given}, reviewed_at = null, fix_at = null where phone = ${data.phone} and purpose = ${data.purpose}`;
      void import("@/lib/push-dispatch.server")
        .then(({ alertPhones }) => import("@/lib/admin-phone.server").then(({ ADMIN_PHONE }) => alertPhones([ADMIN_PHONE], {
          title: "تعديل ملف للمراجعة",
          body: `${who} غيّر ملفه. راجع الاسم الواحد في اللوحة، واحذف الحساب أو اطلب تعديلاً إن وُجد خطأ.`,
          url: "/owner",
        })))
        .catch(() => undefined);
      return { ok: true as const, state: "active" as const, retryAt: now, expiresAt: now, harfaaCode };
    }
    if (nationalityType === "foreign") {
      // Strictly keep foreign resident account in pending review (no sealRegistration, approved_at remains null)
      await sql`update desk_codes set approved_at = null, rejected_at = null, reviewed_at = null, fix_at = null where phone = ${data.phone} and purpose = ${data.purpose}`;
      return {
        ok: true as const,
        state: "pending" as const,
        retryAt: now,
        expiresAt: now + CODE_MS,
        harfaaCode,
      };
    }
    if (captain) {
      const { hasCaptainOfficialIdOrTeamBypassServer } = await import("@/lib/official-id-guard.server");
      const captainAllowedNow = await hasCaptainOfficialIdOrTeamBypassServer(sql, data.phone, now);
      if (!captainAllowedNow) {
        // Captain without National ID stays closed/pending until they attach National ID or Harfaa team allows/ignores approval
        await sql`update desk_codes set approved_at = null, rejected_at = null, reviewed_at = null, fix_at = null where phone = ${data.phone} and purpose = 'captain'`;
        void import("@/lib/push-dispatch.server")
          .then(({ alertPhones }) => import("@/lib/admin-phone.server").then(({ ADMIN_PHONE }) => alertPhones([ADMIN_PHONE], {
            title: "كابتن بانتظار الرقم الوطني أو السماح",
            body: `${who} سجّل ككابتن بدون إرفاق الرقم الوطني. يبقى حسابه مغلقاً حتى يرفع الرقم الوطني أو يسمح فريق حرفة له.`,
            url: "/owner",
          })))
          .catch(() => undefined);
        return {
          ok: true as const,
          state: "pending" as const,
          retryAt: now,
          expiresAt: now + CODE_MS,
          harfaaCode,
        };
      }
    }
    const saved = await sealRegistration(sql, data, data.deviceKey || undefined);
    await sql`update desk_codes set reviewed_at = null, fix_at = null where phone = ${data.phone} and purpose = ${data.purpose}`;
    const issued = await sql<{ code: string }>`select code from desk_codes where phone = ${data.phone} and purpose = ${data.purpose} limit 1`;
    void import("@/lib/push-dispatch.server")
      .then(({ alertPhones }) => import("@/lib/admin-phone.server").then(({ ADMIN_PHONE }) => alertPhones([ADMIN_PHONE], {
        title: "تسجيل فُتح تلقائياً",
        body: captain
          ? `${who} استوفى شروط الكابتن وفُتح حسابه. راجعه في اللوحة.`
          : `${who} استوفى شروط الزبون وفُتح حسابه. راجعه في اللوحة.`,
        url: "/owner",
      })))
      .catch(() => undefined);
    return {
      ok: true as const,
      state: "approved" as const,
      code: issued[0]?.code || code,
      retryAt: saved.now,
      expiresAt: saved.now + CODE_MS,
      harfaaCode: saved.harfaaCode || harfaaCode,
    };
}

export async function confirmAccessCode(data: { phone: string; code: string; deviceKey: string; purpose: "customer" | "captain" }) {
    const sql = await db();
    await assertOpen(sql, data.phone);
    await deskReady(sql);
    const { getForeignVerificationBlock } = await import("@/lib/resident-verification.server");
    const foreignBlock = await getForeignVerificationBlock(sql, data.phone);
    if (foreignBlock) throw new Error(foreignBlock);
    const desk = await sql<{ approved_at: number | null; rejected_at: number | null; device_hash: string; code: string }>`
      select approved_at, rejected_at, device_hash, code from desk_codes where phone = ${data.phone} and purpose = ${data.purpose} limit 1
    `;
    if (desk[0]?.rejected_at) throw new Error("رفض فريق حرفة هذه الاستمارة. صحّح البيانات وأعد الإرسال.");
    if (!desk[0]?.approved_at) throw new Error("حسابك قيد المراجعة");
    const keyHash = hashValue(validKey(data.deviceKey));
    if (desk[0].device_hash && !sameHash(desk[0].device_hash, keyHash)) throw new Error("هذه العملية لصاحب الحساب فقط.");
    if (!desk[0].device_hash) {
      const otherActive = await sql<{ key_hash: string }>`
        select key_hash from signed_devices where phone = ${data.phone} and key_hash <> ${keyHash} and revoked_at is null limit 1
      `.catch(() => []);
      if (otherActive[0]) throw new Error("هذا الحساب مؤمَّن على جهاز آخر. أعد التسجيل وانتظر موافقة فريق حرفة.");
    }
    const expectedCode = String(desk[0].code ?? "").replace(/\s/g, "");
    const givenCode = String(data.code ?? "").replace(/\s/g, "");
    if (!/^\d{6}$/.test(expectedCode) || !sameHash(hashValue(givenCode), hashValue(expectedCode))) {
      await noteFail(sql, data.phone);
      throw new Error("رمز التحقق غير صحيح.");
    }
    const saved = await sealRegistration(sql, data, data.deviceKey);
    await sql`update sms_codes set used_at = ${saved.now} where phone = ${data.phone} and purpose = ${data.purpose}`.catch(() => undefined);
    await clearFails(sql, data.phone);
    await issueSession(sql, data.phone, saved.role === "owner" ? "captain" : saved.role, saved.keyHash || keyHash);
    return { ok: true as const, role: saved.role === "owner" ? "captain" as const : saved.role, harfaaCode: saved.harfaaCode };
}

export async function resumeDeviceSession(data: { phone: string; deviceKey: string }) {
  const sql = await db();
  const keyHash = hashValue(validKey(data.deviceKey));
  const phone = cleanPhone(data.phone);
  const { getForeignVerificationBlock } = await import("@/lib/resident-verification.server");
  const foreignBlock = await getForeignVerificationBlock(sql, phone);
  if (foreignBlock) throw new Error(foreignBlock);
  const devices = await sql<{ revoked_at: number | null }>`
    select revoked_at from signed_devices where phone = ${phone} and key_hash = ${keyHash} limit 1
  `;
  const device = devices[0];
  if (!device || device.revoked_at) {
    const reclaimed = device?.revoked_at ? null : await reclaimVerifiedDevice(sql, phone, keyHash);
    if (!reclaimed) {
      const member = (await sql<{ phone: string }>`select phone from members where phone = ${phone} and trashed_at is null limit 1`)[0];
      if (member) {
        void import("@/lib/intrusion.server")
          .then((mod) => mod.noteIntrusion({ kind: "device", ip: clientIp(), path: `حساب •••${phone.slice(-4)}` }))
          .catch(() => undefined);
      }
      throw new Error("هذا الحساب مؤمَّن على جهاز آخر. أعد التسجيل وانتظر موافقة فريق حرفة.");
    }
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
  const { getForeignVerificationBlock } = await import("@/lib/resident-verification.server");
  const foreignBlock = await getForeignVerificationBlock(sql, clean);
  if (foreignBlock) throw new Error(foreignBlock);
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
  clearSessionCookie();
  return { ok: true as const };
}

export async function signOutAccountSession(data: { phone?: string; deviceKey?: string; release?: boolean }) {
  const sql = await db();
  const now = Date.now();
  let cookieToken = "";
  try {
    const raw = getCookie(SESSION_COOKIE) ?? "";
    cookieToken = raw ? openToken(raw) : "";
  } catch {
    cookieToken = "";
  }
  if (cookieToken) {
    await sql`update account_sessions set revoked_at = ${now} where token_hash = ${hashValue(cookieToken)} and revoked_at is null`.catch(() => undefined);
  }
  const clean = data.phone ? toIraqiPhone(data.phone) : "";
  let keyHash = "";
  if (data.deviceKey) {
    try {
      keyHash = hashValue(validKey(data.deviceKey));
    } catch {
      keyHash = "";
    }
  }
  if (clean && keyHash) {
    const bound = await sql<{ key_hash: string }>`
      select key_hash from signed_devices where phone = ${clean} and key_hash = ${keyHash} and revoked_at is null limit 1
    `.catch(() => []);
    if (bound[0]) {
      await sql`update account_sessions set revoked_at = ${now} where phone = ${clean} and device_hash = ${keyHash} and revoked_at is null`.catch(() => undefined);
      if (data.release) {
        await sql`update signed_devices set revoked_at = ${now} where phone = ${clean} and key_hash = ${keyHash} and revoked_at is null`.catch(() => undefined);
      }
    }
  }
  clearSessionCookie();
  return { ok: true as const };
}

export async function checkAccountSessionStatus(data: { phone: string; deviceKey: string }) {
  const sql = await db();
  const phone = cleanPhone(data.phone);
  const keyHash = hashValue(validKey(data.deviceKey));
  const now = Date.now();
  const actor = await readActor().catch(() => null);
  const devices = await sql<{ key_hash: string }>`
    select key_hash from signed_devices where phone = ${phone} and revoked_at is null
  `.catch(() => []);
  const deviceBound = devices.some((row) => sameHash(row.key_hash, keyHash));
  const members = await sql<{ role: string; trashed_at: number | null }>`
    select role, trashed_at from members where phone = ${phone} limit 1
  `.catch(() => []);
  const { getForeignVerificationBlock } = await import("@/lib/resident-verification.server");
  const foreignBlocked = Boolean(await getForeignVerificationBlock(sql, phone));
  const memberActive = Boolean(members[0] && !members[0].trashed_at && !foreignBlocked);
  let sessionActive = Boolean(actor && actor.phone === phone && sameHash(actor.deviceHash, keyHash) && !foreignBlocked);
  if (!sessionActive && deviceBound && memberActive) {
    const role: Role = members[0]?.role === "captain" ? "captain" : members[0]?.role === "owner" ? "owner" : "customer";
    try {
      await issueSession(sql, phone, role === "owner" ? "captain" : role, keyHash);
      sessionActive = true;
    } catch {
      sessionActive = false;
    }
  }
  const activeSessions = deviceBound
    ? await sql<{ c: number }>`
        select count(*)::int as c from account_sessions
        where phone = ${phone} and revoked_at is null and expires_at > ${now}
      `.catch(() => [{ c: sessionActive ? 1 : 0 }])
    : [{ c: 0 }];
  return {
    verified: deviceBound && memberActive,
    sessionActive,
    boundDevices: deviceBound ? devices.length : 0,
    activeSessions: Number(activeSessions[0]?.c ?? 0),
    exclusive: deviceBound && devices.length === 1,
  };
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
