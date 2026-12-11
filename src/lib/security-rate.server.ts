import { createHash, randomBytes } from "node:crypto";
import type { Sql } from "@/lib/db";
import { consumeRate, type RateBucket } from "@/lib/security";

const memoryFallback = new Map<string, RateBucket>();

export function fingerprintOf(parts: string[]): string {
  return createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 24);
}

/**
 * Persistent rate limiter backed by PostgreSQL/Neon (`shield_rate_limits`)
 * with an automatic in-memory fallback if DB is temporarily unreachable.
 */
export async function consumePersistentRate(
  sql: Sql | null,
  bucketKey: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): Promise<{ ok: boolean; retryAfter: number; source: "db" | "memory" }> {
  const safeKey = bucketKey.slice(0, 120);
  if (!sql) {
    const res = consumeRate(memoryFallback, safeKey, limit, windowMs, now);
    return { ...res, source: "memory" };
  }
  try {
    await sql`
      create table if not exists shield_rate_limits (
        bucket_key text primary key,
        count integer not null default 0,
        reset_at bigint not null
      )
    `;
    const rows = await sql<{ count: number; reset_at: number }>`
      insert into shield_rate_limits (bucket_key, count, reset_at)
      values (${safeKey}, 1, ${now + windowMs})
      on conflict (bucket_key) do update set
        count = case when shield_rate_limits.reset_at <= ${now} then 1 else shield_rate_limits.count + 1 end,
        reset_at = case when shield_rate_limits.reset_at <= ${now} then ${now + windowMs} else shield_rate_limits.reset_at end
      returning count, reset_at
    `;
    const row = rows[0];
    if (Math.random() < 0.02) {
      await sql`delete from shield_rate_limits where reset_at <= ${now}`.catch(() => undefined);
    }
    const count = Number(row?.count ?? 1);
    const resetAt = Number(row?.reset_at ?? now + windowMs);
    if (count > limit) {
      return {
        ok: false,
        retryAfter: Math.max(1, Math.ceil((resetAt - now) / 1000)),
        source: "db",
      };
    }
    return { ok: true, retryAfter: 0, source: "db" };
  } catch {
    const res = consumeRate(memoryFallback, safeKey, limit, windowMs, now);
    return { ...res, source: "memory" };
  }
}

export type BufferedIncident = {
  fingerprint: string;
  kind: string;
  severity: "حرجة" | "عالية" | "متوسطة" | "منخفضة" | "معلوماتية";
  source: string;
  path: string;
  message: string;
  at: number;
};

const outageRingBuffer: BufferedIncident[] = [];
const MAX_OUTAGE_BUFFER = 120;

export function getOutageBufferCount() {
  return outageRingBuffer.length;
}

export function stageIncidentInMemory(item: Omit<BufferedIncident, "fingerprint" | "at"> & { at?: number }) {
  const at = item.at ?? Date.now();
  const fingerprint = fingerprintOf([item.kind, item.source, item.path, item.message.slice(0, 100)]);
  const idx = outageRingBuffer.findIndex((row) => row.fingerprint === fingerprint);
  if (idx >= 0) {
    outageRingBuffer[idx] = { ...outageRingBuffer[idx], at };
    return fingerprint;
  }
  if (outageRingBuffer.length >= MAX_OUTAGE_BUFFER) outageRingBuffer.shift();
  outageRingBuffer.push({ ...item, fingerprint, at });
  return fingerprint;
}

