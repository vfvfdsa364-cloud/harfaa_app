import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Sql } from "@/lib/db";

export const MAX_VERIFICATION_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB
export const SIGNED_URL_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const FOREIGN_IMAGE_PRUNE_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export type VerificationSlot = "passport" | "residency" | "selfie" | "national_id";
export type NationalityType = "iraqi" | "foreign";
export type VerificationStatus = "pending" | "approved" | "rejected";
export type AllowedImageMime = "image/jpeg" | "image/png" | "image/webp";

const VAULT_PATH_RE = /^vault:\/\/resident\/[a-f0-9]{16,32}\/(passport|residency|selfie|national_id)\.(jpg|png|webp)$/;

let cachedDbSecret = "";

export function isSafeVaultPath(value: string): boolean {
  return VAULT_PATH_RE.test(value) && !value.includes("..") && !value.includes("\\");
}

export function normalizePassportNumber(raw: string): string {
  const cleaned = String(raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "");
  if (!/^[A-Z0-9]{5,20}$/.test(cleaned)) {
    throw new Error("رقم الجواز غير صالح (أدخل 5 إلى 20 حرفاً أو رقماً بالإنجليزية).");
  }
  return cleaned;
}

export function baghdadTodayIso(nowMs = Date.now()): string {
  // Iraq Standard Time is UTC+3 year-round (no DST)
  const baghdad = new Date(nowMs + 3 * 60 * 60 * 1000);
  return baghdad.toISOString().slice(0, 10);
}

export function validateResidencyExpiryDate(raw: string, nowMs = Date.now()): string {
  const value = String(raw ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error("أدخل تاريخ انتهاء الإقامة أو الفيزا بصيغة صحيحة.");
  }
  const [y, m, d] = value.split("-").map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    throw new Error("تاريخ انتهاء الإقامة غير صالح.");
  }
  const today = baghdadTodayIso(nowMs);
  if (value <= today) {
    throw new Error("تاريخ انتهاء الإقامة أو الفيزا منتهٍ. يجب أن تكون الإقامة نافذة.");
  }
  return value;
}

export function inspectImageUpload(
  bytes: Uint8Array,
  declaredMime = "",
): { mimeType: AllowedImageMime; ext: "jpg" | "png" | "webp" } {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
    throw new Error("الملف المرفوع فارغ.");
  }
  if (bytes.byteLength > MAX_VERIFICATION_IMAGE_BYTES) {
    throw new Error("حجم الصورة يتجاوز الحد المسموح (5MB كحد أقصى).");
  }
  const normalizedDeclared = String(declaredMime ?? "")
    .trim()
    .toLowerCase()
    .replace("image/jpg", "image/jpeg");

  // Magic-byte inspection: never trust file extensions or Content-Type headers alone
  let detected: { mimeType: AllowedImageMime; ext: "jpg" | "png" | "webp" } | null = null;
  if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    detected = { mimeType: "image/jpeg", ext: "jpg" };
  } else if (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    detected = { mimeType: "image/png", ext: "png" };
  } else if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  ) {
    detected = { mimeType: "image/webp", ext: "webp" };
  }

  if (!detected) {
    throw new Error("يُسمح برفع صور حقيقية فقط بصيغة JPG أو PNG أو WEBP.");
  }
  if (normalizedDeclared && normalizedDeclared !== detected.mimeType) {
    throw new Error("نوع الملف لا يطابق محتوى الصورة الحقيقي.");
  }
  return detected;
}

const schemaReady = new WeakMap<object, Promise<void>>();

export function ensureResidentVerificationSchema(sql: Sql): Promise<void> {
  let pending = schemaReady.get(sql);
  if (!pending) {
    pending = (async () => {
      await sql`
        create table if not exists user_verifications (
          id text primary key,
          phone text not null unique,
          purpose text not null default 'customer',
          nationality_type text not null default 'iraqi',
          passport_number text not null default '',
          passport_number_hash text unique,
          residency_expiry_date text not null default '',
          passport_image_path text not null default '',
          residency_image_path text not null default '',
          selfie_with_passport_path text not null default '',
          verification_status text not null default 'pending',
          rejection_reason text not null default '',
          device_hash text not null default '',
          approved_at bigint,
          rejected_at bigint,
          images_pruned_at bigint,
          created_at bigint not null,
          updated_at bigint not null
        )
      `;
      await sql`
        create table if not exists private_verification_files (
          storage_path text primary key,
          phone text not null,
          slot text not null,
          device_hash text not null default '',
          mime_type text not null,
          byte_size integer not null,
          cipher_payload text not null,
          created_at bigint not null
        )
      `;
      await sql`alter table app_control add column if not exists auto_prune_foreign_passport_images boolean not null default false`.catch(() => undefined);
    })().catch((err) => {
      if (schemaReady.get(sql) === pending) schemaReady.delete(sql);
      throw err;
    });
    schemaReady.set(sql, pending);
  }
  return pending;
}

