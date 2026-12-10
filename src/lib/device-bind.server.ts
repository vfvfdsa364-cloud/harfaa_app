import { createHash, randomInt } from "node:crypto";
import { getRequestIP, setResponseStatus } from "@tanstack/react-start/server";
import { consumeRate, failureDelayMs, type RateBucket } from "@/lib/security";

const hits = new Map<string, RateBucket>();
const WINDOW_MS = 10 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;
const CODE_MS = 15 * 60 * 1000;

function hashValue(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function clientIp() {
  try {
    return getRequestIP({ xForwardedFor: true }) || "0";
  } catch {
    return "0";
  }
}

function cleanPhone(value: string) {
  const phone = value.replace(/\s/g, "");
  if (!/^07\d{9}$/.test(phone)) throw new Error("سجّل دخول الكابتن أولاً");
  return phone;
}

function cleanKey(value: string) {
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(value)) throw new Error("تعذر تثبيت هذا الجهاز.");
  return value;
}

async function db() {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await sql`
    create table if not exists device_links (
      id text primary key,
      phone text not null,
      key_hash text not null,
      status text not null,
      created_at bigint not null,
      decided_at bigint
    )
  `;
  await sql`
    create table if not exists device_link_log (
      id text primary key,
      phone text not null,
      key_hash text not null,
      action text not null,
      created_at bigint not null
    )
  `;
  await sql`
    create table if not exists device_link_codes (
      code_hash text primary key,
      expires_at bigint not null,
      used_at bigint
    )
  `;
  await sql`
    create table if not exists device_link_locks (
      phone text primary key,
      until_at bigint not null
    )
  `;
  await sql`
    create table if not exists account_devices (
      phone text primary key,
      key_hash text not null,
      bound_at bigint not null
    )
  `;
  return sql;
}

async function log(sql: Awaited<ReturnType<typeof db>>, phone: string, keyHash: string, action: string) {
  const now = Date.now();
  await sql`
    insert into device_link_log (id, phone, key_hash, action, created_at)
    values (${`${now}-${hashValue(phone + keyHash + action).slice(0, 12)}`}, ${phone}, ${keyHash}, ${action}, ${now})
  `;
}

async function locked(sql: Awaited<ReturnType<typeof db>>, phone: string) {
  const rows = await sql<{ until_at: number }>`select until_at from device_link_locks where phone = ${phone} limit 1`;
  return Boolean(rows[0] && Number(rows[0].until_at) > Date.now());
}

async function sealDevice(sql: Awaited<ReturnType<typeof db>>, phone: string, keyHash: string) {
  const now = Date.now();
  const id = `${now}-${keyHash.slice(0, 8)}`;
  await sql`
    insert into device_links (id, phone, key_hash, status, created_at, decided_at)
    values (${id}, ${phone}, ${keyHash}, ${"approved"}, ${now}, ${now})
  `;
  await sql`
    update device_links set status = ${"approved"}, decided_at = ${now}
    where phone = ${phone} and key_hash = ${keyHash} and status <> ${"approved"}
  `;
  await sql`
    insert into account_devices (phone, key_hash, bound_at)
    values (${phone}, ${keyHash}, ${now})
    on conflict (phone) do update set key_hash = ${keyHash}, bound_at = ${now}
  `;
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
  await log(sql, phone, keyHash, "form");
}

export async function deviceLinkState(phoneRaw: string, deviceKey: string) {
  const phone = cleanPhone(phoneRaw);
  const keyHash = hashValue(cleanKey(deviceKey));
  const sql = await db();
  try {
    const signed = await sql<{ revoked_at: number | null }>`
      select revoked_at from signed_devices where phone = ${phone} and key_hash = ${keyHash} limit 1
    `;
    if (signed[0] && !signed[0].revoked_at) return { state: "ok" as const };
  } catch {
    /* جدول الأجهزة يُنشأ مع التسجيل */
  }
  if (await locked(sql, phone)) return { state: "locked" as const };
  const rows = await sql<{ status: string }>`
    select status from device_links
    where phone = ${phone} and key_hash = ${keyHash}
    order by created_at desc
    limit 1
  `;
  const status = rows[0]?.status;
  if (status === "approved") return { state: "ok" as const };
  if (status === "pending") return { state: "pending" as const };
  return { state: "unbound" as const };
}

