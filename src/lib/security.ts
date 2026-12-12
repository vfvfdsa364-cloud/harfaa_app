export const OWNER_COOKIE = "harfaa_owner_session";
export const OWNER_COOKIE_MAX_AGE = 60 * 60 * 8;
export const OWNER_ATTEMPT_GAP_MS = 1200;

const STORAGE_MOVES = [["hirfa-install-hide", "harfaa-install-hide"]] as const;

export function failureDelayMs() {
  return 800;
}

export function acceptableOwnerPin(pin: string) {
  return /^\d{6}$/.test(pin);
}

export function ownerSessionCookie(token: string) {
  return [
    `${OWNER_COOKIE}=${token}`,
    "HttpOnly",
    "Secure",
    "SameSite=Strict",
    "Path=/",
    `Max-Age=${OWNER_COOKIE_MAX_AGE}`,
  ].join("; ");
}

export function clearOwnerCookie() {
  return `${OWNER_COOKIE}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`;
}

export function maskIp(ip: string) {
  if (ip.includes(".")) {
    const parts = ip.split(".");
    parts[parts.length - 1] = "0";
    return parts.join(".");
  }
  if (ip.includes(":")) return ip.split(":").slice(0, 4).join(":") + "::";
  return "0";
}

export function lockoutMs(fails: number) {
  if (fails >= 12) return 6 * 60 * 60 * 1000;
  if (fails >= 8) return 60 * 60 * 1000;
  if (fails >= 5) return 15 * 60 * 1000;
  if (fails >= 3) return 60 * 1000;
  return 0;
}

