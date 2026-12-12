import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  consumeRate,
  isAttackUrl,
  isCrossSitePost,
  isScanner,
  isSensitivePath,
  pageCsp,
  requestBudget,
  stampInlineScriptNonces,
  stampInlineStyleNonces,
  type RateBucket,
} from "../../src/lib/security";
import {
  canonicalRedirectTarget,
  canonicalUrl,
  isPublicIndexablePath,
  robotsDirectiveForPath,
} from "../../src/lib/seo";

const hits = new Map<string, RateBucket>();

const BRAND_ICONS: Record<string, { file: string; type: string }> = {
  "/favicon.ico": { file: "favicon.ico", type: "image/x-icon" },
  "/icon-180.png": { file: "icon-180.png", type: "image/png" },
  "/__grok/icon-180.png": { file: "icon-180.png", type: "image/png" },
};

function settleShare(html: string, path: string) {
  let kept = false;
  const next = html.replace(/<meta\b[^>]*>/gi, (tag) => {
    const key = (tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1] ?? "").toLowerCase();
    if (key === "og:image") {
      if (kept || /grok\.me/i.test(tag) || !/harfaa\.com\//i.test(tag)) return "";
      kept = true;
      return tag;
    }
    if ((key === "twitter:image" || key.startsWith("og:image:")) && /grok\.me/i.test(tag)) return "";
    return tag;
  });
  const ogUrl = canonicalUrl(path || "/");
  const bits = [
    kept ? "" : '<meta property="og:image" content="https://harfaa.com/og-image.png">',
    /property=["']og:url["']/i.test(next) ? "" : `<meta property="og:url" content="${ogUrl}">`,
    /name=["']twitter:card["']/i.test(next) ? "" : '<meta name="twitter:card" content="summary_large_image">',
  ].filter(Boolean);
  if (bits.length === 0) return next;
  const snippet = bits.join("");
  if (/<\/head>/i.test(next)) return next.replace(/<\/head>/i, `${snippet}</head>`);
  return `${snippet}${next}`;
}

type ShieldEvent = {
  url?: URL;
  req?: { method?: string; headers?: Headers };
};

function requestHost(event: ShieldEvent) {
  const forwarded = event.req?.headers?.get?.("x-forwarded-host") ?? event.req?.headers?.get?.("host") ?? event.url?.host ?? "";
  return forwarded.split(",")[0]?.trim().split(":")[0]?.toLowerCase() ?? "";
}

function clientKey(event: ShieldEvent) {
  const forwarded = event.req?.headers?.get?.("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || event.req?.headers?.get?.("x-real-ip") || "0";
  return createHash("sha256").update(ip).digest("hex").slice(0, 16);
}

function blocked(status: number, body: string, extra?: Record<string, string>) {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
      ...extra,
    },
  });
}