async function resolveMasterSecret(sql: Sql): Promise<string> {
  const dedicated = (process.env.PASSPORT_ENCRYPTION_KEY ?? "").trim();
  if (dedicated.length >= 16) return dedicated;
  const sessionEnv = (process.env.SESSION_SECRET ?? "").trim();
  if (sessionEnv.length >= 16) return sessionEnv;
  if (cachedDbSecret.length >= 16) return cachedDbSecret;

  await sql`
    create table if not exists app_secret (
      id text primary key,
      value text not null
    )
  `;
  const rows = await sql<{ value: string }>`select value from app_secret where id = ${"session"} limit 1`;
  const found = String(rows[0]?.value ?? "");
  if (found.length >= 16) {
    cachedDbSecret = found;
    return found;
  }
  const generated = randomBytes(32).toString("base64url");
  await sql`
    insert into app_secret (id, value) values (${"session"}, ${generated})
    on conflict (id) do nothing
  `;
  const reread = await sql<{ value: string }>`select value from app_secret where id = ${"session"} limit 1`;
  cachedDbSecret = String(reread[0]?.value ?? generated);
  return cachedDbSecret;
}

async function deriveKeys(sql: Sql) {
  const master = await resolveMasterSecret(sql);
  return {
    encKey: createHmac("sha256", master).update("harfaa:resident:aes256gcm:v1").digest(),
    hashKey: createHmac("sha256", master).update("harfaa:resident:passport-index:v1").digest(),
    urlSignKey: createHmac("sha256", master).update("harfaa:resident:signed-url:v1").digest(),
  };
}

