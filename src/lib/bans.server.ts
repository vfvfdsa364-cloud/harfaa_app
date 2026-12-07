import { banLabel } from "@/lib/ban-reasons";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const BAN_TTL_MS = 15_000;
const banCache = new WeakMap<object, { at: number; map: Map<string, string>; pending?: Promise<Map<string, string>> }>();

export function invalidateBansCache(sql?: Sql) {
  if (sql) {
    banCache.delete(sql);
    return;
  }
  banCacheResetVersion += 1;
}

let banCacheResetVersion = 0;
const banCacheVersion = new WeakMap<object, number>();

export async function getBannedMap(sql: Sql): Promise<Map<string, string>> {
  const now = Date.now();
  const hit = banCache.get(sql);
  const ver = banCacheVersion.get(sql) ?? -1;
  if (hit && ver === banCacheResetVersion) {
    if (hit.pending) return hit.pending;
    if (now - hit.at < BAN_TTL_MS) return hit.map;
  }
  const load = sql<{ phone: string; reason: string }>`select phone, reason from user_bans`
    .then((rows) => {
      const map = new Map<string, string>();
      for (const row of rows) {
        const clean = String(row.phone ?? "").replace(/\s/g, "");
        if (clean) map.set(clean, String(row.reason ?? ""));
      }
      banCache.set(sql, { at: Date.now(), map });
      banCacheVersion.set(sql, banCacheResetVersion);
      return map;
    })
    .catch(() => new Map<string, string>());
  banCache.set(sql, { at: hit?.at ?? 0, map: hit?.map ?? new Map(), pending: load });
  banCacheVersion.set(sql, banCacheResetVersion);
  return load;
}

export async function banReason(sql: Sql, phone: string) {
  const clean = phone.replace(/\s/g, "");
  if (!/^07\d{9}$/.test(clean)) return "";
  const map = await getBannedMap(sql);
  return map.get(clean) ?? "";
}

export async function assertCanUse(sql: Sql, ...phones: string[]) {
  const cleanList = phones.map((p) => p.replace(/\s/g, "")).filter((p) => /^07\d{9}$/.test(p));
  if (!cleanList.length) return;
  const map = await getBannedMap(sql);
  for (const clean of cleanList) {
    const reason = map.get(clean) ?? "";
    if (reason) throw new Error(`محظور: ${banLabel(reason)}`);
  }
}
