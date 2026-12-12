import { unsealLocalEnvelope } from "@/lib/local-vault";

const BOUND_CAPTAIN = "harfaa-bound-captain";
const CUSTOMER_SLOT = "harfaa-device-key";
const CAPTAIN_SLOT = "harfaa-device-key-captain";

function valid(key: string) {
  return /^[A-Za-z0-9_-]{43,128}$/.test(key);
}

function makeKey() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function storedCustomerState(): { phone?: string; role?: string } | null {
  try {
    const raw = localStorage.getItem("harfaa-customer-v1");
    if (!raw) return null;
    const plain = unsealLocalEnvelope(raw);
    if (!plain) return null;
    return (JSON.parse(plain) as { state?: { phone?: string; role?: string } })?.state ?? null;
  } catch {
    return null;
  }
}

function storedCustomerPhone() {
  const phone = String(storedCustomerState()?.phone ?? "").replace(/\s/g, "");
  return /^07\d{9}$/.test(phone);
}

function edition(kind?: "customer" | "captain") {
  if (kind) return kind;
  if (typeof location === "undefined") return "customer" as const;
  const host = location.hostname;
  if (host === "captain.harfaa.com" || host === "captain.herfa.com") return "captain" as const;
  const path = location.pathname;
  if (path.startsWith("/captain")) return "captain" as const;
  if (path === "/" || path.startsWith("/c/") || path.startsWith("/requests") || path.startsWith("/saved") || path.startsWith("/m/") || path.startsWith("/sub") || path.startsWith("/chats")) return "customer" as const;
  return storedCustomerState()?.role === "captain" ? "captain" as const : "customer" as const;
}

export function deviceKey(kind?: "customer" | "captain") {
  if (typeof localStorage === "undefined") return "";
  const which = edition(kind);
  if (which === "captain") {
    const bound = localStorage.getItem(BOUND_CAPTAIN) ?? "";
    if (valid(bound)) return bound;
  }
  if (which === "captain" && !valid(localStorage.getItem(CAPTAIN_SLOT) ?? "")) {
    const legacy = localStorage.getItem(CUSTOMER_SLOT) ?? "";
    if (valid(legacy) && !storedCustomerPhone()) {
      localStorage.setItem(CAPTAIN_SLOT, legacy);
      localStorage.setItem(CUSTOMER_SLOT, makeKey());
    }
  }
  const slot = which === "captain" ? CAPTAIN_SLOT : CUSTOMER_SLOT;
  let key = localStorage.getItem(slot) ?? "";
  if (!valid(key)) {
    key = makeKey();
    localStorage.setItem(slot, key);
  }
  return key;
}

export function forgetEdition(kind: "customer" | "captain") {
  if (typeof localStorage === "undefined") return;
  localStorage.removeItem(kind === "captain" ? CAPTAIN_SLOT : CUSTOMER_SLOT);
  if (kind === "captain") localStorage.removeItem(BOUND_CAPTAIN);
}

export function rememberCaptainKey(key: string) {
  if (typeof localStorage === "undefined" || !valid(key)) return;
  localStorage.setItem(BOUND_CAPTAIN, key);
  localStorage.setItem(CAPTAIN_SLOT, key);
}

export async function captainDeviceKey(phone: string) {
  const clean = phone.replace(/\s/g, "");
  const pinned = typeof localStorage === "undefined" ? "" : localStorage.getItem(BOUND_CAPTAIN) ?? "";
  const { resumeAccess } = await import("@/lib/access");
  const keys = [pinned, deviceKey("captain"), typeof localStorage === "undefined" ? "" : localStorage.getItem(CUSTOMER_SLOT) ?? ""].filter(
    (key, index, all) => valid(key) && all.indexOf(key) === index,
  );
  for (const key of keys) {
    try {
      await resumeAccess({ data: { phone: clean, deviceKey: key } });
      rememberCaptainKey(key);
      return key;
    } catch {
      /* جرّب المفتاح الذي ثُبّت به الحساب */
    }
  }
  return deviceKey("captain");
}
