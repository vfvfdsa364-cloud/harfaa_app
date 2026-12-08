import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { deleteCookie, getRequest, setCookie } from "@tanstack/react-start/server";
import { consumeRate, type RateBucket } from "@/lib/security";

const SESSION_COOKIE = "harfaa-account";
const CODE_MS = 5 * 60 * 1000;
const SEND_WINDOW_MS = 10 * 60 * 1000;
const MAX_SENDS = 3;
const MAX_TRIES = 5;
const claimHits = new Map<string, RateBucket>();

function cleanPhone(value: unknown) {
  const phone = String(value ?? "").replace(/\s/g, "");
  if (!/^07\d{9}$/.test(phone)) throw new Error("رقم الهاتف غير صالح.");
  return phone;
}

function hashValue(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

async function ownerHandset() {
  const { ZAIN_CASH_NUMBER } = await import("@/lib/owner-phone.server");
  return ZAIN_CASH_NUMBER;
}

function sameHash(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function cookieOptions(maxAge: number) {
  let secure = process.env.NODE_ENV === "production";
  try {
    const req = getRequest();
    const forwarded = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const proto = forwarded || new URL(req.url).protocol.replace(":", "");
    if (proto === "https") secure = true;
  } catch {
    secure = process.env.NODE_ENV === "production";
  }
  return { httpOnly: true, secure, sameSite: secure ? ("none" as const) : ("lax" as const), path: "/", maxAge };
}

async function db() {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await sql`
    create table if not exists account_sessions (
      token_hash text primary key,
      phone text not null,
      expires_at bigint not null
    )
  `;
  await sql`alter table account_sessions add column if not exists device_hash text`;
  await sql`
    create table if not exists account_devices (
      phone text primary key,
      key_hash text not null,
      bound_at bigint not null
    )
  `;
  await sql`
    create table if not exists delete_codes (
      phone text primary key,
      code_hash text not null,
      code_plain text not null,
      expires_at bigint not null,
      used_at bigint,
      attempts int not null default 0,
      sent_at bigint not null,
      sends int not null default 1
    )
  `;
  return sql;
}

export const claimAccountSession = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; deviceKey?: string };
    const deviceKey = String(row.deviceKey ?? "");
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(deviceKey)) throw new Error("تعذر تثبيت هذا الجهاز.");
    return { phone: cleanPhone(row.phone), deviceKey };
  })
  .handler(async ({ data }) => {
    const now = Date.now();
    const request = getRequest();
    const ip = request?.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "0";
    const sql = await db();
    const members = await sql<{ phone: string }>`select phone from members where phone = ${data.phone} limit 1`;
    if (!members[0]) return { ok: false as const, reason: "account" as const };
    if (!consumeRate(claimHits, `phone:${data.phone}`, 8, 10 * 60 * 1000, now).ok) return { ok: false as const, reason: "rate" as const };
    if (!consumeRate(claimHits, `ip:${ip}`, 8, 10 * 60 * 1000, now).ok) return { ok: false as const, reason: "rate" as const };
    const keyHash = hashValue(data.deviceKey);
    await sql`
      create table if not exists signed_devices (
        phone text not null,
        key_hash text not null,
        bound_at bigint not null,
        revoked_at bigint,
        primary key (phone, key_hash)
      )
    `;
    const bound = await sql<{ phone: string }>`
      select phone from signed_devices
      where phone = ${data.phone} and key_hash = ${keyHash} and revoked_at is null
      limit 1
    `;
    if (!bound[0]) return { ok: false as const, reason: "account" as const };
    await sql`
      insert into account_devices (phone, key_hash, bound_at)
      values (${data.phone}, ${keyHash}, ${now})
      on conflict (phone) do update set key_hash = ${keyHash}, bound_at = ${now}
    `;
    const token = randomBytes(32).toString("base64url");
    const expires = now + 12 * 60 * 60 * 1000;
    await sql`
      insert into account_sessions (token_hash, phone, expires_at, device_hash)
      values (${hashValue(token)}, ${data.phone}, ${expires}, ${keyHash})
    `;
    setCookie(SESSION_COOKIE, token, cookieOptions(12 * 60 * 60));
    return { ok: true as const };
  });

export const readDeleteCode = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const phone = String((input as { phone?: string } | null)?.phone ?? "").replace(/\s/g, "");
    if (!/^07\d{9}$/.test(phone)) return { phone: "" };
    return { phone };
  })
  .handler(async () => {
    return { code: "" };
  });

export const requestDeleteCode = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ phone: cleanPhone((input as { phone?: string } | null)?.phone) }))
  .handler(async ({ data }) => {
    const { accountPhone } = await import("@/lib/account-session.server");
    const current = await accountPhone();
    if (!current) throw new Error("سجل الدخول أولاً.");
    if (current !== data.phone) throw new Error("الرقم لا يطابق الحساب المسجل.");
    const sql = await db();
    const members = await sql<{ phone: string }>`select phone from members where phone = ${data.phone} limit 1`;
    if (!members[0]) throw new Error("سجل الدخول أولاً.");
    const now = Date.now();
    const prev = await sql<{ sent_at: number; sends: number }>`
      select sent_at, sends from delete_codes where phone = ${data.phone} limit 1
    `;
    const recent = prev[0] && now - Number(prev[0].sent_at) < SEND_WINDOW_MS ? Number(prev[0].sends) : 0;
    if (recent >= MAX_SENDS) throw new Error("طلبات الرمز كثيرة. انتظر عشر دقائق.");
    const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
    const expires = now + CODE_MS;
    await sql`
      insert into delete_codes (phone, code_hash, code_plain, expires_at, used_at, attempts, sent_at, sends)
      values (${data.phone}, ${hashValue(code)}, ${""}, ${expires}, null, 0, ${now}, ${recent + 1})
      on conflict (phone) do update set
        code_hash = excluded.code_hash,
        code_plain = '',
        expires_at = excluded.expires_at,
        used_at = null,
        attempts = 0,
        sent_at = excluded.sent_at,
        sends = excluded.sends
    `;
    const { sendSms } = await import("@/lib/sms.server");
    try {
      await sendSms(data.phone, code);
    } catch (error) {
      await sql`delete from delete_codes where phone = ${data.phone}`;
      throw error;
    }
    return { ok: true as const };
  });

