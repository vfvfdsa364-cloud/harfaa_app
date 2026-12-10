const KEY = "djiq-chunk-reload";
const AUTO_UPDATE_KEY = "harfaa-auto-update-stamp";
const AUTO_UPDATE_AT_KEY = "harfaa-auto-update-at";
const AUTO_UPDATE_COOLDOWN_MS = 15_000;

export function isStaleChunk(message: string) {
  return /dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk/i.test(message);
}

export function stripFreshQueryParam() {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("fresh")) return;
    url.searchParams.delete("fresh");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  } catch {
    /* ignore */
  }
}

export async function clearAppCachesOnly() {
  try {
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
  } catch {
    /* المسح اختياري */
  }
}

export async function applySeamlessUpdate(targetStamp: string) {
  if (typeof window === "undefined") return false;
  if (window.location.pathname.startsWith("/pay/")) return false;
  const stamp = String(targetStamp || "").trim();
  const now = Date.now();
  try {
    const lastAt = Number(sessionStorage.getItem(AUTO_UPDATE_AT_KEY) || "0");
    const lastStamp = sessionStorage.getItem(AUTO_UPDATE_KEY) || "";
    if (now - lastAt < AUTO_UPDATE_COOLDOWN_MS) return false;
    if (stamp && lastStamp === stamp && now - lastAt < 120_000) return false;
    sessionStorage.setItem(AUTO_UPDATE_AT_KEY, String(now));
    if (stamp) sessionStorage.setItem(AUTO_UPDATE_KEY, stamp);
  } catch {
    return false;
  }
  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.waiting) {
        reg.waiting.postMessage({ type: "SKIP_WAITING" });
      }
      await reg?.update().catch(() => undefined);
    }
  } catch {
    /* ignore */
  }
  await clearAppCachesOnly();
  const url = new URL(window.location.href);
  url.searchParams.set("fresh", String(now));
  window.location.replace(url.href);
  return true;
}

export function exitAppDirectly() {
  if (typeof window === "undefined") return false;
  const bridge = (window as unknown as { HarfaaAlert?: { exitApp?: () => void } }).HarfaaAlert;
  if (typeof bridge?.exitApp === "function") {
    bridge.exitApp();
    return true;
  }
  return false;
}

export async function freshOpen() {
  try {
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((reg) => reg.unregister()));
    }
    await clearAppCachesOnly();
  } catch {
    /* المسح اختياري. الفتح أهم. */
  }
  const url = new URL(window.location.href);
  url.searchParams.set("fresh", String(Date.now()));
  window.location.replace(url.href);
}

export function recoverStaleOnce() {
  try {
    if (sessionStorage.getItem(KEY) === "1") return false;
    sessionStorage.setItem(KEY, "1");
  } catch {
    return false;
  }
  void freshOpen();
  return true;
}

export function allowFreshRetry() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* التخزين مقفول */
  }
}