function apexRedirect(event: ShieldEvent) {
  const method = (event.req?.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") return null;
  const host = requestHost(event);
  const proto = event.req?.headers?.get?.("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase() || "";
  const pathname = event.url?.pathname || "/";
  const search = event.url?.search || "";
  const location = canonicalRedirectTarget({ host, proto, pathname, search });
  if (!location) return null;
  return new Response(null, {
    status: 301,
    headers: {
      location,
      "cache-control": "public, max-age=86400",
      "strict-transport-security": "max-age=63072000; includeSubDomains; preload",
    },
  });
}

function flag(event: ShieldEvent, kind: string) {
  const forwarded = event.req?.headers?.get?.("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || event.req?.headers?.get?.("x-real-ip") || "0";
  const path = event.url?.pathname || "/";
  void import("../../src/lib/intrusion.server")
    .then((mod) => mod.noteIntrusion({ kind, ip, path }))
    .catch(() => undefined);
}

export default async function shield(event: ShieldEvent, next: () => Promise<unknown>) {
  const moved = apexRedirect(event);
  if (moved) return moved;
  const path = event?.url?.pathname ?? "";
  const search = event?.url?.search ?? "";
  const method = (event.req?.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD" && method !== "POST" && method !== "OPTIONS") {
    flag(event, "method");
    return blocked(405, "Not found");
  }
  const length = Number(event.req?.headers?.get?.("content-length") ?? "0");
  const maxBodyBytes = path === "/api/verification-upload" ? 5_500_000 : 4_500_000;
  if (Number.isFinite(length) && length > maxBodyBytes) {
    flag(event, "size");
    return blocked(413, "الطلب أكبر من الحد.");
  }
  const ua = event.req?.headers?.get?.("user-agent") ?? "";
  if (path && (isSensitivePath(path) || isAttackUrl(path, search) || isScanner(ua))) {
    const kind = isScanner(ua) ? "scanner" : isSensitivePath(path) ? "path" : "attack";
    flag(event, kind);
    return blocked(404, "Not found");
  }
  if ((method === "GET" || method === "HEAD") && BRAND_ICONS[path]) {
    try {
      const spec = BRAND_ICONS[path];
      const body = await readFile(join(process.cwd(), "public", spec.file));
      return new Response(method === "HEAD" ? null : body, {
        status: 200,
        headers: {
          "content-type": spec.type,
          "cache-control": "public, max-age=86400",
          "x-content-type-options": "nosniff",
        },
      });
    } catch {
      /* الملف يُولَّد في public؛ إن غاب نكمل للمسار العادي */
    }
  }
  if (method === "POST") {
    const origin = event.req?.headers?.get?.("origin") ?? "";
    const referer = event.req?.headers?.get?.("referer") ?? "";
    const secFetchSite = event.req?.headers?.get?.("sec-fetch-site") ?? "";
    if (isCrossSitePost({ origin, referer, secFetchSite, host: requestHost(event), path })) {
      flag(event, "origin");
      return blocked(403, "مرفوض.");
    }
  }
  if (path) {
    const referer = event.req?.headers?.get?.("referer") ?? "";
    const ownerAction = path.startsWith("/_serverFn") && /\/owner(?:[/?#]|$)/.test(referer);
    const budget = requestBudget(ownerAction ? "/owner-action" : path);
    const gate = consumeRate(hits, `${clientKey(event)}:${budget.limit}:${path.split("/")[1] || "home"}`, budget.limit, budget.windowMs, Date.now());
    if (!gate.ok) {
      if (/owner|auth|review|pay|login/i.test(path)) flag(event, "flood");
      return blocked(429, "محاولات كثيرة. انتظر ثم أعد المحاولة.", { "retry-after": String(gate.retryAfter) });
    }
  }
  const result = await next();
  if (!(result instanceof Response)) return result;
  const headers = new Headers(result.headers);
  const host = requestHost(event);
  const hsts = host === "harfaa.com" || host.endsWith(".harfaa.com")
    ? "max-age=63072000; includeSubDomains; preload"
    : "max-age=63072000; includeSubDomains";
  headers.delete("x-powered-by");
  headers.delete("server");
  headers.delete("x-nitro-prerender");
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set("x-frame-options", "DENY");
  headers.set("cross-origin-opener-policy", "same-origin");
  headers.set("cross-origin-resource-policy", "same-origin");
  headers.set("x-dns-prefetch-control", "off");
  headers.set("permissions-policy", "camera=(self), microphone=(self), geolocation=(self), payment=()");
  headers.set("x-permitted-cross-domain-policies", "none");
  headers.set("strict-transport-security", hsts);
  const type = headers.get("content-type") ?? "";
  if (path === "/owner" || path.startsWith("/owner/")) {
    headers.set("x-robots-tag", "noindex, nofollow, noarchive");
    headers.set("referrer-policy", "no-referrer");
    headers.set("cache-control", "no-store, no-cache, must-revalidate");
  } else if (path === "/profile" || path.startsWith("/profile/") || path === "/wallet" || path.startsWith("/wallet/")) {
    headers.set("x-robots-tag", "noindex, nofollow");
    headers.set("cache-control", "no-store, no-cache, must-revalidate");
  } else if (type.includes("text/html") && path && !isPublicIndexablePath(path)) {
    headers.set("x-robots-tag", robotsDirectiveForPath(path));
  }
  const encoded = Boolean(headers.get("content-encoding"));
  if (type.includes("text/html") && result.body && !encoded) {
    const nonce = randomBytes(16).toString("base64");
    const pay = path.startsWith("/pay/");
    let html = stampInlineScriptNonces(await result.text(), nonce);
    if (pay) html = stampInlineStyleNonces(html, nonce);
    html = settleShare(html, path).replaceAll("\u0000", "\\0");
    headers.delete("content-length");
    headers.set("content-security-policy", pageCsp(nonce, pay ? "pay" : "page"));
    headers.set("cache-control", "no-store, no-cache, must-revalidate");
    return new Response(html, { status: result.status, statusText: result.statusText, headers });
  }
  headers.set("content-security-policy", pageCsp("", path.startsWith("/pay/") ? "pay" : "page"));
  const freshAsset =
    path === "/sw.js" ||
    path === "/captain/sw.js" ||
    path === "/owner/sw.js" ||
    path === "/sw-register.js" ||
    path === "/boot.js" ||
    path === "/manifest.json" ||
    path === "/captain.webmanifest" ||
    path === "/owner.webmanifest" ||
    path.startsWith("/_serverFn");
  if (type.includes("text/html") || freshAsset) {
    headers.set("cache-control", "no-store, no-cache, must-revalidate");
  }
  return new Response(result.body, { status: result.status, statusText: result.statusText, headers });
}