export const eraseAccount = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; code?: string; deviceKey?: string };
    const code = String(row.code ?? "").replace(/\s/g, "");
    const deviceKey = String(row.deviceKey ?? "");
    if (!/^\d{6}$/.test(code)) throw new Error("اكتب رمز التحقق.");
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(deviceKey)) throw new Error("تعذر تثبيت هذا الجهاز.");
    return { phone: cleanPhone(row.phone), code, deviceKey };
  })
  .handler(async ({ data }) => {
    const { requireActor } = await import("@/lib/access.server");
    await requireActor(data.deviceKey, data.phone);
    if (data.phone === (await ownerHandset())) throw new Error("رقم حرفة ومحفظته لا يُحذفان من التطبيق.");
    const sql = await db();
    const rows = await sql<{ code_hash: string; expires_at: number; used_at: number | null; attempts: number }>`
      select code_hash, expires_at, used_at, attempts from delete_codes where phone = ${data.phone} limit 1
    `;
    const row = rows[0];
    if (!row || row.used_at || Number(row.expires_at) < Date.now()) throw new Error("الرمز غير صالح أو انتهت مدته.");
    if (Number(row.attempts) >= MAX_TRIES) throw new Error("محاولات كثيرة. حاول لاحقاً.");
    if (!sameHash(row.code_hash, hashValue(data.code))) {
      await sql`update delete_codes set attempts = attempts + 1 where phone = ${data.phone}`;
      throw new Error("الرمز غير صحيح.");
    }
    await sql`update delete_codes set used_at = ${Date.now()}, code_plain = '' where phone = ${data.phone}`;
    const renewTitle = "حدّث معلوماتك";
    const renewBody = "حُذفت معلوماتك من حرفة. حدّثها وأعد إرسال الاستمارة إلى فريق حرفة حتى يُفتح التطبيق من جديد.";
    await sql`
      insert into admin_notices (id, phone, title, body, created_at)
      values (${`renew-${data.phone}`.slice(0, 80)}, ${data.phone}, ${renewTitle}, ${renewBody}, ${Date.now()})
      on conflict (id) do update set title = excluded.title, body = excluded.body, created_at = excluded.created_at
    `.catch(() => undefined);
    const { alertPhoneList } = await import("@/lib/push-server");
    await alertPhoneList([data.phone], { title: renewTitle, body: renewBody, url: "/settings", tag: "harfaa-renew" }).catch(() => undefined);
    await sql`
      delete from job_messages
      where job_id in (select id from live_jobs where phone = ${data.phone} or owner_phone = ${data.phone})
    `.catch(() => undefined);
    await sql`delete from live_jobs where phone = ${data.phone} or owner_phone = ${data.phone}`.catch(() => undefined);
    await sql`delete from captain_files where phone = ${data.phone}`.catch(() => undefined);
    await sql`delete from vehicle_papers where phone = ${data.phone}`.catch(() => undefined);
    await sql`delete from captain_rank where phone = ${data.phone}`.catch(() => undefined);
    await sql`delete from members where phone = ${data.phone}`.catch(() => undefined);
    await sql`delete from push_subs where phone = ${data.phone}`.catch(() => undefined);
    await sql`delete from wallet_receipts where phone = ${data.phone}`.catch(() => undefined);
    await sql`delete from captain_wallet where phone = ${data.phone}`.catch(() => undefined);
    await sql`delete from wallet_charges where phone = ${data.phone}`.catch(() => undefined);
    await sql`delete from wallet_logs where phone = ${data.phone}`.catch(() => undefined);
    await sql`delete from zaincash_orders where user_id = ${data.phone}`.catch(() => undefined);
    await sql`delete from zaincash_payments where user_id = ${data.phone}`.catch(() => undefined);
    await sql`delete from delete_keys where phone = ${data.phone}`.catch(() => undefined);
    await sql`update account_sessions set revoked_at = ${Date.now()} where phone = ${data.phone}`.catch(() => undefined);
    await sql`delete from account_sessions where phone = ${data.phone}`.catch(() => undefined);
    await sql`delete from account_devices where phone = ${data.phone}`.catch(() => undefined);
    await sql`update signed_devices set revoked_at = ${Date.now()} where phone = ${data.phone}`.catch(() => undefined);
    await sql`delete from delete_codes where phone = ${data.phone}`.catch(() => undefined);
    await sql`
      insert into privacy_requests (phone, kind, note, created_at)
      values (${data.phone}, ${"delete"}, ${"حذف حساب من التطبيق"}, ${Date.now()})
    `.catch(() => undefined);
    deleteCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true as const };
  });
