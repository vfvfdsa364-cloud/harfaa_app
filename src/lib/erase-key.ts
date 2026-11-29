const KEY = "harfaa-erase-key";

export function eraseKey() {
  if (typeof window === "undefined") return "";
  try {
    const saved = localStorage.getItem(KEY) ?? "";
    if (/^[a-z0-9-]{16,80}$/i.test(saved)) return saved;
    const next =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(KEY, next);
    return next;
  } catch {
    return "";
  }
}
