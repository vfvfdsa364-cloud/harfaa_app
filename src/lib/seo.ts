export const SITE_ORIGIN = "https://harfaa.com";

export const PUBLIC_INDEXABLE_PATHS = [
  "/",
  "/captain",
  "/privacy",
  "/terms",
  "/refund",
] as const;

export type PublicIndexablePath = (typeof PUBLIC_INDEXABLE_PATHS)[number];

const PUBLIC_SET = new Set<string>(PUBLIC_INDEXABLE_PATHS);

const PUBLIC_PAGE_META: Record<
  PublicIndexablePath,
  { title: string; description: string; ogTitle: string; ogDescription: string }
> = {
  "/": {
    title: "حرفة — اطلب حرفي قريب في العراق",
    description: "اطلب حرفي موثوق قريب منك في العراق: حدادة، سباكة، كهرباء، تكييف، مولدات وميكانيك.",
    ogTitle: "حرفة — حرفي لكل بيت في العراق",
    ogDescription: "حرفة، اطلب حرفي موثوق قريب منك بالعراق",
  },
  "/captain": {
    title: "كابتن حرفة — تسجيل الحرفيين في العراق",
    description: "انضم ككابتن وحرفي في تطبيق حرفة لاستقبال طلبات الزبائن القريبين في محافظتك بالعراق.",
    ogTitle: "كابتن حرفة — انضم كحرفي في العراق",
    ogDescription: "سجّل مهنتك في حرفة واستقبل طلبات الزبائن القريبين منك في العراق.",
  },
  "/privacy": {
    title: "سياسة الخصوصية · حرفة",
    description: "سياسة خصوصية تطبيق حرفة: كيف يُستخدم الاسم والهاتف والموقع والصور والصوت وحذف الحساب.",
    ogTitle: "سياسة الخصوصية · حرفة",
    ogDescription: "سياسة الخصوصية وحماية البيانات وحذف الحساب في تطبيق حرفة.",
  },
  "/terms": {
    title: "شروط الاستخدام · حرفة",
    description: "شروط استخدام تطبيق حرفة للربط بين الزبائن والحرفيين داخل العراق.",
    ogTitle: "شروط الاستخدام · حرفة",
    ogDescription: "شروط استخدام منصة حرفة للخدمات الحرفية في العراق.",
  },
  "/refund": {
    title: "سياسة رد الأموال · حرفة",
    description: "سياسة رد الأموال والرصيد والبطاقات والأعمال المكتملة في تطبيق حرفة.",
    ogTitle: "سياسة رد الأموال · حرفة",
    ogDescription: "توضيح سياسة رد الأموال والرصيد في تطبيق حرفة.",
  },
};

export function normalizeSeoPath(rawPath: string): string {
  const withoutHash = String(rawPath || "/").split("#", 1)[0] ?? "/";
  const withoutQuery = withoutHash.split("?", 1)[0] ?? "/";
  const prefixed = withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;
  const collapsed = prefixed.replace(/\/{2,}/g, "/");
  if (collapsed.length > 1 && collapsed.endsWith("/")) {
    return collapsed.replace(/\/+$/, "") || "/";
  }
  return collapsed || "/";
}

export function canonicalUrl(rawPath: string): string {
  return `${SITE_ORIGIN}${normalizeSeoPath(rawPath)}`;
}

export function isPublicIndexablePath(rawPath: string): rawPath is PublicIndexablePath {
  return PUBLIC_SET.has(normalizeSeoPath(rawPath));
}

export function robotsDirectiveForPath(rawPath: string): string {
  const path = normalizeSeoPath(rawPath);
  if (path === "/owner" || path.startsWith("/owner/")) {
    return "noindex, nofollow, noarchive";
  }
  if (PUBLIC_SET.has(path)) {
    return "index, follow";
  }
  return "noindex, nofollow";
}

export function seoMetaForPath(rawPath: string) {
  const path = normalizeSeoPath(rawPath);
  const owner = path === "/owner" || path.startsWith("/owner/");
  const captain = !owner && (path === "/captain" || path.startsWith("/captain/"));
  const indexable = PUBLIC_SET.has(path);
  const meta = indexable
    ? PUBLIC_PAGE_META[path as PublicIndexablePath]
    : {
        title: owner ? "لوحة حرفة" : captain ? "كابتن حرفة" : "حرفة",
        description: "اطلب حرفي قريب في العراق: حدادة، سباكة، كهرباء، ومولدات.",
        ogTitle: "حرفة — حرفي لكل بيت في العراق",
        ogDescription: "حرفة، اطلب حرفي موثوق قريب منك بالعراق",
      };
  return {
    path,
    owner,
    captain,
    indexable,
    robots: robotsDirectiveForPath(path),
    canonical: indexable ? `${SITE_ORIGIN}${path}` : null,
    ogUrl: `${SITE_ORIGIN}${path}`,
    ...meta,
  };
}

function isStaticOrInternalEndpoint(path: string): boolean {
  if (
    path.startsWith("/_serverFn") ||
    path.startsWith("/api/") ||
    path.startsWith("/assets/") ||
    path.startsWith("/__grok/") ||
    path.startsWith("/tiles/")
  ) {
    return true;
  }
  return /\.[a-z0-9]{1,8}$/i.test(path);
}

/**
 * Returns a 301 canonical redirect target for GET/HEAD requests on harfaa.com / www.harfaa.com:
 * 1. Consolidates www.harfaa.com (HTTP or HTTPS) -> https://harfaa.com
 *    (exempts /.well-known/assetlinks.json so Android App Links verification stays HTTP 200).
 * 2. Upgrades http://harfaa.com -> https://harfaa.com.
 * 3. Strips trailing or duplicate slashes on non-root document paths (e.g. /captain/ -> /captain)
 *    using a permanent 301 instead of a temporary 307.
 */
export function canonicalRedirectTarget(input: {
  host: string;
  proto: string;
  pathname: string;
  search?: string;
}): string | null {
  const host = String(input.host || "").trim().toLowerCase();
  const proto = String(input.proto || "").trim().toLowerCase();
  const rawPath = String(input.pathname || "/") || "/";
  const search = String(input.search || "");

  if (host !== "harfaa.com" && host !== "www.harfaa.com") return null;

  // Keep Android App Links verification reachable without redirect on www.harfaa.com over HTTPS.
  if (host === "www.harfaa.com" && proto !== "http" && rawPath === "/.well-known/assetlinks.json") {
    return null;
  }

  const normalized = isStaticOrInternalEndpoint(rawPath) ? rawPath : normalizeSeoPath(rawPath);
  const needsHostRedirect = host === "www.harfaa.com";
  const needsHttps = proto === "http";
  const needsPathRedirect = !isStaticOrInternalEndpoint(rawPath) && normalized !== rawPath;

  if (!needsHostRedirect && !needsHttps && !needsPathRedirect) return null;
  return `${SITE_ORIGIN}${normalized}${search}`;
}
