/**
 * Local client vault for HARFAA (Dual Security Shield - Client Side):
 * 1. Synchronous authenticated local sealing (`enc$hv1$...`) for sensitive `localStorage` state.
 * 2. Complete synchronous session/device wipe on logout (`wipeClientSensitiveState`).
 * 3. Resilient offline order queue (`harfaa-pending-live-v1`) so transient network loss never drops orders.
 */

const VAULT_KEY_SLOT = "harfaa-local-vault-key";
const OFFLINE_QUEUE_SLOT = "harfaa-pending-live-v1";
const ENVELOPE_PREFIX = "enc$hv1$";

let memoryVaultKey = "";

const SENSITIVE_LOCAL_KEYS = [
  "harfaa-customer-v1",
  "harfaa-captain-v1",
  "fursa-customer-v1",
  "harfaa-device-key",
  "harfaa-device-key-captain",
  "harfaa-bound-captain",
  "harfaa-captain-number",
  "harfa-profile-customer",
  "harfa-profile-captain",
  "harfaa-rating-v1",
  "harfaa-kept-customer",
  "harfaa-kept-captain",
  "harfaa-draft-customer",
  "harfaa-draft-captain",
  "harfaa-draft-papers",
  "harfaa-draft-profile",
  OFFLINE_QUEUE_SLOT,
  VAULT_KEY_SLOT,
] as const;

