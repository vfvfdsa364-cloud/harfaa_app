import { createServerFn } from "@tanstack/react-start";

const hits = new Map<string, { n: number; at: number }>();

function allow(key: string) {
  const now = Date.now();
  const row = hits.get(key);
  if (!row || now - row.at > 60_000) {
    hits.set(key, { n: 1, at: now });
    return true;
  }
  if (row.n >= 10) return false;
  row.n += 1;
  return true;
}

export function cleanFault(value: unknown) {
  return String(value ?? "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
}

export const reportFault = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { message?: string; path?: string };
    const message = cleanFault(row.message);
    const path = cleanFault(row.path).slice(0, 80);
    if (message.length < 3) throw new Error("بلا بلاغ");
    if (/سجل الدخول أولاً|لصاحب الحساب فقط|غير مفعّل|انتظر موافقة/.test(message)) return { message: "", path: "" };
    return { message, path };
  })
  .handler(async ({ data }) => {
    if (!data.message) return { ok: true as const };
    if (!allow(data.message.slice(0, 40))) return { ok: true as const };
    const now = Date.now();
    const id = `f-${now}-${Math.random().toString(36).slice(2, 8)}`;
    const { recordShieldIncident, consumePersistentRate } = await import("@/lib/security-rate.server");
    try {
      const { getSql } = await import("@/lib/db");
      const sql = await getSql();
      const gate = await consumePersistentRate(sql, `fault:${data.path || "/"}:${data.message.slice(0, 32)}`, 12, 60_000, now);
      if (!gate.ok) return { ok: true as const };
      await sql`
        insert into app_faults (id, message, path, created_at)
        values (${id}, ${data.message}, ${data.path}, ${now})
      `.catch(() => undefined);
      await sql`
        delete from app_faults
        where id not in (select id from app_faults order by created_at desc limit 400)
      `.catch(() => undefined);
      await recordShieldIncident(sql, {
        kind: "runtime_fault",
        severity: /timeout|database|neon|econn|500|crash/i.test(data.message) ? "عالية" : "متوسطة",
        source: "client_report",
        path: data.path || "/",
        message: data.message,
        alsoAlert: /timeout|database|neon|econn|500/i.test(data.message),
      });
    } catch {
      await recordShieldIncident(null, {
        kind: "runtime_fault",
        severity: "عالية",
        source: "client_report_offline_db",
        path: data.path || "/",
        message: data.message,
      });
    }
    return { ok: true as const };
  });
