import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { Sql } from "@/lib/db";
import { maskIp } from "@/lib/security";
import { appendShieldAuditLog, recordShieldIncident } from "@/lib/security-rate.server";

export type ShieldSecretKind = "master_code" | "special_code" | "recovery_key" | "totp_secret";

const ARGON2_M = 8192;
const ARGON2_T = 3;
const ARGON2_P = 1;
const ARGON2_DKLEN = 32;

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function timingSafeSame(left: string, right: string): boolean {
  const a = Buffer.from(sha256Hex(left));
  const b = Buffer.from(sha256Hex(right));
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Argon2id hashing (RFC 9106) via @noble/hashes with automatic scrypt fallback
 * for runtimes where dynamic module loading is restricted.
 */
export async function hashSecretArgon2(secret: string): Promise<string> {
  const normalized = secret.trim();
  if (normalized.length < 6) {
    throw new Error("الرمز يجب أن لا يقل عن 6 أحرف أو أرقام.");
  }
  const salt = randomBytes(16);
  try {
    const mod = await import("@noble/hashes/argon2.js");
    const derived = await mod.argon2idAsync(Buffer.from(normalized, "utf8"), salt, {
      t: ARGON2_T,
      m: ARGON2_M,
      p: ARGON2_P,
      dkLen: ARGON2_DKLEN,
      asyncTick: 8,
    });
    return `argon2id$v=19$m=${ARGON2_M},t=${ARGON2_T},p=${ARGON2_P}$${salt.toString("base64url")}$${Buffer.from(derived).toString("base64url")}`;
  } catch {
    const key = scryptSync(normalized, salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    return `scrypt$${salt.toString("base64url")}$${key.toString("base64url")}`;
  }
}

export async function verifySecretHash(secret: string, stored: string): Promise<boolean> {
  const normalized = secret.trim();
  if (!normalized || !stored) return false;

  if (stored.startsWith("argon2id$")) {
    const parts = stored.split("$");
    // Format: argon2id$v=19$m=8192,t=3,p=1$<salt>$<hash>
    if (parts.length !== 5) return false;
    const paramStr = parts[2] ?? "";
    const params: Record<string, number> = {};
    for (const pair of paramStr.split(",")) {
      const [k, v] = pair.split("=");
      if (k && v) params[k] = Number(v);
    }
    const m = Number.isFinite(params.m) && params.m >= 1024 && params.m <= 65536 ? params.m : ARGON2_M;
    const t = Number.isFinite(params.t) && params.t >= 1 && params.t <= 10 ? params.t : ARGON2_T;
    const p = Number.isFinite(params.p) && params.p >= 1 && params.p <= 4 ? params.p : ARGON2_P;
    const salt = Buffer.from(parts[3] ?? "", "base64url");
    const expected = Buffer.from(parts[4] ?? "", "base64url");
    if (salt.length < 8 || expected.length < 16) return false;
    const mod = await import("@noble/hashes/argon2.js");
    const derived = await mod.argon2idAsync(Buffer.from(normalized, "utf8"), salt, {
      t,
      m,
      p,
      dkLen: expected.length,
      asyncTick: 8,
    });
    const given = Buffer.from(derived);
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  if (stored.startsWith("scrypt$")) {
    const parts = stored.split("$");
    const salt = Buffer.from(parts[1] ?? "", "base64url");
    const expected = Buffer.from(parts[2] ?? "", "base64url");
    if (salt.length < 8 || expected.length < 16) return false;
    const given = scryptSync(normalized, salt, expected.length, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  return false;
}

function resolveBackupKeyBytes(explicitKey?: string): Buffer {
  const source =
    explicitKey?.trim() ||
    process.env.SHIELD_BACKUP_KEY?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    process.env.OWNER_INITIAL_PIN?.trim() ||
    "harfaa-ephemeral-local-dev-key";
  return createHash("sha256").update(`harfaa-shield-aes256gcm:${source}`).digest();
}

export function encryptShieldPayload(plaintext: string, explicitKey?: string): string {
  const key = resolveBackupKeyBytes(explicitKey);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc$aes256gcm$v1$${iv.toString("base64url")}$${tag.toString("base64url")}$${enc.toString("base64url")}`;
}

export function decryptShieldPayload(packed: string, explicitKey?: string): string {
  const parts = packed.split("$");
  if (parts.length !== 6 || parts[0] !== "enc" || parts[1] !== "aes256gcm" || parts[2] !== "v1") {
    throw new Error("صيغة اللقطة المشفّرة غير صالحة.");
  }
  const iv = Buffer.from(parts[3] ?? "", "base64url");
  const tag = Buffer.from(parts[4] ?? "", "base64url");
  const ct = Buffer.from(parts[5] ?? "", "base64url");
  const key = resolveBackupKeyBytes(explicitKey);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const out = Buffer.concat([decipher.update(ct), decipher.final()]);
  return out.toString("utf8");
}

export function decodeBase32(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(): string {
  const bytes = randomBytes(20);
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

export function computeTotpToken(secretBase32: string, timestampMs = Date.now(), stepSec = 30): string {
  const key = decodeBase32(secretBase32);
  if (key.length < 10) throw new Error("مفتاح المصادقة الثنائية (2FA) غير صالح.");
  const counter = Math.floor(timestampMs / 1000 / stepSec);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter), 0);
  const hmac = createHmac("sha1", key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, "0");
}

export function verifyTotpCode(secretBase32: string, code: string, timestampMs = Date.now()): boolean {
  const cleanCode = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(cleanCode)) return false;
  for (const offsetSteps of [-1, 0, 1]) {
    const candidate = computeTotpToken(secretBase32, timestampMs + offsetSteps * 30_000);
    if (timingSafeSame(candidate, cleanCode)) return true;
  }
  return false;
}

export async function ensureShieldSecretsTable(sql: Sql) {
  await sql`
    create table if not exists shield_secrets (
      kind text primary key,
      hash_value text not null,
      fail_count integer not null default 0,
      locked_until bigint not null default 0,
      rotated_at bigint not null,
      updated_at bigint not null
    )
  `;
}

function envSecretFor(kind: ShieldSecretKind): string {
  switch (kind) {
    case "master_code":
      return (process.env.SHIELD_MASTER_CODE ?? "").trim();
    case "special_code":
      return (process.env.SHIELD_SPECIAL_CODE ?? "").trim();
    case "recovery_key":
      return (process.env.SHIELD_RECOVERY_KEY ?? "").trim();
    case "totp_secret":
      return (process.env.SHIELD_2FA_SECRET ?? "").trim();
  }
}

function lockDurationMs(fails: number): number {
  if (fails < 5) return 0;
  if (fails === 5) return 60_000;
  if (fails === 6) return 5 * 60_000;
  if (fails === 7) return 15 * 60_000;
  return 60 * 60_000;
}

export async function getShieldSecretsReadiness(sql: Sql): Promise<{
  masterConfigured: boolean;
  specialConfigured: boolean;
  recoveryConfigured: boolean;
  totpConfigured: boolean;
  masterLockedUntil: number;
  specialLockedUntil: number;
}> {
  await ensureShieldSecretsTable(sql);
  const rows = await sql<{ kind: string; locked_until: number }>`
    select kind, locked_until from shield_secrets
  `.catch(() => []);
  const map = new Map(rows.map((r) => [r.kind, Number(r.locked_until ?? 0)]));
  return {
    masterConfigured: map.has("master_code") || Boolean(envSecretFor("master_code")),
    specialConfigured: map.has("special_code") || Boolean(envSecretFor("special_code")),
    recoveryConfigured: map.has("recovery_key") || Boolean(envSecretFor("recovery_key")),
    totpConfigured: map.has("totp_secret") || Boolean(envSecretFor("totp_secret")),
    masterLockedUntil: map.get("master_code") ?? 0,
    specialLockedUntil: map.get("special_code") ?? 0,
  };
}

export async function initializeShieldSecretImpl(
  sql: Sql,
  kind: Exclude<ShieldSecretKind, "totp_secret">,
  newSecret: string,
  ipMask = "owner",
): Promise<{ ok: true }> {
  await ensureShieldSecretsTable(sql);
  const clean = newSecret.trim();
  if (clean.length < 8) {
    throw new Error("يجب أن لا يقل الرمز الأمني عن 8 أحرف أو أرقام.");
  }
  const existing = await sql<{ kind: string }>`
    select kind from shield_secrets where kind = ${kind} limit 1
  `;
  if (existing[0] || envSecretFor(kind)) {
    throw new Error("هذا الرمز مهيأ مسبقاً. استخدم مسار التغيير أو الاسترجاع مع 2FA.");
  }
  const hash = await hashSecretArgon2(clean);
  const now = Date.now();
  await sql`
    insert into shield_secrets (kind, hash_value, fail_count, locked_until, rotated_at, updated_at)
    values (${kind}, ${hash}, 0, 0, ${now}, ${now})
  `;
  await appendShieldAuditLog(sql, {
    actor: "owner",
    category: "shield-secrets",
    action: `initialize:${kind}`,
    target: kind,
    ok: true,
    detail: "تهيئة أولى بتجزئة Argon2id دون حفظ النص الأصلي.",
    ipMask,
  });
  return { ok: true };
}

export async function setupShieldTotpImpl(
  sql: Sql,
  ipMask = "owner",
): Promise<{ secret: string; otpauthUri: string }> {
  await ensureShieldSecretsTable(sql);
  const existing = await sql<{ kind: string }>`
    select kind from shield_secrets where kind = 'totp_secret' limit 1
  `;
  if (existing[0] || envSecretFor("totp_secret")) {
    throw new Error("المصادقة الثنائية (2FA) مفعّلة مسبقاً. لا يُعاد عرض المفتاح بعد التفعيل.");
  }
  const secret = generateTotpSecret();
  const encrypted = encryptShieldPayload(secret);
  const now = Date.now();
  await sql`
    insert into shield_secrets (kind, hash_value, fail_count, locked_until, rotated_at, updated_at)
    values ('totp_secret', ${encrypted}, 0, 0, ${now}, ${now})
  `;
  await appendShieldAuditLog(sql, {
    actor: "owner",
    category: "shield-secrets",
    action: "initialize:totp_secret",
    target: "totp_secret",
    ok: true,
    detail: "تفعيل المصادقة الثنائية 2FA لدرع حرفة.",
    ipMask,
  });
  const otpauthUri = `otpauth://totp/HarfaaShield:SafaaOwner?secret=${secret}&issuer=HarfaaShield&digits=6&period=30`;
  return { secret, otpauthUri };
}

export async function assertShieldTotp(sql: Sql, totpCode: string, ipMask = "owner"): Promise<void> {
  await ensureShieldSecretsTable(sql);
  const rows = await sql<{ hash_value: string; fail_count: number; locked_until: number }>`
    select hash_value, fail_count, locked_until from shield_secrets where kind = 'totp_secret' limit 1
  `;
  const now = Date.now();
  const row = rows[0];
  if (row && Number(row.locked_until) > now) {
    throw new Error("محاولات التحقق الثنائي مقفلة مؤقتاً بسبب التكرار الخاطئ.");
  }

  let secretBase32 = "";
  if (row?.hash_value) {
    secretBase32 = decryptShieldPayload(row.hash_value);
  } else {
    secretBase32 = envSecretFor("totp_secret");
  }

  if (!secretBase32) {
    throw new Error("المصادقة الثنائية (2FA) غير مهيأة. فعّل SHIELD_2FA_SECRET أو هيّئ 2FA من تبويب الدرع.");
  }

  if (!verifyTotpCode(secretBase32, totpCode, now)) {
    const nextFails = (row?.fail_count ?? 0) + 1;
    const lockedUntil = now + lockDurationMs(nextFails);
    if (row) {
      await sql`
        update shield_secrets set fail_count = ${nextFails}, locked_until = ${lockedUntil}, updated_at = ${now}
        where kind = 'totp_secret'
      `;
    }
    await appendShieldAuditLog(sql, {
      actor: "owner",
      category: "shield-secrets",
      action: "verify_totp_failed",
      target: "totp_secret",
      ok: false,
      detail: `فشل رمز التحقق الثنائي 2FA (محاولة ${nextFails})`,
      ipMask,
    });
    if (nextFails >= 3) {
      await recordShieldIncident(sql, {
        kind: "shield_2fa_bruteforce",
        severity: "حرجة",
        source: "shield-crypto",
        path: "/owner",
        message: "تكرار إدخال رمز 2FA خاطئ في درع حرفة",
        alsoAlert: true,
      });
    }
    throw new Error("رمز التحقق الثنائي (2FA) غير صحيح.");
  }

  if (row) {
    await sql`update shield_secrets set fail_count = 0, locked_until = 0, updated_at = ${now} where kind = 'totp_secret'`;
  }
}

export async function assertShieldSecret(
  sql: Sql,
  kind: Exclude<ShieldSecretKind, "totp_secret">,
  candidate: string,
  ipMask = "owner",
): Promise<void> {
  await ensureShieldSecretsTable(sql);
  const now = Date.now();
  const rows = await sql<{ hash_value: string; fail_count: number; locked_until: number }>`
    select hash_value, fail_count, locked_until from shield_secrets where kind = ${kind} limit 1
  `;
  const row = rows[0];
  if (row && Number(row.locked_until) > now) {
    await appendShieldAuditLog(sql, {
      actor: "owner",
      category: "shield-secrets",
      action: `locked:${kind}`,
      target: kind,
      ok: false,
      detail: "محاولة استخدام رمز مقفل مؤقتاً.",
      ipMask,
    });
    throw new Error("هذا الرمز مقفل مؤقتاً بسبب محاولات خاطئة متكررة.");
  }

  let matched = false;
  const clean = candidate.trim();
  if (row?.hash_value) {
    matched = await verifySecretHash(clean, row.hash_value);
  } else {
    const envVal = envSecretFor(kind);
    if (!envVal) {
      throw new Error(`الرمز (${kind}) غير مهيأ بعد. قم بتهيئته من إعدادات البيئة أو لوحة الدرع.`);
    }
    matched = timingSafeSame(clean, envVal);
    if (matched) {
      // Automatically migrate plaintext env bootstrap to Argon2id hash in DB
      const argonHash = await hashSecretArgon2(clean);
      await sql`
        insert into shield_secrets (kind, hash_value, fail_count, locked_until, rotated_at, updated_at)
        values (${kind}, ${argonHash}, 0, 0, ${now}, ${now})
        on conflict (kind) do nothing
      `;
    }
  }

  if (!matched) {
    const nextFails = (row?.fail_count ?? 0) + 1;
    const lockedUntil = now + lockDurationMs(nextFails);
    const placeholderHash = row?.hash_value || (await hashSecretArgon2(`unclaimed-${randomBytes(12).toString("hex")}`));
    await sql`
      insert into shield_secrets (kind, hash_value, fail_count, locked_until, rotated_at, updated_at)
      values (${kind}, ${placeholderHash}, ${nextFails}, ${lockedUntil}, 0, ${now})
      on conflict (kind) do update set
        fail_count = ${nextFails},
        locked_until = ${lockedUntil},
        updated_at = ${now}
    `.catch(() => undefined);

    await appendShieldAuditLog(sql, {
      actor: "owner",
      category: "shield-secrets",
      action: `verify_failed:${kind}`,
      target: kind,
      ok: false,
      detail: `إدخال رمز غير صحيح (${nextFails} محاولات)`,
      ipMask: maskIp(ipMask),
    });

    if (nextFails >= 3) {
      await recordShieldIncident(sql, {
        kind: `shield_${kind}_bruteforce`,
        severity: "حرجة",
        source: "shield-crypto",
        path: "/owner",
        message: `تحذير أمني: تكرار إدخال رمز خاطئ (${kind}) عدد ${nextFails} مرات`,
        alsoAlert: true,
      });
    }
    throw new Error("الرمز الأمني غير صحيح.");
  }

  if (row) {
    await sql`update shield_secrets set fail_count = 0, locked_until = 0, updated_at = ${now} where kind = ${kind}`;
  }
}

export async function rotateShieldSecretWith2FA(
  sql: Sql,
  input: {
    kind: "master_code" | "special_code";
    currentOrRecoverySecret: string;
    viaRecovery?: boolean;
    totpCode: string;
    nextSecret: string;
    ipMask?: string;
  },
): Promise<{ ok: true; rotatedAt: number }> {
  const ip = input.ipMask ?? "owner";
  const nextClean = input.nextSecret.trim();
  if (nextClean.length < 8) {
    throw new Error("الرمز الجديد يجب أن يكون 8 أحرف/أرقام على الأقل.");
  }
  if (input.viaRecovery) {
    if (input.kind !== "master_code") {
      throw new Error("الاسترجاع متاح لرمز الدرع الرئيسي فقط.");
    }
    await assertShieldSecret(sql, "recovery_key", input.currentOrRecoverySecret, ip);
  } else {
    await assertShieldSecret(sql, input.kind, input.currentOrRecoverySecret, ip);
  }
  await assertShieldTotp(sql, input.totpCode, ip);

  if (timingSafeSame(nextClean, input.currentOrRecoverySecret.trim())) {
    throw new Error("اختر رمزاً جديداً مختلفاً عن الرمز السابق.");
  }

  const nextHash = await hashSecretArgon2(nextClean);
  const now = Date.now();
  await sql`
    insert into shield_secrets (kind, hash_value, fail_count, locked_until, rotated_at, updated_at)
    values (${input.kind}, ${nextHash}, 0, 0, ${now}, ${now})
    on conflict (kind) do update set
      hash_value = ${nextHash},
      fail_count = 0,
      locked_until = 0,
      rotated_at = ${now},
      updated_at = ${now}
  `;

  await appendShieldAuditLog(sql, {
    actor: "owner",
    category: "shield-secrets",
    action: input.viaRecovery ? `recover:${input.kind}` : `rotate:${input.kind}`,
    target: input.kind,
    ok: true,
    detail: "تم تدوير الرمز بتجزئة Argon2id وتعطيل الرمز السابق فوراً.",
    ipMask: ip,
  });

  return { ok: true, rotatedAt: now };
}
