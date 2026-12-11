import { randomBytes } from "node:crypto";
import { maskIp } from "@/lib/security";

const KINDS = new Set(["path", "attack", "scanner", "origin", "flood", "method", "size", "code", "device", "lockout"]);
const recent = new Map<string, number>();

function cleanPath(value: string) {
  const path = String(value || "/").split("?")[0]?.replace(/[<>"'`\\]/g, "").slice(0, 80) || "/";
  return path.startsWith("/") || path.startsWith("حساب") ? path : `/${path}`;
}

async function ready(sql: Awaited<ReturnType<typeof import("@/lib/db").getSql>>) {
  await sql`
    create table if not exists intrusions (
      id text primary key,
      at bigint not null,
      kind text not null,
      ip_mask text not null,
      path text not null
    )
  `;
}

export async function noteIntrusion(data: { kind: string; ip: string; path: string }) {
  const kind = KINDS.has(data.kind) ? data.kind : "attack";
  const path = cleanPath(data.path);
  const ipMask = maskIp(String(data.ip || "0")).slice(0, 64);
  const now = Date.now();
  const key = `${kind}|${ipMask}|${path}`;
  if ((recent.get(key) ?? 0) > now - 60_000) return;
  recent.set(key, now);
  if (recent.size > 500) {
    for (const [id, at] of recent) if (at < now - 60_000) recent.delete(id);
  }
  const severity =
    kind === "lockout" || kind === "attack" || kind === "origin"
      ? "عالية"
      : kind === "scanner" || kind === "flood"
        ? "متوسطة"
        : "منخفضة";
  const { recordShieldIncident } = await import("@/lib/security-rate.server");
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await ready(sql);
    await sql`
      insert into intrusions (id, at, kind, ip_mask, path)
      values (${randomBytes(8).toString("hex")}, ${now}, ${kind}, ${ipMask}, ${path})
    `;
    if (Math.random() < 0.05) {
      await sql`delete from intrusions where at < ${now - 30 * 24 * 60 * 60 * 1000}`.catch(() => undefined);
    }
    await recordShieldIncident(sql, {
      kind: `intrusion_${kind}`,
      severity,
      source: "edge_shield",
      path,
      message: `رصد محاولة (${kind}) من ${ipMask}`,
      alsoAlert: severity === "عالية",
    });
  } catch {
    await recordShieldIncident(null, {
      kind: `intrusion_${kind}`,
      severity,
      source: "edge_shield",
      path,
      message: `رصد محاولة (${kind}) من ${ipMask}`,
    });
  }
}

export async function listIntrusions() {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("intrusion");
  await ready(sql);
  const now = Date.now();
  await sql`delete from intrusions where at < ${now - 30 * 24 * 60 * 60 * 1000}`.catch(() => undefined);
  const rows = await sql<{ id: string; at: number; kind: string; ip_mask: string; path: string }>`
    select id, at, kind, ip_mask, path from intrusions order by at desc limit 80
  `;
  return rows.map((row) => ({
    id: row.id,
    at: Number(row.at),
    kind: row.kind,
    ip: row.ip_mask,
    path: row.path,
  }));
}
