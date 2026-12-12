import { createHash, randomInt } from "node:crypto";
import type { Sql } from "@/lib/db";
import { oncePerDb } from "@/lib/db-once";
import { toIraqiPhone } from "@/lib/phone";
import { maskNationalId, validateIraqiNationalId } from "@/lib/captain-identity";

export type HarfaaMemberRole = "captain" | "customer";

const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const CODE_LENGTH = 6;
const schemaReady = new WeakMap<object, Promise<void>>();

export function generateCandidateHarfaaCode(role: HarfaaMemberRole): string {
  const prefix = role === "captain" ? "HRF-K-" : "HRF-U-";
  let body = "";
  for (let i = 0; i < CODE_LENGTH; i += 1) {
    body += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)];
  }
  return `${prefix}${body}`;
}

export async function ensureHarfaaCodeSchema(sql: Sql): Promise<void> {
  await oncePerDb(schemaReady, sql, async () => {
    await sql`
      create table if not exists harfaa_member_codes (
        phone text not null,
        role text not null,
        code text not null unique,
        created_at bigint not null,
        primary key (phone, role)
      )
    `;
    await sql`create index if not exists harfaa_member_codes_code_idx on harfaa_member_codes (code)`;
    await sql`create index if not exists harfaa_member_codes_role_created_idx on harfaa_member_codes (role, created_at desc)`;
  });
}

export async function ensureMemberHarfaaCodeServer(
  sql: Sql,
  phoneRaw: string,
  role: HarfaaMemberRole,
  nowMs = Date.now(),
): Promise<string> {
  const phone = toIraqiPhone(phoneRaw);
  if (!phone) throw new Error("رقم الهاتف غير صالح.");
  const cleanRole: HarfaaMemberRole = role === "captain" ? "captain" : "customer";

  await ensureHarfaaCodeSchema(sql);

  const existing = await sql<{ code: string }>`
    select code from harfaa_member_codes
    where phone = ${phone} and role = ${cleanRole}
    limit 1
  `;
  if (existing[0]?.code) return existing[0].code;

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = generateCandidateHarfaaCode(cleanRole);
    try {
      const inserted = await sql<{ code: string }>`
        insert into harfaa_member_codes (phone, role, code, created_at)
        values (${phone}, ${cleanRole}, ${candidate}, ${nowMs})
        on conflict (phone, role) do nothing
        returning code
      `;
      if (inserted[0]?.code) return inserted[0].code;
      const raced = await sql<{ code: string }>`
        select code from harfaa_member_codes
        where phone = ${phone} and role = ${cleanRole}
        limit 1
      `;
      if (raced[0]?.code) return raced[0].code;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (/unique|duplicate|23505/i.test(msg)) {
        const current = await sql<{ code: string }>`
          select code from harfaa_member_codes
          where phone = ${phone} and role = ${cleanRole}
          limit 1
        `.catch(() => []);
        if (current[0]?.code) return current[0].code;
        continue;
      }
      throw error;
    }
  }

  throw new Error("تعذر توليد رمز التعريف حالياً.");
}

export async function backfillMissingHarfaaCodesServer(
  sql: Sql,
  nowMs = Date.now(),
): Promise<void> {
  await ensureHarfaaCodeSchema(sql);

  const missingMembers = await sql<{ phone: string; role: string; created_at: number }>`
    select m.phone, m.role, m.created_at
    from members m
    left join harfaa_member_codes c
      on c.phone = m.phone and c.role = m.role
    where m.trashed_at is null
      and m.role in ('captain', 'customer')
      and c.code is null
    limit 500
  `.catch(() => []);

  for (const row of missingMembers) {
    const role: HarfaaMemberRole = row.role === "captain" ? "captain" : "customer";
    await ensureMemberHarfaaCodeServer(
      sql,
      row.phone,
      role,
      Number(row.created_at) > 0 ? Number(row.created_at) : nowMs,
    ).catch(() => undefined);
  }

  const missingDesks = await sql<{ phone: string; purpose: string; created_at: number }>`
    select d.phone, d.purpose, d.created_at
    from desk_codes d
    left join harfaa_member_codes c
      on c.phone = d.phone and c.role = d.purpose
    where d.purpose in ('captain', 'customer')
      and coalesce(d.rejected_at, 0) <= 0
      and c.code is null
    limit 500
  `.catch(() => []);

  for (const row of missingDesks) {
    const role: HarfaaMemberRole = row.purpose === "captain" ? "captain" : "customer";
    await ensureMemberHarfaaCodeServer(
      sql,
      row.phone,
      role,
      Number(row.created_at) > 0 ? Number(row.created_at) : nowMs,
    ).catch(() => undefined);
  }
}