export function isSensitivePath(pathname: string) {
  const path = String(pathname || "").split("?")[0]?.toLowerCase() ?? "";
  if (!path.startsWith("/") || path.includes("..") || path.includes("\\") || path.includes("\0")) return true;
  if (/\/(\.env|\.git|\.svn|\.hg|\.github|\.vercel|\.aistudio)(\/|$)/.test(path)) return true;
  if (/\/(wp-admin|wp-login\.php|xmlrpc\.php|wp-json|phpmyadmin|phpinfo|pma)(\/|$)/.test(path)) return true;
  if (/\/(package\.json|package-lock\.json|bun\.lock|tsconfig\.json|vite\.config\.ts|vercel\.json|dockerfile|docker-compose\.ya?ml|agents\.md|agents\.project\.md)$/.test(path)) return true;
  if (/\/(migrations|scripts|server)\//.test(path)) return true;
  if (/\/config\.(php|inc|bak|old|sql)$/.test(path)) return true;
  if (/\.(bak|sql|old|swp|ini|env|map|pem|key|jks|keystore)$/.test(path)) return true;
  if (/backup\.(zip|tar|gz|sql|bak)$/.test(path)) return true;
  if (/source-snapshot|\.aws|id_rsa|wp-config/.test(path)) return true;
  return false;
}

export function isAttackUrl(pathname: string, search = "") {
  if (isSensitivePath(pathname)) return true;
  let raw = `${pathname}?${search}`.slice(0, 2000);
  try {
    raw = decodeURIComponent(raw.replace(/\+/g, " "));
  } catch {
    /* أبقِ النص كما وصل */
  }
  return /(<\s*script|union\s+select|\/etc\/passwd|\/etc\/shadow|php:\/\/|information_schema|\b(?:sleep|benchmark)\s*\(|\.\.\/|%2e%2e|(?:'|%27)\s*(?:or|and)\s+['"\w\d]+\s*=\s*['"\w\d]+|;\s*(?:drop|truncate|delete|alter)\s+table\b)/i.test(raw);
}

export function isScanner(userAgent: string) {
  return /(sqlmap|nikto|nmap|masscan|acunetix|dirbuster|gobuster|wpscan|nessus|zgrab|havij|nuclei|ffuf|feroxbuster|wfuzz|dalfox|commix|xsstrike|burpsuite|hydra|medusa)/i.test(userAgent);
}

export function requestBudget(pathname: string) {
  const path = pathname.split("?")[0] || "/";
  if (path.startsWith("/api/auth")) return { limit: 10, windowMs: 60_000 };
  if (path === "/api/verification-upload") return { limit: 18, windowMs: 60_000 };
  if (path === "/api/owner/verification-file") return { limit: 60, windowMs: 60_000 };
  if (path === "/owner" || path.startsWith("/owner/") || path === "/owner-action" || path === "/review" || path.startsWith("/review/")) return { limit: 12, windowMs: 60_000 };
  if (/ownerLogin|unlockReview|requestAccessCode|confirmAccess|eraseAccount|requestDeleteCode|mintVoucher|startZaincash|startWalletTopup|startAsiaTopup|confirmAsiaTopup|redeemVoucher|revealCard|startSearch|heartbeat|submitCaptainIdentityProfile|sendMySupportMessage|decideOwnerCaptainIdentityForm|replyOwnerSupportThread|submitResidentVerification|decideResidentVerification|submitMyOfficialNationalId|decideOwnerOfficialId/i.test(path)) {
    return { limit: 8, windowMs: 60_000 };
  }
  if (path.startsWith("/_serverFn/")) return { limit: 6000, windowMs: 60_000 };
  return { limit: 6000, windowMs: 60_000 };
}

function siteHost(host: string) {
  const clean = host.toLowerCase().split(":")[0] ?? "";
  return clean.startsWith("www.") ? clean.slice(4) : clean;
}

function localHost(host: string) {
  const clean = siteHost(host);
  return clean === "localhost" || clean === "127.0.0.1";
}

function productionHost(host: string) {
  const clean = siteHost(host);
  return clean === "harfaa.com" || clean.endsWith(".harfaa.com");
}

export function foreignOrigin(origin: string, host: string) {
  const raw = origin.trim();
  const to = siteHost(host);
  if (!raw) return false;
  if (raw === "null") return productionHost(to);
  try {
    const from = siteHost(new URL(raw).host);
    if (!from || from === to) return false;
    if (productionHost(from) && productionHost(to)) return false;
    if (localHost(from) && localHost(to)) return false;
    return true;
  } catch {
    return true;
  }
}

export type RateBucket = { n: number; reset: number };

export function consumeRate(store: Map<string, RateBucket>, key: string, limit: number, windowMs: number, now: number) {
  if (store.size > 4000) {
    for (const [id, row] of store) {
      if (row.reset <= now) store.delete(id);
    }
  }
  let row = store.get(key);
  if (!row || row.reset <= now) {
    row = { n: 0, reset: now + windowMs };
    store.set(key, row);
  }
  row.n += 1;
  if (row.n > limit) return { ok: false as const, retryAfter: Math.max(1, Math.ceil((row.reset - now) / 1000)) };
  return { ok: true as const, retryAfter: 0 };
}

export function stampInlineScriptNonces(html: string, nonce: string) {
  const safe = nonce.replace(/[^a-zA-Z0-9+/=_-]/g, "");
  return html.replace(/<script\b([^>]*)>/gi, (full, attrs: string) => {
    if (/\bnonce\s*=/i.test(attrs) || /\bsrc\s*=/i.test(attrs)) return full;
    return `<script nonce="${safe}"${attrs}>`;
  });
}

export function stampInlineStyleNonces(html: string, nonce: string) {
  const safe = nonce.replace(/[^a-zA-Z0-9+/=_-]/g, "");
  return html.replace(/<style\b([^>]*)>/gi, (full, attrs: string) => {
    if (/\bnonce\s*=/i.test(attrs)) return full;
    return `<style nonce="${safe}"${attrs}>`;
  });
}

export function pageCsp(nonce: string, scope: "page" | "pay" = "page") {
  const safe = nonce.replace(/[^a-zA-Z0-9+/=_-]/g, "");
  const script = safe ? `script-src 'self' 'nonce-${safe}' https://grok.com` : "script-src 'self' 'unsafe-inline' https://grok.com";
  const style = scope === "pay"
    ? (safe ? `style-src 'self' 'nonce-${safe}'` : "style-src 'self'")
    : "style-src 'self' 'unsafe-inline'";
  return [
    "default-src 'self'",
    script,
    style,
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "frame-src 'self' https://embed.waze.com https://www.waze.com https://waze.com",
    "manifest-src 'self'",
    "worker-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
}

export function migrateLocalKeys(read: (key: string) => string | null, write: (key: string, value: string) => void, remove: (key: string) => void) {
  for (const [oldKey, newKey] of STORAGE_MOVES) {
    const value = read(oldKey);
    if (value !== null && read(newKey) === null) write(newKey, value);
    if (read(newKey) !== null) remove(oldKey);
  }
  remove("hirfa-owner-pin");
  remove("harfaa-owner-pin");
}

export function safeSameOriginPath(value: unknown) {
  const raw = String(value ?? "");
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("://") || raw.includes("\\")) return "/";
  return raw.slice(0, 180);
}

export function isAllowedPushPayload(data: unknown) {
  if (!data || typeof data !== "object") return false;
  const row = data as { type?: unknown; title?: unknown; body?: unknown; url?: unknown };
  if (row.type !== "request_update" && row.type !== "wake") return false;
  if (typeof row.title === "string" && row.title.length > 80) return false;
  if (typeof row.body === "string" && row.body.length > 180) return false;
  const tag = (row as { tag?: unknown }).tag;
  if (tag != null && (typeof tag !== "string" || !/^harfaa-[a-z0-9-]{1,48}$/i.test(tag))) return false;
  safeSameOriginPath(row.url);
  return true;
}

export function safeNotificationText(data: { body?: unknown; title?: unknown }) {
  const body = typeof data.body === "string" ? data.body.replace(/[<>]/g, "").slice(0, 180) : "";
  return body || "لديك إشعار جديد من تطبيق حرفة";
}

const SAFE_IMAGE_DATA_URL = /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i;
const SAFE_PDF_DATA_URL = /^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/i;

export function isSafeImageDataUrl(value: unknown) {
  return typeof value === "string" && SAFE_IMAGE_DATA_URL.test(value);
}

export function isSafePdfDataUrl(value: unknown) {
  return typeof value === "string" && SAFE_PDF_DATA_URL.test(value);
}

export function isSafeDocumentDataUrl(value: unknown) {
  return isSafeImageDataUrl(value) || isSafePdfDataUrl(value);
}

export function isCrossSitePost(input: { origin: string; referer?: string; secFetchSite?: string; host: string; path?: string }) {
  const origin = input.origin.trim();
  if (origin) return foreignOrigin(origin, input.host);
  const path = (input.path ?? "").split("?")[0] || "";
  if (path === "/pay/zaincash/notify") return false;
  const referer = (input.referer ?? "").trim();
  if (referer) {
    try {
      const refOrigin = new URL(referer).origin;
      if (foreignOrigin(refOrigin, input.host)) return true;
    } catch {
      return true;
    }
  }
  return (input.secFetchSite ?? "").trim().toLowerCase() === "cross-site";
}