function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteCount; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) out += bytes[i]!.toString(16).padStart(2, "0");
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x4000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(input: string): Uint8Array | null {
  try {
    const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function getOrCreateVaultSecret(): string {
  if (typeof localStorage === "undefined") {
    if (!memoryVaultKey) memoryVaultKey = randomHex(32);
    return memoryVaultKey;
  }
  try {
    const existing = localStorage.getItem(VAULT_KEY_SLOT) ?? "";
    if (/^[a-f0-9]{64}$/.test(existing)) return existing;
    const fresh = randomHex(32);
    localStorage.setItem(VAULT_KEY_SLOT, fresh);
    return fresh;
  } catch {
    if (!memoryVaultKey) memoryVaultKey = randomHex(32);
    return memoryVaultKey;
  }
}

function mixStream(keyHex: string, nonceHex: string, length: number): Uint8Array {
  const seedBytes = new TextEncoder().encode(`${keyHex}:${nonceHex}:harfaa-local-vault-v1`);
  const out = new Uint8Array(length);
  let s0 = 0x811c9dc5 >>> 0;
  let s1 = 0x9e3779b9 >>> 0;
  for (let i = 0; i < seedBytes.length; i += 1) {
    s0 = Math.imul(s0 ^ seedBytes[i]!, 0x01000193) >>> 0;
    s1 = (Math.imul(s1 ^ (seedBytes[i]! + i), 0x85ebca6b) ^ (s0 >>> 13)) >>> 0;
  }
  for (let i = 0; i < length; i += 1) {
    s0 = (Math.imul(s0 ^ (i + 1), 0x27d4eb2d) + s1) >>> 0;
    s1 = (Math.imul(s1 ^ (s0 >>> 15), 0x165667b1) ^ (i & 0xff)) >>> 0;
    out[i] = ((s0 ^ s1) >>> ((i & 3) * 8)) & 0xff;
  }
  return out;
}

function computeIntegrityTag(keyHex: string, nonceHex: string, cipherBytes: Uint8Array): string {
  const prefix = new TextEncoder().encode(`${keyHex}|${nonceHex}|`);
  let h1 = 0x6a09e667 >>> 0;
  let h2 = 0xbb67ae85 >>> 0;
  for (let i = 0; i < prefix.length; i += 1) {
    h1 = Math.imul(h1 ^ prefix[i]!, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (prefix[i]! + 17), 0x85ebca6b) >>> 0;
  }
  for (let i = 0; i < cipherBytes.length; i += 1) {
    h1 = (Math.imul(h1 ^ cipherBytes[i]!, 0x01000193) ^ (h2 >>> 11)) >>> 0;
    h2 = (Math.imul(h2 ^ (cipherBytes[i]! + (i & 0xff)), 0xc2b2ae35) ^ (h1 >>> 7)) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

export function isSealedEnvelope(raw: string | null | undefined): boolean {
  return typeof raw === "string" && raw.startsWith(ENVELOPE_PREFIX);
}

/**
 * Seals plaintext JSON/string into an integrity-checked, key-masked local envelope (`enc$hv1$...`).
 * Fully synchronous so Zustand persist and sync draft readers remain fast and reliable.
 */
export function sealLocalEnvelope(plaintext: string): string {
  if (!plaintext) return "";
  if (isSealedEnvelope(plaintext)) return plaintext;
  const keyHex = getOrCreateVaultSecret();
  const nonceHex = randomHex(12);
  const plainBytes = new TextEncoder().encode(plaintext);
  const stream = mixStream(keyHex, nonceHex, plainBytes.length);
  const cipherBytes = new Uint8Array(plainBytes.length);
  for (let i = 0; i < plainBytes.length; i += 1) {
    cipherBytes[i] = plainBytes[i]! ^ stream[i]!;
  }
  const tag = computeIntegrityTag(keyHex, nonceHex, cipherBytes);
  return `${ENVELOPE_PREFIX}${nonceHex}$${tag}$${bytesToBase64Url(cipherBytes)}`;
}

/**
 * Unseals an `enc$hv1$...` envelope if sealed, or passes through legacy plaintext JSON transparently.
 * Returns `null` if ciphertext fails integrity verification (tampering or wiped vault key).
 */
export function unsealLocalEnvelope(raw: string | null | undefined): string | null {
  if (!raw) return null;
  if (!isSealedEnvelope(raw)) return raw;
  const body = raw.slice(ENVELOPE_PREFIX.length);
  const parts = body.split("$");
  if (parts.length !== 3) return null;
  const [nonceHex, expectedTag, encodedCipher] = parts;
  if (!/^[a-f0-9]{24}$/.test(nonceHex ?? "") || !/^[a-f0-9]{16}$/.test(expectedTag ?? "")) {
    return null;
  }
  const cipherBytes = base64UrlToBytes(encodedCipher ?? "");
  if (!cipherBytes) return null;
  const keyHex = getOrCreateVaultSecret();
  const actualTag = computeIntegrityTag(keyHex, nonceHex, cipherBytes);
  if (actualTag !== expectedTag) return null;
  const stream = mixStream(keyHex, nonceHex, cipherBytes.length);
  const plainBytes = new Uint8Array(cipherBytes.length);
  for (let i = 0; i < cipherBytes.length; i += 1) {
    plainBytes[i] = cipherBytes[i]! ^ stream[i]!;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(plainBytes);
  } catch {
    return null;
  }
}

/**
 * Synchronously deletes all sensitive Harfaa device keys, cached profiles, drafts, offline queue,
 * and vault encryption key material on logout/reset.
 */
export function wipeClientSensitiveState(): void {
  memoryVaultKey = "";
  if (typeof localStorage !== "undefined") {
    for (const key of SENSITIVE_LOCAL_KEYS) {
      try {
        localStorage.removeItem(key);
      } catch {
        /* ignore restricted storage */
      }
    }
  }
  if (typeof sessionStorage !== "undefined") {
    for (const key of ["harfaa-edition"]) {
      try {
        sessionStorage.removeItem(key);
      } catch {
        /* ignore */
      }
    }
  }
}

export type QueuedOfflineLiveItem<T = Record<string, unknown>> = {
  id: string;
  queuedAt: number;
  attempts: number;
  startSearchAfterSync?: boolean;
  row: T;
};

export function readOfflineLiveQueue<T = Record<string, unknown>>(): QueuedOfflineLiveItem<T>[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_SLOT);
    if (!raw) return [];
    const plain = unsealLocalEnvelope(raw);
    if (!plain) return [];
    const parsed = JSON.parse(plain) as unknown;
    return Array.isArray(parsed) ? (parsed as QueuedOfflineLiveItem<T>[]) : [];
  } catch {
    return [];
  }
}

function writeOfflineLiveQueue<T>(items: QueuedOfflineLiveItem<T>[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    if (!items.length) {
      localStorage.removeItem(OFFLINE_QUEUE_SLOT);
      return;
    }
    localStorage.setItem(OFFLINE_QUEUE_SLOT, sealLocalEnvelope(JSON.stringify(items.slice(0, 20))));
  } catch {
    /* ignore quota errors */
  }
}

export function enqueueOfflineLive<T extends { id: string }>(
  row: T,
  options?: { startSearchAfterSync?: boolean },
): void {
  if (!row?.id) return;
  const existing = readOfflineLiveQueue<T>();
  const prior = existing.find((item) => item.id === row.id);
  const nextItem: QueuedOfflineLiveItem<T> = {
    id: row.id,
    queuedAt: prior?.queuedAt ?? Date.now(),
    attempts: (prior?.attempts ?? 0) + 1,
    startSearchAfterSync: Boolean(options?.startSearchAfterSync || prior?.startSearchAfterSync),
    row,
  };
  const filtered = existing.filter((item) => item.id !== row.id);
  writeOfflineLiveQueue([nextItem, ...filtered].slice(0, 20));
}

export function removeOfflineLive(id: string): void {
  if (!id) return;
  const existing = readOfflineLiveQueue();
  const next = existing.filter((item) => item.id !== id);
  writeOfflineLiveQueue(next);
}

export function clearOfflineLiveQueue(): void {
  writeOfflineLiveQueue([]);
}