export async function getHarfaaCodesMapServer(sql: Sql): Promise<Map<string, string>> {
  await ensureHarfaaCodeSchema(sql);
  const rows = await sql<{ phone: string; role: string; code: string }>`
    select phone, role, code
    from harfaa_member_codes
    order by created_at desc
    limit 3000
  `.catch(() => []);
  const map = new Map<string, string>();
  for (const row of rows) {
    const cleanPhone = toIraqiPhone(row.phone) || String(row.phone ?? "").replace(/\s/g, "");
    const cleanRole: HarfaaMemberRole = row.role === "captain" ? "captain" : "customer";
    if (cleanPhone && row.code) {
      map.set(`${cleanPhone}:${cleanRole}`, row.code);
    }
  }
  return map;
}

export async function readMyHarfaaCodeServer(input: {
  phone: string;
  role: HarfaaMemberRole;
  deviceKey: string;
}): Promise<{
  phone: string;
  role: HarfaaMemberRole;
  code: string;
  maskedNationalId: string;
}> {
  const cleanPhone = toIraqiPhone(input.phone);
  const cleanRole: HarfaaMemberRole = input.role === "captain" ? "captain" : "customer";
  const deviceKey = String(input.deviceKey ?? "").trim();
  const deviceHash = deviceKey ? createHash("sha256").update(deviceKey).digest("hex") : "";

  const { readActor, openCaptain, openCustomer, requireActor, deskReady } = await import(
    "@/lib/access.server"
  );
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();

  let verifiedPhone = "";
  const session = await readActor().catch(() => null);
  if (session?.phone && (!cleanPhone || session.phone === cleanPhone)) {
    verifiedPhone = session.phone;
  } else if (cleanPhone && deviceKey) {
    try {
      const act =
        cleanRole === "captain"
          ? await openCaptain(cleanPhone, deviceKey)
          : await openCustomer(cleanPhone, deviceKey);
      verifiedPhone = act.phone;
    } catch {
      try {
        const act = await requireActor(deviceKey, cleanPhone);
        verifiedPhone = act.phone;
      } catch {
        // Also allow pending registration on the same bound device to read its own code
        await deskReady(sql);
        const deskRows = await sql<{ phone: string }>`
          select phone from desk_codes
          where phone = ${cleanPhone}
            and purpose = ${cleanRole}
            and device_hash = ${deviceHash}
            and coalesce(rejected_at, 0) <= 0
          limit 1
        `.catch(() => []);
        if (deskRows[0]?.phone) {
          verifiedPhone = deskRows[0].phone;
        }
      }
    }
  }

  if (!verifiedPhone) {
    throw new Error("يرجى تسجيل الدخول بحسابك أولاً.");
  }

  const code = await ensureMemberHarfaaCodeServer(sql, verifiedPhone, cleanRole);

  let maskedNationalId = "";
  if (cleanRole === "captain") {
    const nidRows = await sql<{ national_id_masked: string }>`
      select national_id_masked
      from user_national_id_records
      where phone = ${verifiedPhone}
      limit 1
    `.catch(() => []);
    maskedNationalId = String(nidRows[0]?.national_id_masked ?? "").trim();
    if (!maskedNationalId) {
      const formRows = await sql<{ national_id: string }>`
        select national_id
        from captain_identity_forms
        where phone = ${verifiedPhone}
        limit 1
      `.catch(() => []);
      if (formRows[0]?.national_id && validateIraqiNationalId(formRows[0].national_id).ok) {
        maskedNationalId = maskNationalId(formRows[0].national_id);
      }
    }
  }

  return {
    phone: verifiedPhone,
    role: cleanRole,
    code,
    maskedNationalId,
  };
}
