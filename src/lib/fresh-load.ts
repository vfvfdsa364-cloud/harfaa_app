const KEY = "djiq-chunk-reload";

export function isStaleChunk(message: string) {
  return /dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk/i.test(message);
}

export async function freshOpen() {
  try {
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((reg) => reg.unregister()));
    }
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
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
