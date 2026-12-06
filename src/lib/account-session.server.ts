import { createHash } from "node:crypto";
import { getCookie } from "@tanstack/react-start/server";

const SESSION_COOKIE = "harfaa-account";

function hashValue(value: string) {
  return createHash("sha256").update(value).digest("hex");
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
  return sql;
}

export async function accountPhone() {
  const { readActor } = await import("@/lib/access.server");
  const actor = await readActor();
  if (actor?.phone) return actor.phone;
  const token = getCookie(SESSION_COOKIE) ?? "";
  if (token.length < 32 || token.includes(".")) return "";
  const sql = await db();
  await sql`alter table account_sessions add column if not exists device_hash text`.catch(() => undefined);
  await sql`alter table account_sessions add column if not exists revoked_at bigint`.catch(() => undefined);
  const rows = await sql<{ phone: string; expires_at: number; device_hash: string | null; revoked_at: number | null }>`
    select phone, expires_at, device_hash, revoked_at from account_sessions where token_hash = ${hashValue(token)} limit 1
  `;
  const row = rows[0];
  if (!row || row.revoked_at || !row.device_hash || Number(row.expires_at) < Date.now()) return "";
  return row.phone;
}