export async function recordShieldIncident(
  sql: Sql | null,
  input: {
    kind: string;
    severity: "حرجة" | "عالية" | "متوسطة" | "منخفضة" | "معلوماتية";
    source: string;
    path?: string;
    message: string;
    alsoAlert?: boolean;
  },
): Promise<{ persisted: boolean; fingerprint: string }> {
  const now = Date.now();
  const cleanMsg = input.message.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 220);
  const cleanPath = (input.path ?? "/").replace(/[<>"'`\\]/g, "").slice(0, 100);
  const fingerprint = fingerprintOf([input.kind, input.source, cleanPath, cleanMsg.slice(0, 100)]);
  if (!sql) {
    stageIncidentInMemory({
      kind: input.kind,
      severity: input.severity,
      source: input.source,
      path: cleanPath,
      message: cleanMsg,
      at: now,
    });
    return { persisted: false, fingerprint };
  }
  try {
    await sql`
      create table if not exists shield_incidents (
        id text primary key,
        fingerprint text not null unique,
        kind text not null,
        severity text not null,
        source text not null,
        path text not null default '',
        message text not null,
        occurrences integer not null default 1,
        first_seen_at bigint not null,
        last_seen_at bigint not null,
        status text not null default 'open'
      )
    `;
    await sql`
      insert into shield_incidents (id, fingerprint, kind, severity, source, path, message, occurrences, first_seen_at, last_seen_at, status)
      values (${`inc-${randomBytes(6).toString("hex")}`}, ${fingerprint}, ${input.kind}, ${input.severity}, ${input.source}, ${cleanPath}, ${cleanMsg}, 1, ${now}, ${now}, 'open')
      on conflict (fingerprint) do update set
        occurrences = shield_incidents.occurrences + 1,
        last_seen_at = ${now},
        severity = excluded.severity,
        status = 'open'
    `;
    if (input.alsoAlert) {
      await sql`
        create table if not exists shield_alerts (
          id text primary key,
          fingerprint text not null unique,
          severity text not null,
          title text not null,
          detail text not null,
          affected_target text not null default '',
          source text not null,
          status text not null default 'open',
          occurrences integer not null default 1,
          first_seen_at bigint not null,
          last_seen_at bigint not null,
          acknowledged_at bigint
        )
      `;
      await sql`
        insert into shield_alerts (id, fingerprint, severity, title, detail, affected_target, source, status, occurrences, first_seen_at, last_seen_at)
        values (${`alt-${randomBytes(6).toString("hex")}`}, ${fingerprint}, ${input.severity}, ${cleanMsg.slice(0, 80)}, ${cleanMsg}, ${cleanPath}, ${input.source}, 'open', 1, ${now}, ${now})
        on conflict (fingerprint) do update set
          occurrences = shield_alerts.occurrences + 1,
          last_seen_at = ${now},
          status = 'open',
          acknowledged_at = null
      `;
    }
    return { persisted: true, fingerprint };
  } catch {
    stageIncidentInMemory({
      kind: input.kind,
      severity: input.severity,
      source: input.source,
      path: cleanPath,
      message: cleanMsg,
      at: now,
    });
    return { persisted: false, fingerprint };
  }
}

export async function flushOutageBuffer(sql: Sql): Promise<number> {
  if (!outageRingBuffer.length) return 0;
  let flushed = 0;
  const copy = [...outageRingBuffer];
  for (const item of copy) {
    const res = await recordShieldIncident(sql, {
      kind: item.kind,
      severity: item.severity,
      source: `${item.source}:buffered`,
      path: item.path,
      message: item.message,
      alsoAlert: item.severity === "حرجة" || item.severity === "عالية",
    });
    if (res.persisted) {
      flushed += 1;
      const idx = outageRingBuffer.findIndex((row) => row.fingerprint === item.fingerprint);
      if (idx >= 0) outageRingBuffer.splice(idx, 1);
    }
  }
  return flushed;
}

export async function appendShieldAuditLog(
  sql: Sql,
  entry: {
    actor: string;
    category: string;
    action: string;
    target?: string;
    ok: boolean;
    detail?: string;
    ipMask?: string;
  },
) {
  try {
    await sql`
      create table if not exists shield_audit_log (
        id text primary key,
        actor text not null,
        category text not null,
        action text not null,
        target text not null default '',
        ok boolean not null default true,
        detail text not null default '',
        ip_mask text not null default '',
        created_at bigint not null
      )
    `;
    const safeDetail = (entry.detail ?? "").replace(/scrypt\$\S+|postgres(?:ql)?:\/\/\S+/gi, "[محذوف]").slice(0, 240);
    await sql`
      insert into shield_audit_log (id, actor, category, action, target, ok, detail, ip_mask, created_at)
      values (
        ${`aud-${Date.now().toString(36)}-${randomBytes(4).toString("hex")}`},
        ${entry.actor.slice(0, 40)},
        ${entry.category.slice(0, 40)},
        ${entry.action.slice(0, 80)},
        ${(entry.target ?? "").slice(0, 80)},
        ${entry.ok},
        ${safeDetail},
        ${(entry.ipMask ?? "").slice(0, 64)},
        ${Date.now()}
      )
    `;
  } catch {
    /* non-fatal audit write */
  }
}
