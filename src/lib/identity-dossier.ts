import { createHash } from "node:crypto";

export const FILE_MS = 183 * 24 * 60 * 60 * 1000;
export const WARN_MS = 14 * 24 * 60 * 60 * 1000;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export type FileState = "none" | "active" | "soon" | "expired";

export function nationalFingerprint(nationalId: string) {
  return createHash("sha256").update(nationalId).digest("hex");
}

export function publicCode(prefix: "CAP" | "CUS" | "ORD", seed: string, bump = 0) {
  const size = prefix === "ORD" ? 8 : 6;
  const hash = createHash("sha256").update(`${prefix}:${seed}:${bump}`).digest();
  let body = "";
  for (let i = 0; i < size; i += 1) body += ALPHABET[hash[i] % ALPHABET.length];
  return `${prefix}-${body}`;
}

export function codeShape(prefix: "CAP" | "CUS" | "ORD", value: string) {
  const size = prefix === "ORD" ? 8 : 6;
  return new RegExp(`^${prefix}-[${ALPHABET}]{${size}}$`).test(value);
}

export function fileState(expiresAt: number, now = Date.now()): FileState {
  const expires = Number(expiresAt) || 0;
  if (expires <= 0) return "none";
  if (expires <= now) return "expired";
  if (expires - now <= WARN_MS) return "soon";
  return "active";
}

export function nextExpiry(verifiedAt: number) {
  const start = Number(verifiedAt) || 0;
  return start > 0 ? start + FILE_MS : 0;
}

/** ردود الزبون والطلبات العامة لا تحمل الرقم الوطني. */
export function publicIdentity(row: { phone: string; role: string; publicCode: string; nationalId?: string }) {
  return { phone: row.phone, role: row.role, publicCode: row.publicCode };
}

export function fingerprintsMatch(nationalId: string, stored: string) {
  if (!nationalId || !stored) return false;
  return nationalFingerprint(nationalId) === stored;
}

/** يخفي الرقم الوطني المخزّن إذا ظهر داخل نص محادثة أو إشعار أو فاتورة. */
export function hideNationalIds(text: string, ids: string[]) {
  let out = text;
  for (const id of ids) {
    const clean = String(id ?? "").replace(/\D/g, "");
    if (clean.length === 12 && out.includes(clean)) out = out.split(clean).join("************");
  }
  return out;
}

/** أي تسلسل من ١٢ رقماً لا يصل للزبون. الهاتف العراقي ١١ رقماً فلا يُمس. */
export function hideLooseNationalNumbers(text: string) {
  return String(text ?? "").replace(/\d{12}/g, "************");
}
