import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { deleteCookie, getCookie, getRequest, getRequestIP, setCookie, setResponseStatus } from "@tanstack/react-start/server";
import { acceptableOwnerPin, failureDelayMs, lockoutMs, maskIp, OWNER_ATTEMPT_GAP_MS, OWNER_COOKIE, OWNER_COOKIE_MAX_AGE } from "@/lib/security";

const OWNER_ID = "owner";

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function sameSecret(left: string, right: string) {
  const a = Buffer.from(sha256(left));
  const b = Buffer.from(sha256(right));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function hashPin(pin: string) {
  const salt = randomBytes(16);
  const key = scryptSync(pin, salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

export function pinMatches(pin: string, stored: string) {
  if (stored.startsWith("scrypt$")) {
    const parts = stored.split("$");
    const salt = Buffer.from(parts[1] ?? "", "base64url");
    const expected = Buffer.from(parts[2] ?? "", "base64url");
    if (salt.length < 8 || expected.length < 16) return false;
    const given = scryptSync(pin, salt, expected.length, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    return given.length === expected.length && timingSafeEqual(given, expected);
  }
  if (!/^[a-f0-9]{64}$/.test(stored)) return false;
  const legacy = sha256(`direct-job-iq-owner:${pin}`);
  const a = Buffer.from(legacy);
  const b = Buffer.from(stored);
  return a.length === b.length && timingSafeEqual(a, b);
}

const IDLE_MS = 20 * 60 * 1000;

function clientUa() {
  try {
    return getRequest().headers.get("user-agent") ?? "";
  } catch {
    return "";
  }
}
function clientIp() {
  try {
    return getRequestIP({ xForwardedFor: true }) || "0";
  } catch {
    return "0";
  }
}

function audit(event: string, ok: boolean) {
  console.info(
    JSON.stringify({
      event,
      ok,
      at: new Date().toISOString(),
      ip: maskIp(clientIp()),
      actor: OWNER_ID,
      requestId: randomBytes(4).toString("hex"),
    }),
  );
}

async function guardTable(sql: Awaited<ReturnType<typeof import("@/lib/db").getSql>>) {
  await sql`
    create table if not exists owner_login_guard (
      id text primary key,
      fails integer not null,
      locked_until bigint not null
    )
  `;
  await sql`alter table owner_login_guard add column if not exists last_try bigint not null default 0`;
  await sql`
    create table if not exists owner_sessions (
      token_hash text primary key,
      owner_id text not null,
      expires_at bigint not null,
      created_at bigint not null
    )
  `;
  await sql`alter table owner_sessions add column if not exists ua_hash text not null default ''`;
  await sql`alter table owner_sessions add column if not exists seen_at bigint not null default 0`;
  await sql`
    create table if not exists owner_login_attempts (
      id text primary key,
      at bigint not null,
      ip_mask text not null,
      ok integer not null
    )
  `;
}

function wait(ms: number) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function recordFailure(sql: Awaited<ReturnType<typeof import("@/lib/db").getSql>>, at: number) {
  const id = randomBytes(8).toString("hex");
  await sql`
    insert into owner_login_attempts (id, at, ip_mask, ok)
    values (${id}, ${at}, ${maskIp(clientIp())}, ${0})
  `;
}

function cookieOptions() {
  let secure = false;
  try {
    const req = getRequest();
    const forwarded = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const proto = forwarded || new URL(req.url).protocol.replace(":", "");
    secure = proto === "https";
  } catch {
    secure = false;
  }
  const production = process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
  return { httpOnly: true, secure: production || secure, sameSite: "strict" as const, path: "/", maxAge: OWNER_COOKIE_MAX_AGE };
}

export async function loginOwner(pin: string) {
  const shapeOk = acceptableOwnerPin(pin);
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await guardTable(sql);
  const ipKey = sha256(clientIp());
  const now = Date.now();
  const guard = await sql<{ fails: number; locked_until: number; last_try: number }>`
    select fails, locked_until, last_try from owner_login_guard where id = ${ipKey}
  `;
  const fails = guard[0]?.fails ?? 0;
  const lockedUntil = Number(guard[0]?.locked_until ?? 0);
  const lastTry = Number(guard[0]?.last_try ?? 0);
  if (lockedUntil > now) {
    await recordFailure(sql, now);
    audit("owner_login_locked", false);
    await wait(failureDelayMs());
    setResponseStatus(429);
    throw new Error("محاولات كثيرة. انتظر ثم أعد المحاولة.");
  }
  if (lastTry > 0 && now - lastTry < OWNER_ATTEMPT_GAP_MS) {
    audit("owner_login_gap", false);
    await wait(OWNER_ATTEMPT_GAP_MS - (now - lastTry));
    setResponseStatus(429);
    throw new Error("انتظر قليلاً ثم أعد المحاولة.");
  }
  await sql`
    insert into owner_login_guard (id, fails, locked_until, last_try)
    values (${ipKey}, ${fails}, ${lockedUntil}, ${now})
    on conflict (id) do update set last_try = ${now}
  `;
  const rows = await sql<{ pin_hash: string | null }>`select pin_hash from app_control where id = 1`;
  const stored = rows[0]?.pin_hash || "";
  const initial = process.env.OWNER_INITIAL_PIN;
  const ok = shapeOk && ((stored && pinMatches(pin, stored)) || Boolean(!stored && initial && sameSecret(initial, pin)));
  if (!ok) {
    const next = fails + 1;
    const lock = now + lockoutMs(next);
    await sql`
      insert into owner_login_guard (id, fails, locked_until, last_try)
      values (${ipKey}, ${next}, ${lock}, ${now})
      on conflict (id) do update set fails = ${next}, locked_until = ${lock}, last_try = ${now}
    `;
    await recordFailure(sql, now);
    audit("owner_login", false);
    if (next >= 5) {
      void import("@/lib/intrusion.server")
        .then((mod) => mod.noteIntrusion({ kind: "lockout", ip: clientIp(), path: "/owner" }))
        .catch(() => undefined);
    }
    await wait(failureDelayMs());
    setResponseStatus(401);
    throw new Error("الرقم السري غير صحيح");
  }
  if (!stored.startsWith("scrypt$")) {
    const nextHash = hashPin(pin);
    await sql`update app_control set pin_hash = ${nextHash} where id = 1`;
  }
  await sql`delete from owner_login_guard where id = ${ipKey}`;
  await sql`delete from owner_sessions where owner_id = ${OWNER_ID}`;
  const token = randomBytes(32).toString("base64url");
  const expires = now + OWNER_COOKIE_MAX_AGE * 1000;
  await sql`
    insert into owner_sessions (token_hash, owner_id, expires_at, created_at, ua_hash, seen_at)
    values (${sha256(token)}, ${OWNER_ID}, ${expires}, ${now}, ${sha256(clientUa())}, ${now})
  `;
  setCookie(OWNER_COOKIE, token, cookieOptions());
  audit("owner_login", true);
  void import("@/lib/security-rate.server")
    .then((m) => m.appendShieldAuditLog(sql, { actor: OWNER_ID, category: "auth", action: "owner_login", ok: true, ipMask: maskIp(clientIp()) }))
    .catch(() => undefined);
  return { ok: true as const };
}

export async function assertOwnerPassword(pin: string) {
  const sql = await requireOwner("password");
  const shapeOk = acceptableOwnerPin(pin);
  const ipKey = sha256(clientIp());
  const now = Date.now();
  const guard = await sql<{ fails: number; locked_until: number; last_try: number }>`
    select fails, locked_until, last_try from owner_login_guard where id = ${ipKey}
  `;
  const fails = guard[0]?.fails ?? 0;
  const lockedUntil = Number(guard[0]?.locked_until ?? 0);
  const lastTry = Number(guard[0]?.last_try ?? 0);
  if (lockedUntil > now) {
    await recordFailure(sql, now);
    audit("owner_password_locked", false);
    await wait(failureDelayMs());
    setResponseStatus(429);
    throw new Error("محاولات كثيرة. انتظر ثم أعد المحاولة.");
  }
  if (lastTry > 0 && now - lastTry < OWNER_ATTEMPT_GAP_MS) {
    audit("owner_password_gap", false);
    await wait(OWNER_ATTEMPT_GAP_MS - (now - lastTry));
    setResponseStatus(429);
    throw new Error("انتظر قليلاً ثم أعد المحاولة.");
  }
  await sql`
    insert into owner_login_guard (id, fails, locked_until, last_try)
    values (${ipKey}, ${fails}, ${lockedUntil}, ${now})
    on conflict (id) do update set last_try = ${now}
  `;
  const rows = await sql<{ pin_hash: string | null }>`select pin_hash from app_control where id = 1`;
  const stored = rows[0]?.pin_hash || "";
  const initial = process.env.OWNER_INITIAL_PIN;
  const ok = shapeOk && ((stored && pinMatches(pin, stored)) || Boolean(!stored && initial && sameSecret(initial, pin)));
  if (!ok) {
    const next = fails + 1;
    const lock = now + lockoutMs(next);
    await sql`
      insert into owner_login_guard (id, fails, locked_until, last_try)
      values (${ipKey}, ${next}, ${lock}, ${now})
      on conflict (id) do update set fails = ${next}, locked_until = ${lock}, last_try = ${now}
    `;
    await recordFailure(sql, now);
    audit("owner_password", false);
    await wait(failureDelayMs());
    setResponseStatus(401);
    throw new Error("كلمة المرور غير صحيحة");
  }
  if (stored && !stored.startsWith("scrypt$")) {
    await sql`update app_control set pin_hash = ${hashPin(pin)} where id = 1`;
  }
  await sql`delete from owner_login_guard where id = ${ipKey}`;
  audit("owner_password", true);
  return sql;
}

export async function changeOwnerPin(current: string, next: string) {
  const sql = await assertOwnerPassword(current);
  if (!acceptableOwnerPin(next)) throw new Error("الرمز الجديد ست أرقام");
  if (next === current) throw new Error("اختر رمزاً مختلفاً عن الحالي");
  await sql`update app_control set pin_hash = ${hashPin(next)} where id = 1`;
  audit("owner_pin_changed", true);
  return { ok: true as const };
}

export async function requireOwner(action: string) {
  const allowed = new Set([
    "brief", "source", "fee", "release", "brand", "banUser", "liftBan", "dossiers", "trial",
    "vouchers", "receipts", "zaincash", "zaincash-treasury", "customer-receipt", "zaincash-withdraw",
    "memberFile", "sendNotice", "trashMember", "card-orders", "reveal-card", "devices", "desk",
    "power", "password", "lock", "intrusion", "roles", "factory", "mail", "storage_prune",
    "shield", "shield-approve", "resident-verifications", "resident-file", "ownerDelete", "disputes", "identity",
  ]);
  if (!allowed.has(action)) {
    setResponseStatus(403);
    throw new Error("unauthorized");
  }
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await guardTable(sql);
  const token = getCookie(OWNER_COOKIE) ?? "";
  if (token.length < 32) {
    setResponseStatus(401);
    audit(`owner_${action}`, false);
    throw new Error("unauthorized");
  }
  const now = Date.now();
  const rows = await sql<{ owner_id: string; ua_hash: string; seen_at: number }>`
    select owner_id, ua_hash, seen_at from owner_sessions where token_hash = ${sha256(token)} and expires_at > ${now} limit 1
  `;
  const session = rows[0];
  const ua = sha256(clientUa());
  const idle = now - Number(session?.seen_at ?? 0);
  if (!session || !session.ua_hash || session.ua_hash !== ua || idle > IDLE_MS) {
    if (token) await sql`delete from owner_sessions where token_hash = ${sha256(token)}`.catch(() => undefined);
    setResponseStatus(401);
    audit(`owner_${action}`, false);
    throw new Error("unauthorized");
  }
  if (idle > 60_000) {
    await sql`update owner_sessions set seen_at = ${now} where token_hash = ${sha256(token)}`.catch(() => undefined);
  }
  audit(`owner_${action}`, true);
  if (["banUser", "liftBan", "factory", "power", "trial", "roles", "devices", "desk", "password", "lock", "zaincash-withdraw", "shield-approve", "resident-verifications", "disputes", "ownerDelete", "identity"].includes(action)) {
    void import("@/lib/security-rate.server")
      .then((m) => m.appendShieldAuditLog(sql, { actor: OWNER_ID, category: "owner-action", action, ok: true, ipMask: maskIp(clientIp()) }))
      .catch(() => undefined);
  }
  return sql;
}

export async function logoutOwner() {
  const token = getCookie(OWNER_COOKIE) ?? "";
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await guardTable(sql);
  if (token) await sql`delete from owner_sessions where token_hash = ${sha256(token)}`;
  deleteCookie(OWNER_COOKIE, { httpOnly: true, secure: cookieOptions().secure, sameSite: "strict", path: "/" });
  audit("owner_logout", true);
  return { ok: true as const };
}