export async function encryptPassportNumber(sql: Sql, normalizedPassport: string): Promise<string> {
  const { encKey } = await deriveKeys(sql);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encKey, iv);
  const ct = Buffer.concat([cipher.update(normalizedPassport, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc$v1$${iv.toString("base64url")}$${tag.toString("base64url")}$${ct.toString("base64url")}`;
}

export async function decryptPassportNumber(sql: Sql, payload: string): Promise<string> {
  if (!payload || !payload.startsWith("enc$v1$")) return "";
  const parts = payload.split("$");
  if (parts.length !== 5) return "";
  const iv = Buffer.from(parts[2] ?? "", "base64url");
  const tag = Buffer.from(parts[3] ?? "", "base64url");
  const ct = Buffer.from(parts[4] ?? "", "base64url");
  if (iv.length !== 12 || tag.length !== 16 || ct.length === 0) return "";
  const { encKey } = await deriveKeys(sql);
  const decipher = createDecipheriv("aes-256-gcm", encKey, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
}

export async function passportBlindHash(sql: Sql, normalizedPassport: string): Promise<string> {
  const { hashKey } = await deriveKeys(sql);
  return createHmac("sha256", hashKey).update(normalizedPassport).digest("hex");
}

export async function encryptBinaryPayload(sql: Sql, bytes: Uint8Array): Promise<string> {
  const { encKey } = await deriveKeys(sql);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encKey, iv);
  const ct = Buffer.concat([cipher.update(bytes), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `bin$v1$${iv.toString("base64")}$${tag.toString("base64")}$${ct.toString("base64")}`;
}

export async function decryptBinaryPayload(sql: Sql, payload: string): Promise<Buffer> {
  if (!payload || !payload.startsWith("bin$v1$")) {
    throw new Error("ملف مشفّر غير صالح.");
  }
  const parts = payload.split("$");
  if (parts.length !== 5) throw new Error("تنسيق الملف التالف.");
  const iv = Buffer.from(parts[2] ?? "", "base64");
  const tag = Buffer.from(parts[3] ?? "", "base64");
  const ct = Buffer.from(parts[4] ?? "", "base64");
  const { encKey } = await deriveKeys(sql);
  const decipher = createDecipheriv("aes-256-gcm", encKey, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]);
}

export async function createSignedVerificationFileUrl(
  sql: Sql,
  storagePath: string,
  nowMs = Date.now(),
): Promise<{ url: string; expiresAt: number }> {
  if (!isSafeVaultPath(storagePath)) {
    throw new Error("مسار الوثيقة غير صالح.");
  }
  const { urlSignKey } = await deriveKeys(sql);
  const expiresAt = nowMs + SIGNED_URL_TTL_MS;
  const payload = Buffer.from(
    JSON.stringify({ p: storagePath, e: expiresAt, n: randomBytes(8).toString("hex") }),
    "utf8",
  ).toString("base64url");
  const sig = createHmac("sha256", urlSignKey).update(payload).digest("base64url");
  const token = `${payload}.${sig}`;
  return {
    url: `/api/owner/verification-file?token=${encodeURIComponent(token)}`,
    expiresAt,
  };
}

export async function verifySignedVerificationToken(
  sql: Sql,
  token: string,
  nowMs = Date.now(),
): Promise<string> {
  const dot = token.lastIndexOf(".");
  if (dot < 12) throw new Error("رابط العرض غير صالح.");
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!payload || !sig || sig.length > 128) throw new Error("رابط العرض غير صالح.");

  const { urlSignKey } = await deriveKeys(sql);
  const expected = createHmac("sha256", urlSignKey).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error("توقيع الرابط المؤقت غير صالح.");
  }

  let parsed: { p?: unknown; e?: unknown };
  try {
    parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { p?: unknown; e?: unknown };
  } catch {
    throw new Error("تعذر قراءة الرابط المؤقت.");
  }
  const storagePath = String(parsed.p ?? "");
  const exp = Number(parsed.e ?? 0);
  if (!isSafeVaultPath(storagePath)) throw new Error("مسار الملف مرفوض.");
  if (!Number.isFinite(exp) || exp <= nowMs || exp > nowMs + SIGNED_URL_TTL_MS + 15_000) {
    throw new Error("انتهت صلاحية الرابط المؤقت (5 دقائق). حدّث الطلب لإصدار رابط جديد.");
  }
  return storagePath;
}

export async function storePrivateVerificationFile(
  sql: Sql,
  input: {
    phone: string;
    deviceHash: string;
    slot: VerificationSlot;
    bytes: Uint8Array;
    declaredMime?: string;
  },
): Promise<{ storagePath: string; mimeType: AllowedImageMime; byteSize: number }> {
  await ensureResidentVerificationSchema(sql);
  const inspected = inspectImageUpload(input.bytes, input.declaredMime);
  const now = Date.now();
  const folder = randomBytes(12).toString("hex");
  const storagePath = `vault://resident/${folder}/${input.slot}.${inspected.ext}`;
  const cipherPayload = await encryptBinaryPayload(sql, input.bytes);

  await sql`
    insert into private_verification_files (
      storage_path, phone, slot, device_hash, mime_type, byte_size, cipher_payload, created_at
    ) values (
      ${storagePath}, ${input.phone}, ${input.slot}, ${input.deviceHash}, ${inspected.mimeType}, ${input.bytes.byteLength}, ${cipherPayload}, ${now}
    )
  `;

  // Prune stale unreferenced temporary uploads older than 24h to save DB space
  await sql`
    delete from private_verification_files f
    where f.created_at < ${now - 24 * 60 * 60 * 1000}
      and f.slot <> 'national_id'
      and not exists (
        select 1 from user_verifications u
        where u.passport_image_path = f.storage_path
           or u.residency_image_path = f.storage_path
           or u.selfie_with_passport_path = f.storage_path
      )
  `.catch(() => undefined);

  return {
    storagePath,
    mimeType: inspected.mimeType,
    byteSize: input.bytes.byteLength,
  };
}

export async function readDecryptedPrivateFile(
  sql: Sql,
  storagePath: string,
): Promise<{ bytes: Buffer; mimeType: AllowedImageMime }> {
  await ensureResidentVerificationSchema(sql);
  if (!isSafeVaultPath(storagePath)) throw new Error("مسار الملف غير صالح.");
  const rows = await sql<{ mime_type: string; cipher_payload: string }>`
    select mime_type, cipher_payload
    from private_verification_files
    where storage_path = ${storagePath}
    limit 1
  `;
  const row = rows[0];
  if (!row) throw new Error("الصورة غير موجودة أو تم حذفها تلقائياً.");
  const mimeType = (
    row.mime_type === "image/png"
      ? "image/png"
      : row.mime_type === "image/webp"
        ? "image/webp"
        : "image/jpeg"
  ) as AllowedImageMime;
  const bytes = await decryptBinaryPayload(sql, row.cipher_payload);
  return { bytes, mimeType };
}

export async function submitForeignVerification(
  sql: Sql,
  input: {
    phone: string;
    purpose: "customer" | "captain";
    deviceHash: string;
    passportNumber: string;
    residencyExpiryDate: string;
    passportImagePath: string;
    residencyImagePath: string;
    selfieWithPassportPath: string;
  },
): Promise<{ id: string; status: "pending" }> {
  await ensureResidentVerificationSchema(sql);
  const normalizedPassport = normalizePassportNumber(input.passportNumber);
  const expiryDate = validateResidencyExpiryDate(input.residencyExpiryDate);

  const slots: Array<{ slot: VerificationSlot; path: string; label: string }> = [
    { slot: "passport", path: input.passportImagePath, label: "صورة جواز السفر" },
    { slot: "residency", path: input.residencyImagePath, label: "صورة الإقامة أو الفيزا" },
    { slot: "selfie", path: input.selfieWithPassportPath, label: "صورة السيلفي مع الجواز" },
  ];

  for (const item of slots) {
    if (!isSafeVaultPath(item.path)) {
      throw new Error(`يرجى رفع ${item.label} أولاً.`);
    }
    const found = await sql<{ storage_path: string; phone: string; slot: string; device_hash: string }>`
      select storage_path, phone, slot, device_hash
      from private_verification_files
      where storage_path = ${item.path}
      limit 1
    `;
    const file = found[0];
    if (!file || file.phone !== input.phone || file.slot !== item.slot) {
      throw new Error(`ملف ${item.label} غير صالح أو لا يطابق رقم الهاتف.`);
    }
    if (file.device_hash && input.deviceHash && file.device_hash !== input.deviceHash) {
      throw new Error(`ملف ${item.label} مرفوع من جهاز آخر.`);
    }
  }

  const hash = await passportBlindHash(sql, normalizedPassport);
  const duplicate = await sql<{ phone: string }>`
    select phone from user_verifications
    where passport_number_hash = ${hash} and phone <> ${input.phone}
    limit 1
  `;
  if (duplicate[0]) {
    throw new Error("رقم الجواز مسجل مسبقاً لحساب آخر.");
  }

  const encryptedPassport = await encryptPassportNumber(sql, normalizedPassport);
  const now = Date.now();
  const existing = await sql<{ id: string }>`
    select id from user_verifications where phone = ${input.phone} limit 1
  `;
  const id = existing[0]?.id || `uv-${randomBytes(8).toString("hex")}`;

  await sql`
    insert into user_verifications (
      id, phone, purpose, nationality_type,
      passport_number, passport_number_hash, residency_expiry_date,
      passport_image_path, residency_image_path, selfie_with_passport_path,
      verification_status, rejection_reason, device_hash,
      approved_at, rejected_at, images_pruned_at, created_at, updated_at
    ) values (
      ${id}, ${input.phone}, ${input.purpose}, 'foreign',
      ${encryptedPassport}, ${hash}, ${expiryDate},
      ${input.passportImagePath}, ${input.residencyImagePath}, ${input.selfieWithPassportPath},
      'pending', '', ${input.deviceHash},
      null, null, null, ${now}, ${now}
    )
    on conflict (phone) do update set
      purpose = excluded.purpose,
      nationality_type = 'foreign',
      passport_number = excluded.passport_number,
      passport_number_hash = excluded.passport_number_hash,
      residency_expiry_date = excluded.residency_expiry_date,
      passport_image_path = excluded.passport_image_path,
      residency_image_path = excluded.residency_image_path,
      selfie_with_passport_path = excluded.selfie_with_passport_path,
      verification_status = 'pending',
      rejection_reason = '',
      device_hash = excluded.device_hash,
      approved_at = null,
      rejected_at = null,
      images_pruned_at = null,
      updated_at = ${now}
  `;

  // Clean up any older superseded private files for this phone
  await sql`
    delete from private_verification_files
    where phone = ${input.phone}
      and storage_path not in (${input.passportImagePath}, ${input.residencyImagePath}, ${input.selfieWithPassportPath})
  `.catch(() => undefined);

  // Keep account strictly locked/pending until Owner reviews documents
  await sql`
    update desk_codes
    set approved_at = null, rejected_at = null
    where phone = ${input.phone} and purpose = ${input.purpose}
  `.catch(() => undefined);
  await sql`update signed_devices set revoked_at = ${now} where phone = ${input.phone} and revoked_at is null`.catch(() => undefined);
  await sql`update account_sessions set revoked_at = ${now} where phone = ${input.phone} and revoked_at is null`.catch(() => undefined);

  void import("@/lib/security-rate.server")
    .then((m) =>
      m.appendShieldAuditLog(sql, {
        actor: input.phone,
        category: "resident-verification",
        action: "foreign_registration_submitted",
        target: id,
        ok: true,
        detail: `${input.purpose} · exp:${expiryDate}`,
      }),
    )
    .catch(() => undefined);

  void import("@/lib/push-dispatch.server")
    .then(({ alertPhones }) =>
      import("@/lib/admin-phone.server").then(({ ADMIN_PHONE }) =>
        alertPhones([ADMIN_PHONE], {
          title: "طلب توثيق مقيم أو أجنبي جديد",
          body: `تقدم رقم ${input.phone} بطلب تسجيل كمقيم/أجنبي وهو بانتظار المراجعة.`,
          url: "/owner",
        }),
      ),
    )
    .catch(() => undefined);

  return { id, status: "pending" };
}

export async function clearForeignVerificationIfIraqi(sql: Sql, phone: string): Promise<void> {
  await ensureResidentVerificationSchema(sql);
  // If user never registered as foreign, nothing to do; if a rejected foreign user re-submits as Iraqi, do NOT silently wipe an active foreign check — enforce honesty.
  const rows = await sql<{ nationality_type: string; verification_status: string }>`
    select nationality_type, verification_status from user_verifications where phone = ${phone} limit 1
  `.catch(() => []);
  if (rows[0]?.nationality_type === "foreign" && rows[0].verification_status !== "approved") {
    throw new Error("هذا الرقم مسجل كمقيم أو أجنبي. أرفق وثائق الإقامة والجواز وانتظر موافقة الإدارة.");
  }
}

export async function getForeignVerificationBlock(sql: Sql, phone: string): Promise<string | null> {
  await ensureResidentVerificationSchema(sql);
  const rows = await sql<{
    nationality_type: string;
    verification_status: string;
    rejection_reason: string;
  }>`
    select nationality_type, verification_status, rejection_reason
    from user_verifications
    where phone = ${phone}
    limit 1
  `.catch(() => []);
  const row = rows[0];
  if (!row || row.nationality_type !== "foreign") return null;
  if (row.verification_status === "approved") return null;
  if (row.verification_status === "rejected") {
    return row.rejection_reason
      ? `تم رفض توثيق الإقامة: ${row.rejection_reason}`
      : "تم رفض طلب توثيق الإقامة. راجع الإدارة أو أعد إرسال الوثائق.";
  }
  return "حسابك كمقيم أو أجنبي قيد المراجعة حتى موافقة الإدارة.";
}

export async function getResidentVerificationStatusByDevice(
  sql: Sql,
  phone: string,
  deviceHash: string,
): Promise<{
  nationalityType: NationalityType;
  status: VerificationStatus;
  rejectionReason: string;
} | null> {
  await ensureResidentVerificationSchema(sql);
  const rows = await sql<{
    nationality_type: string;
    verification_status: string;
    rejection_reason: string;
    device_hash: string;
  }>`
    select nationality_type, verification_status, rejection_reason, device_hash
    from user_verifications
    where phone = ${phone}
    limit 1
  `.catch(() => []);
  const row = rows[0];
  if (!row || row.nationality_type !== "foreign") return null;
  if (row.device_hash && deviceHash && row.device_hash !== deviceHash) return null;
  return {
    nationalityType: "foreign",
    status: (
      row.verification_status === "approved"
        ? "approved"
        : row.verification_status === "rejected"
          ? "rejected"
          : "pending"
    ) as VerificationStatus,
    rejectionReason: row.rejection_reason || "",
  };
}

export async function pruneExpiredForeignPassportImages(
  sql: Sql,
  nowMs = Date.now(),
  forceIgnoreSetting = false,
): Promise<{ pruned: number }> {
  await ensureResidentVerificationSchema(sql);
  if (!forceIgnoreSetting) {
    const cfg = await sql<{ auto_prune_foreign_passport_images: boolean }>`
      select coalesce(auto_prune_foreign_passport_images, false) as auto_prune_foreign_passport_images
      from app_control
      where id = 1
      limit 1
    `.catch(() => []);
    if (cfg[0]?.auto_prune_foreign_passport_images !== true) {
      return { pruned: 0 };
    }
  }
  const cutoff = nowMs - FOREIGN_IMAGE_PRUNE_AGE_MS;
  const targets = await sql<{
    id: string;
    phone: string;
    passport_image_path: string;
    residency_image_path: string;
    selfie_with_passport_path: string;
  }>`
    select id, phone, passport_image_path, residency_image_path, selfie_with_passport_path
    from user_verifications
    where nationality_type = 'foreign'
      and verification_status = 'approved'
      and approved_at is not null
      and approved_at <= ${cutoff}
      and images_pruned_at is null
  `.catch(() => []);

  let pruned = 0;
  for (const row of targets) {
    const paths = [row.passport_image_path, row.residency_image_path, row.selfie_with_passport_path].filter(Boolean);
    for (const p of paths) {
      await sql`delete from private_verification_files where storage_path = ${p}`.catch(() => undefined);
    }
    // Preserve verification_status and residency_expiry_date strictly! Clear only image paths & mark pruned_at.
    await sql`
      update user_verifications
      set passport_image_path = '',
          residency_image_path = '',
          selfie_with_passport_path = '',
          images_pruned_at = ${nowMs},
          updated_at = ${nowMs}
      where id = ${row.id}
    `;
    pruned += 1;
  }
  return { pruned };
}

export type ResidentVerificationSummary = {
  id: string;
  phone: string;
  name: string;
  purpose: "customer" | "captain";
  status: VerificationStatus;
  residencyExpiryDate: string;
  rejectionReason: string;
  imagesPrunedAt: number | null;
  approvedAt: number | null;
  rejectedAt: number | null;
  createdAt: number;
  updatedAt: number;
};

export type ResidentVerificationDetail = ResidentVerificationSummary & {
  nationalityType: "foreign";
  passportNumber: string;
  tradeId: string;
  cityId: string;
  address: string;
  signedExpiresAt: number;
  passportImageUrl: string;
  residencyImageUrl: string;
  selfieImageUrl: string;
};

export async function ownerListResidentVerifications(
  sql: Sql,
  statusFilter: "pending" | "approved" | "rejected" | "all" = "pending",
) {
  await ensureResidentVerificationSchema(sql);
  await pruneExpiredForeignPassportImages(sql).catch(() => undefined);

  const countRows = await sql<{ verification_status: string; n: number }>`
    select verification_status, count(*)::int as n
    from user_verifications
    where nationality_type = 'foreign'
    group by verification_status
  `.catch(() => []);

  let pendingCount = 0;
  let approvedCount = 0;
  let rejectedCount = 0;
  for (const row of countRows) {
    if (row.verification_status === "pending") pendingCount = Number(row.n) || 0;
    else if (row.verification_status === "approved") approvedCount = Number(row.n) || 0;
    else if (row.verification_status === "rejected") rejectedCount = Number(row.n) || 0;
  }

  const settingRows = await sql<{ auto_prune_foreign_passport_images: boolean }>`
    select coalesce(auto_prune_foreign_passport_images, false) as auto_prune_foreign_passport_images
    from app_control where id = 1 limit 1
  `.catch(() => []);
  const autoPruneAfter30Days = settingRows[0]?.auto_prune_foreign_passport_images === true;

  const rows = await sql<{
    id: string;
    phone: string;
    purpose: string;
    verification_status: string;
    residency_expiry_date: string;
    rejection_reason: string;
    images_pruned_at: number | null;
    approved_at: number | null;
    rejected_at: number | null;
    created_at: number;
    updated_at: number;
    member_name: string | null;
    desk_name: string | null;
  }>`
    select
      u.id, u.phone, u.purpose, u.verification_status,
      u.residency_expiry_date, u.rejection_reason,
      u.images_pruned_at, u.approved_at, u.rejected_at,
      u.created_at, u.updated_at,
      m.name as member_name,
      d.name as desk_name
    from user_verifications u
    left join members m on m.phone = u.phone and m.trashed_at is null
    left join desk_codes d on d.phone = u.phone and d.purpose = u.purpose
    where u.nationality_type = 'foreign'
      and (${statusFilter} = 'all' or u.verification_status = ${statusFilter})
    order by
      case when u.verification_status = 'pending' then 0 else 1 end,
      u.updated_at desc
    limit 120
  `.catch(() => []);

  const items: ResidentVerificationSummary[] = rows.map((row) => ({
    id: row.id,
    phone: row.phone,
    name: String(row.member_name || row.desk_name || "بدون اسم"),
    purpose: row.purpose === "captain" ? "captain" : "customer",
    status: (
      row.verification_status === "approved"
        ? "approved"
        : row.verification_status === "rejected"
          ? "rejected"
          : "pending"
    ) as VerificationStatus,
    residencyExpiryDate: row.residency_expiry_date || "",
    rejectionReason: row.rejection_reason || "",
    imagesPrunedAt: row.images_pruned_at ? Number(row.images_pruned_at) : null,
    approvedAt: row.approved_at ? Number(row.approved_at) : null,
    rejectedAt: row.rejected_at ? Number(row.rejected_at) : null,
    createdAt: Number(row.created_at) || 0,
    updatedAt: Number(row.updated_at) || 0,
  }));

  return {
    items,
    counts: {
      pending: pendingCount,
      approved: approvedCount,
      rejected: rejectedCount,
      all: pendingCount + approvedCount + rejectedCount,
    },
    autoPruneAfter30Days,
  };
}

export async function ownerGetResidentVerificationDetail(
  sql: Sql,
  id: string,
): Promise<ResidentVerificationDetail> {
  await ensureResidentVerificationSchema(sql);
  const rows = await sql<{
    id: string;
    phone: string;
    purpose: string;
    nationality_type: string;
    passport_number: string;
    residency_expiry_date: string;
    passport_image_path: string;
    residency_image_path: string;
    selfie_with_passport_path: string;
    verification_status: string;
    rejection_reason: string;
    approved_at: number | null;
    rejected_at: number | null;
    images_pruned_at: number | null;
    created_at: number;
    updated_at: number;
    member_name: string | null;
    desk_name: string | null;
    trade_id: string | null;
    city_id: string | null;
    member_address: string | null;
    desk_address: string | null;
  }>`
    select
      u.*,
      m.name as member_name,
      d.name as desk_name,
      m.trade_id,
      m.city_id,
      m.address as member_address,
      d.address as desk_address
    from user_verifications u
    left join members m on m.phone = u.phone and m.trashed_at is null
    left join desk_codes d on d.phone = u.phone and d.purpose = u.purpose
    where u.id = ${id} and u.nationality_type = 'foreign'
    limit 1
  `;
  const row = rows[0];
  if (!row) throw new Error("طلب التوثيق غير موجود.");

  const passportNumber = await decryptPassportNumber(sql, row.passport_number);
  const pruned = Boolean(row.images_pruned_at);

  let passportSigned = { url: "", expiresAt: 0 };
  let residencySigned = { url: "", expiresAt: 0 };
  let selfieSigned = { url: "", expiresAt: 0 };
  if (!pruned) {
    if (isSafeVaultPath(row.passport_image_path)) {
      passportSigned = await createSignedVerificationFileUrl(sql, row.passport_image_path);
    }
    if (isSafeVaultPath(row.residency_image_path)) {
      residencySigned = await createSignedVerificationFileUrl(sql, row.residency_image_path);
    }
    if (isSafeVaultPath(row.selfie_with_passport_path)) {
      selfieSigned = await createSignedVerificationFileUrl(sql, row.selfie_with_passport_path);
    }
  }

  return {
    id: row.id,
    phone: row.phone,
    name: String(row.member_name || row.desk_name || "بدون اسم"),
    purpose: row.purpose === "captain" ? "captain" : "customer",
    nationalityType: "foreign",
    passportNumber,
    status: (
      row.verification_status === "approved"
        ? "approved"
        : row.verification_status === "rejected"
          ? "rejected"
          : "pending"
    ) as VerificationStatus,
    residencyExpiryDate: row.residency_expiry_date || "",
    rejectionReason: row.rejection_reason || "",
    imagesPrunedAt: row.images_pruned_at ? Number(row.images_pruned_at) : null,
    approvedAt: row.approved_at ? Number(row.approved_at) : null,
    rejectedAt: row.rejected_at ? Number(row.rejected_at) : null,
    createdAt: Number(row.created_at) || 0,
    updatedAt: Number(row.updated_at) || 0,
    tradeId: String(row.trade_id || ""),
    cityId: String(row.city_id || ""),
    address: String(row.member_address || row.desk_address || ""),
    signedExpiresAt:
      passportSigned.expiresAt || residencySigned.expiresAt || selfieSigned.expiresAt || Date.now() + SIGNED_URL_TTL_MS,
    passportImageUrl: passportSigned.url,
    residencyImageUrl: residencySigned.url,
    selfieImageUrl: selfieSigned.url,
  };
}

export async function ownerDecideResidentVerification(
  sql: Sql,
  input: { id: string; decision: "approved" | "rejected"; rejectionReason?: string },
) {
  await ensureResidentVerificationSchema(sql);
  const rows = await sql<{ id: string; phone: string; purpose: string }>`
    select id, phone, purpose from user_verifications
    where id = ${input.id} and nationality_type = 'foreign'
    limit 1
  `;
  const target = rows[0];
  if (!target) throw new Error("طلب التوثيق غير موجود.");

  const purpose: "customer" | "captain" = target.purpose === "captain" ? "captain" : "customer";
  const now = Date.now();
  const reason = String(input.rejectionReason ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 300);

  if (input.decision === "rejected" && reason.length < 3) {
    throw new Error("اكتب سبب الرفض (3 أحرف على الأقل).");
  }

  if (input.decision === "approved") {
    await sql`
      update user_verifications
      set verification_status = 'approved',
          rejection_reason = '',
          approved_at = ${now},
          rejected_at = null,
          updated_at = ${now}
      where id = ${target.id}
    `;

    // Seal & activate the desk registration now that owner explicitly approved
    const { sealRegistration } = await import("@/lib/access.server");
    await sealRegistration(sql, { phone: target.phone, purpose });
    await sql`update desk_codes set reviewed_at = ${now} where phone = ${target.phone} and purpose = ${purpose}`.catch(() => undefined);

    const body = "تمت الموافقة على توثيق إقامتك وتفعيل حسابك في حرفة بنجاح.";
    await sql`
      insert into admin_notices (id, phone, title, body, created_at)
      values (${`resident-ok-${target.phone}`.slice(0, 80)}, ${target.phone}, ${"إدارة فريق حرفة"}, ${body}, ${now})
      on conflict (id) do update set body = excluded.body, created_at = excluded.created_at
    `.catch(() => undefined);

    const { alertPhones } = await import("@/lib/push-dispatch.server");
    await alertPhones([target.phone], {
      title: "تفعيل حسابك في حرفة",
      body,
      url: purpose === "captain" ? "/captain" : "/",
    }).catch(() => undefined);

    void import("@/lib/security-rate.server")
      .then((m) =>
        m.appendShieldAuditLog(sql, {
          actor: "owner",
          category: "resident-verification",
          action: "resident_approved",
          target: target.phone,
          ok: true,
        }),
      )
      .catch(() => undefined);

    return { ok: true as const, status: "approved" as const };
  }

  // Reject path
  await sql`
    update user_verifications
    set verification_status = 'rejected',
        rejection_reason = ${reason},
        approved_at = null,
        rejected_at = ${now},
        updated_at = ${now}
    where id = ${target.id}
  `;
  await sql`update desk_codes set approved_at = null, rejected_at = ${now} where phone = ${target.phone} and purpose = ${purpose}`.catch(() => undefined);
  await sql`update signed_devices set revoked_at = ${now} where phone = ${target.phone} and revoked_at is null`.catch(() => undefined);
  await sql`update account_sessions set revoked_at = ${now} where phone = ${target.phone} and revoked_at is null`.catch(() => undefined);
  await sql`update captain_settings set radar_enabled = false, is_visible = false where captain_id = ${target.phone}`.catch(() => undefined);

  const rejectMsg = `تم رفض طلب توثيق الإقامة: ${reason}`;
  await sql`
    insert into admin_notices (id, phone, title, body, created_at)
    values (${`resident-no-${target.phone}`.slice(0, 80)}, ${target.phone}, ${"إدارة فريق حرفة"}, ${rejectMsg}, ${now})
    on conflict (id) do update set body = excluded.body, created_at = excluded.created_at
  `.catch(() => undefined);

  const { alertPhones } = await import("@/lib/push-dispatch.server");
  await alertPhones([target.phone], {
    title: "تحديث طلب التوثيق",
    body: rejectMsg,
    url: purpose === "captain" ? "/captain" : "/",
  }).catch(() => undefined);

  void import("@/lib/security-rate.server")
    .then((m) =>
      m.appendShieldAuditLog(sql, {
        actor: "owner",
        category: "resident-verification",
        action: "resident_rejected",
        target: target.phone,
        ok: true,
        detail: reason,
      }),
    )
    .catch(() => undefined);

  return { ok: true as const, status: "rejected" as const };
}

export async function ownerSetAutoPruneForeignPassports(sql: Sql, enabled: boolean) {
  await ensureResidentVerificationSchema(sql);
  await sql`update app_control set auto_prune_foreign_passport_images = ${enabled} where id = 1`;
  let pruned = 0;
  if (enabled) {
    const res = await pruneExpiredForeignPassportImages(sql, Date.now(), false);
    pruned = res.pruned;
  }
  return { ok: true as const, enabled, pruned };
}