export async function requestDeviceLink(phoneRaw: string, deviceKey: string) {
  const phone = cleanPhone(phoneRaw);
  const key = cleanKey(deviceKey);
  const keyHash = hashValue(key);
  const sql = await db();
  if (await locked(sql, phone)) throw new Error("محاولات كثيرة. حاول لاحقاً.");
  const current = await deviceLinkState(phone, key);
  if (current.state === "ok") return current;
  const now = Date.now();
  const gate = consumeRate(hits, `bind:${phone}`, 5, WINDOW_MS, now);
  if (!gate.ok) {
    await sql`
      insert into device_link_locks (phone, until_at)
      values (${phone}, ${now + LOCK_MS})
      on conflict (phone) do update set until_at = ${now + LOCK_MS}
    `;
    throw new Error("محاولات كثيرة. حاول لاحقاً.");
  }
  const id = `${now}-${keyHash.slice(0, 8)}`;
  await sql`
    insert into device_links (id, phone, key_hash, status, created_at, decided_at)
    values (${id}, ${phone}, ${keyHash}, ${"pending"}, ${now}, ${null})
  `;
  await log(sql, phone, keyHash, "request");
  return { state: "pending" as const };
}

export async function assertDeviceApproved(phoneRaw: string, deviceKey: string) {
  const state = await deviceLinkState(phoneRaw, deviceKey);
  if (state.state === "locked") throw new Error("محاولات كثيرة. حاول لاحقاً.");
  if (state.state !== "ok") throw new Error("بانتظار موافقة الإدارة على ربط جهازك");
}

export async function listDeviceLinks() {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("devices");
  await db();
  const rows = await sql<{ id: string; phone: string; status: string; created_at: number }>`
    select id, phone, status, created_at
    from device_links
    where status = ${"pending"}
    order by created_at desc
    limit 40
  `;
  return rows.map((row) => ({ id: row.id, phone: row.phone, createdAt: Number(row.created_at) }));
}

export async function decideDeviceLink(id: string, approve: boolean) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("devices");
  await db();
  const rows = await sql<{ phone: string; key_hash: string; status: string }>`
    select phone, key_hash, status from device_links where id = ${id} limit 1
  `;
  const row = rows[0];
  if (!row || row.status !== "pending") throw new Error("الطلب غير موجود");
  const now = Date.now();
  const status = approve ? "approved" : "rejected";
  await sql`update device_links set status = ${status}, decided_at = ${now} where id = ${id}`;
  if (approve) {
    await sealDevice(sql, row.phone, row.key_hash);
  }
  await log(sql, row.phone, row.key_hash, status);
  return { ok: true as const };
}

export async function issueDeviceCode() {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("devices");
  await db();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const now = Date.now();
  await sql`
    insert into device_link_codes (code_hash, expires_at, used_at)
    values (${hashValue(code)}, ${now + CODE_MS}, ${null})
  `;
  return { code, expiresAt: now + CODE_MS };
}

export async function redeemDeviceCode(phoneRaw: string, deviceKey: string, codeRaw: string) {
  const phone = cleanPhone(phoneRaw);
  const key = cleanKey(deviceKey);
  const code = codeRaw.replace(/\s/g, "");
  if (!/^\d{6}$/.test(code)) throw new Error("الرمز غير صالح");
  const sql = await db();
  if (await locked(sql, phone)) throw new Error("محاولات كثيرة. حاول لاحقاً.");
  const now = Date.now();
  const ipGate = consumeRate(hits, `code-ip:${hashValue(clientIp())}`, 8, WINDOW_MS, now);
  if (!ipGate.ok) {
    setResponseStatus(429);
    throw new Error("محاولات كثيرة. حاول لاحقاً.");
  }
  const gate = consumeRate(hits, `code:${phone}`, 5, WINDOW_MS, now);
  if (!gate.ok) {
    await sql`
      insert into device_link_locks (phone, until_at)
      values (${phone}, ${now + LOCK_MS})
      on conflict (phone) do update set until_at = ${now + LOCK_MS}
    `;
    setResponseStatus(429);
    throw new Error("محاولات كثيرة. حاول لاحقاً.");
  }
  const codeHash = hashValue(code);
  const rows = await sql<{ expires_at: number; used_at: number | null }>`
    select expires_at, used_at from device_link_codes where code_hash = ${codeHash} limit 1
  `;
  const row = rows[0];
  if (!row || row.used_at || Number(row.expires_at) < now) {
    await new Promise((resolve) => setTimeout(resolve, failureDelayMs()));
    throw new Error("الرمز غير صالح أو انتهت مدته.");
  }
  const claimed = await sql<{ code_hash: string }>`
    update device_link_codes set used_at = ${now} where code_hash = ${codeHash} and used_at is null returning code_hash
  `;
  if (!claimed[0]) {
    await new Promise((resolve) => setTimeout(resolve, failureDelayMs()));
    throw new Error("الرمز غير صالح أو انتهت مدته.");
  }
  const keyHash = hashValue(key);
  await sealDevice(sql, phone, keyHash);
  await log(sql, phone, keyHash, "code");
  return { state: "ok" as const };
}
