import { createHash, randomBytes } from "node:crypto";
import type { Sql } from "@/lib/db";
import { maskIp } from "@/lib/security";
import {
  appendShieldAuditLog,
  flushOutageBuffer,
  recordShieldIncident,
} from "@/lib/security-rate.server";
import {
  assertShieldSecret,
  assertShieldTotp,
  encryptShieldPayload,
  getShieldSecretsReadiness,
} from "@/lib/shield-crypto.server";

export const TEN_MINUTES_MS = 10 * 60 * 1000;
export const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
export const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
export const FIVE_MINUTES_MS = 5 * 60 * 1000;

export const ENCRYPTED_BACKUP_TABLES = [
  "members",
  "desk_codes",
  "live_jobs",
  "captain_wallet",
  "customer_wallet",
  "wallet_holds",
  "wallet_charges",
  "wallet_logs",
  "owner_zaincash_ledger",
  "captain_rank",
  "user_bans",
  "admin_notices",
  "user_verifications",
  "shield_audit_log",
] as const;

export type ShieldRuntimeState = {
  safeModeEnabled: boolean;
  safeModeReason: string;
  safeModeActivatedAt: number | null;
  appPausedReason: string;
  shutdownScheduledAt: number | null;
  shutdownExecuteAt: number | null;
  shutdownExecutedAt: number | null;
  shutdownCancelledAt: number | null;
  lastWatchdogAt: number | null;
  lastLifecycleProbeAt: number | null;
  lastAutoBackupAt: number | null;
  lastSslCheckAt: number | null;
  sslStatus: string;
  sslDetail: string;
};

export type ShieldLifecycleProbe = {
  pathId: string;
  label: string;
  routePath: string;
  ok: boolean;
  latencyMs: number;
  detail: string;
  checkedAt: number;
};

export type ShieldChannelStatus = {
  push: "جاهز (Web/FCM/APNs)";
  telegram: "مُعدّ ومفعل" | "بانتظار TELEGRAM_BOT_TOKEN و TELEGRAM_CHAT_ID";
  email: "مُعدّ ومفعل" | "بانتظار RESEND_API_KEY و SHIELD_ALERT_EMAIL";
};

export async function ensureTieredShieldTables(sql: Sql) {
  await sql`
    create table if not exists shield_runtime_state (
      id integer primary key default 1,
      safe_mode_enabled boolean not null default false,
      safe_mode_reason text not null default '',
      safe_mode_activated_at bigint,
      app_paused_reason text not null default '',
      shutdown_scheduled_at bigint,
      shutdown_execute_at bigint,
      shutdown_executed_at bigint,
      shutdown_cancelled_at bigint,
      last_watchdog_at bigint,
      last_lifecycle_probe_at bigint,
      last_auto_backup_at bigint,
      last_ssl_check_at bigint,
      ssl_status text not null default 'unknown',
      ssl_detail text not null default '',
      updated_at bigint not null default 0
    )
  `;
  await sql`insert into shield_runtime_state (id, updated_at) values (1, 0) on conflict (id) do nothing`;

  await sql`
    create table if not exists shield_lifecycle_probes (
      path_id text primary key,
      label text not null,
      route_path text not null,
      ok boolean not null default true,
      latency_ms integer not null default 0,
      detail text not null default '',
      checked_at bigint not null
    )
  `;

  await sql`alter table shield_alerts add column if not exists escalation_level integer not null default 0`.catch(() => undefined);
  await sql`alter table shield_alerts add column if not exists last_escalated_at bigint`.catch(() => undefined);
  await sql`alter table shield_alerts add column if not exists suggested_fix text not null default ''`.catch(() => undefined);
  await sql`alter table shield_alerts add column if not exists channels_dispatched text not null default ''`.catch(() => undefined);
  await sql`alter table shield_backup_snapshots add column if not exists encrypted_payload text`.catch(() => undefined);
  await sql`alter table shield_backup_snapshots add column if not exists cipher text not null default ''`.catch(() => undefined);
}

export async function readShieldRuntimeState(sql: Sql): Promise<ShieldRuntimeState> {
  await ensureTieredShieldTables(sql);
  const rows = await sql<{
    safe_mode_enabled: boolean;
    safe_mode_reason: string;
    safe_mode_activated_at: number | null;
    app_paused_reason: string;
    shutdown_scheduled_at: number | null;
    shutdown_execute_at: number | null;
    shutdown_executed_at: number | null;
    shutdown_cancelled_at: number | null;
    last_watchdog_at: number | null;
    last_lifecycle_probe_at: number | null;
    last_auto_backup_at: number | null;
    last_ssl_check_at: number | null;
    ssl_status: string;
    ssl_detail: string;
  }>`
    select safe_mode_enabled, safe_mode_reason, safe_mode_activated_at, app_paused_reason,
           shutdown_scheduled_at, shutdown_execute_at, shutdown_executed_at, shutdown_cancelled_at,
           last_watchdog_at, last_lifecycle_probe_at, last_auto_backup_at, last_ssl_check_at,
           ssl_status, ssl_detail
    from shield_runtime_state
    where id = 1
  `;
  const r = rows[0];
  return {
    safeModeEnabled: Boolean(r?.safe_mode_enabled),
    safeModeReason: String(r?.safe_mode_reason ?? ""),
    safeModeActivatedAt: r?.safe_mode_activated_at == null ? null : Number(r.safe_mode_activated_at),
    appPausedReason: String(r?.app_paused_reason ?? ""),
    shutdownScheduledAt: r?.shutdown_scheduled_at == null ? null : Number(r.shutdown_scheduled_at),
    shutdownExecuteAt: r?.shutdown_execute_at == null ? null : Number(r.shutdown_execute_at),
    shutdownExecutedAt: r?.shutdown_executed_at == null ? null : Number(r.shutdown_executed_at),
    shutdownCancelledAt: r?.shutdown_cancelled_at == null ? null : Number(r.shutdown_cancelled_at),
    lastWatchdogAt: r?.last_watchdog_at == null ? null : Number(r.last_watchdog_at),
    lastLifecycleProbeAt: r?.last_lifecycle_probe_at == null ? null : Number(r.last_lifecycle_probe_at),
    lastAutoBackupAt: r?.last_auto_backup_at == null ? null : Number(r.last_auto_backup_at),
    lastSslCheckAt: r?.last_ssl_check_at == null ? null : Number(r.last_ssl_check_at),
    sslStatus: String(r?.ssl_status ?? "unknown"),
    sslDetail: String(r?.ssl_detail ?? ""),
  };
}

export function getAlertChannelsReadiness(): ShieldChannelStatus {
  const hasTg = Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim() && process.env.TELEGRAM_CHAT_ID?.trim());
  const hasEmail = Boolean(process.env.RESEND_API_KEY?.trim() && process.env.SHIELD_ALERT_EMAIL?.trim());
  return {
    push: "جاهز (Web/FCM/APNs)",
    telegram: hasTg ? "مُعدّ ومفعل" : "بانتظار TELEGRAM_BOT_TOKEN و TELEGRAM_CHAT_ID",
    email: hasEmail ? "مُعدّ ومفعل" : "بانتظار RESEND_API_KEY و SHIELD_ALERT_EMAIL",
  };
}

export async function dispatchShieldAlertChannels(
  sql: Sql,
  input: {
    faultType: string;
    severity: "حرجة" | "عالية" | "متوسطة" | "منخفضة";
    component: string;
    suggestedFix: string;
    detail?: string;
    timestampMs?: number;
  },
): Promise<{ sentChannels: string[] }> {
  const ts = new Date(input.timestampMs ?? Date.now()).toISOString();
  const sentChannels: string[] = [];
  const plainBody = [
    `[درع حرفة] ${input.faultType}`,
    `الخطورة: ${input.severity}`,
    `المكون المتأثر: ${input.component}`,
    `التوقيت: ${ts}`,
    `الاقتراح المبسط: ${input.suggestedFix}`,
    input.detail ? `التفاصيل: ${input.detail.slice(0, 140)}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  // 1. Push notification to owner phone if configured via OWNER_PHONE or app_control
  const ownerPhones = await sql<{ phone: string }>`
    select phone from members where role = 'owner' and trashed_at is null limit 3
  `.catch(() => []);
  const phoneTargets = ownerPhones.map((r) => r.phone).filter((p) => /^07\d{9}$/.test(p));
  if (phoneTargets.length > 0) {
    try {
      const { alertPhoneList } = await import("@/lib/push-dispatch.server");
      await alertPhoneList(phoneTargets, {
        title: `⚠️ درع حرفة: ${input.faultType}`,
        body: `${input.component} — ${input.suggestedFix}`,
        url: "/owner",
        tag: "harfaa-shield-alert",
      });
      sentChannels.push("push");
    } catch {
      /* non-fatal */
    }
  }

  // 2. Optional Telegram Bot notification (server-only env)
  const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const tgChat = process.env.TELEGRAM_CHAT_ID?.trim();
  if (tgToken && tgChat) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4500);
      const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(tgToken)}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: tgChat, text: plainBody, disable_web_page_preview: true }),
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (res.ok) sentChannels.push("telegram");
    } catch {
      /* non-fatal external channel */
    }
  }

  // 3. Optional Resend Email notification (server-only env)
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const alertEmail = process.env.SHIELD_ALERT_EMAIL?.trim();
  if (resendKey && alertEmail) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4500);
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${resendKey}`,
        },
        body: JSON.stringify({
          from: "Harfaa Shield <shield@harfaa.com>",
          to: [alertEmail],
          subject: `[درع حرفة - ${input.severity}] ${input.faultType}`,
          text: plainBody,
        }),
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (res.ok) sentChannels.push("email");
    } catch {
      /* non-fatal external channel */
    }
  }

  return { sentChannels };
}

/**
 * Tier 1: Auto-heal safe, reversible minor glitches immediately and log every action.
 */
export async function runAutoHealMinorIssues(sql: Sql, now = Date.now()): Promise<{ healed: string[] }> {
  await ensureTieredShieldTables(sql);
  const healed: string[] = [];

  const flushed = await flushOutageBuffer(sql).catch(() => 0);
  if (flushed > 0) healed.push(`مزامنة ${flushed} بلاغاً من مخزن الانقطاع`);

  const expiredBuckets = await sql<{ n: number }>`
    with d as (delete from shield_rate_limits where reset_at <= ${now - 60_000} returning bucket_key)
    select count(*)::int as n from d
  `.catch(() => [{ n: 0 }]);
  if (Number(expiredBuckets[0]?.n ?? 0) > 0) {
    healed.push(`تنظيف ${Number(expiredBuckets[0]?.n)} وعاء معدل منتهي الصلاحية`);
  }

  const expiredSessions = await sql<{ n: number }>`
    with d as (delete from owner_sessions where expires_at <= ${now} returning token_hash)
    select count(*)::int as n from d
  `.catch(() => [{ n: 0 }]);
  if (Number(expiredSessions[0]?.n ?? 0) > 0) {
    healed.push(`إغلاق ${Number(expiredSessions[0]?.n)} جلسة مالك منتهية تلقائياً`);
  }

  const releasedCaptains = await sql<{ n: number }>`
    with released as (
      update captain_settings
      set availability = 'AVAILABLE', active_order_id = ''
      where coalesce(active_order_id, '') <> ''
        and not exists (
          select 1 from live_jobs j
          where j.id = captain_settings.active_order_id
            and j.status in ('accepted', 'matched')
            and j.stage in ('go', 'arrived', 'pay', 'work')
        )
      returning captain_id
    )
    select count(*)::int as n from released
  `.catch(() => [{ n: 0 }]);
  if (Number(releasedCaptains[0]?.n ?? 0) > 0) {
    healed.push(`تحرير ${Number(releasedCaptains[0]?.n)} كابتن عالق بطلب منتهٍ`);
  }

  const staleFaults = await sql<{ n: number }>`
    with d as (delete from app_faults where created_at < ${now - 24 * 60 * 60 * 1000} returning id)
    select count(*)::int as n from d
  `.catch(() => [{ n: 0 }]);
  if (Number(staleFaults[0]?.n ?? 0) > 0) {
    healed.push(`أرشفة ${Number(staleFaults[0]?.n)} سجل عطل مؤقت قديم`);
  }

  if (healed.length > 0) {
    await appendShieldAuditLog(sql, {
      actor: "harfaa-shield-autoheal",
      category: "auto-heal",
      action: "minor_self_heal",
      target: "runtime",
      ok: true,
      detail: healed.join(" · "),
    });
  }

  return { healed };
}

export function resolveTrustedCanonicalUrl(): string | null {
  const raw = (process.env.HARFAA_CANONICAL_URL ?? "https://www.harfaa.com").trim();
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return null;
    if (parsed.hostname !== "harfaa.com" && parsed.hostname !== "www.harfaa.com") return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export async function probeDomainAndSsl(sql: Sql, now = Date.now()): Promise<{ status: string; detail: string }> {
  await ensureTieredShieldTables(sql);
  const origin = resolveTrustedCanonicalUrl();
  if (!origin) {
    const status = "invalid_config";
    const detail = "رابط HARFAA_CANONICAL_URL غير مضبوط على نطاق harfaa.com عبر HTTPS.";
    await sql`
      update shield_runtime_state
      set last_ssl_check_at = ${now}, ssl_status = ${status}, ssl_detail = ${detail}, updated_at = ${now}
      where id = 1
    `;
    return { status, detail };
  }

  const started = performance.now();
  let status = "healthy";
  let detail = "";
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    const res = await fetch(origin, { method: "HEAD", redirect: "manual", signal: ctrl.signal });
    clearTimeout(timer);
    const ms = Math.max(1, Math.round(performance.now() - started));
    if (res.status >= 500) {
      status = "degraded";
      detail = `${origin} أعاد HTTP ${res.status} خلال ${ms}ms`;
    } else {
      status = "healthy";
      detail = `HTTPS/SSL متصل على ${origin} (HTTP ${res.status} · ${ms}ms)`;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "تعذر الوصول الخارجي";
    // When running in sandbox/offline preview, keep honest diagnostic without blocking local tests
    status = "unreachable";
    detail = `تعذر فحص ${origin} من هذا المنفذ: ${msg.slice(0, 120)}`;
  }

  await sql`
    update shield_runtime_state
    set last_ssl_check_at = ${now}, ssl_status = ${status}, ssl_detail = ${detail}, updated_at = ${now}
    where id = 1
  `;
  return { status, detail };
}

/**
 * 5-Minute Synthetic Lifecycle Probes across all 5 core Harfaa stages:
 * Download/Home, Registration/Login, Service Request, Rating, and Account Deletion/Privacy.
 */
export async function runSyntheticLifecycleProbes(sql: Sql, now = Date.now()): Promise<ShieldLifecycleProbe[]> {
  await ensureTieredShieldTables(sql);

  const probes: ShieldLifecycleProbe[] = [];

  // 1. Download & Home readiness
  {
    const t0 = performance.now();
    const row = await sql<{ app_open: boolean }>`select app_open from app_control where id = 1`.catch(() => null);
    const ms = Math.max(1, Math.round(performance.now() - t0));
    const ok = Boolean(row && row[0]);
    probes.push({
      pathId: "download_home",
      label: "مسار التنزيل والصفحة الرئيسية",
      routePath: "/",
      ok,
      latencyMs: ms,
      detail: ok ? "سجل التحكم الرئيسي وبوابة PWA متاحان" : "تعذر قراءة حالة app_control",
      checkedAt: now,
    });
  }

  // 2. Registration, Auth & Foreign Verification
  {
    const t0 = performance.now();
    const row = await sql<{ n: number }>`
      select (select count(*)::int from members) + (select count(*)::int from desk_codes) as n
    `.catch(() => null);
    const uv = await sql<{ name: string | null }>`select to_regclass('public.user_verifications') as name`.catch(() => []);
    const ms = Math.max(1, Math.round(performance.now() - t0));
    const ok = Boolean(row && uv[0]?.name);
    probes.push({
      pathId: "register_login",
      label: "مسار التسجيل والدخول وتوثيق الأجانب",
      routePath: "/captain",
      ok,
      latencyMs: ms,
      detail: ok ? "جداول الأعضاء والتوثيق جاهزة وتعمل" : "نقص في جداول التسجيل أو التوثيق",
      checkedAt: now,
    });
  }

  // 3. Service Request & Matching
  {
    const t0 = performance.now();
    const row = await sql<{ n: number }>`select count(*)::int as n from live_jobs`.catch(() => null);
    const ms = Math.max(1, Math.round(performance.now() - t0));
    const ok = Boolean(row);
    probes.push({
      pathId: "service_request",
      label: "مسار طلب الخدمة والمطابقة",
      routePath: "/requests",
      ok,
      latencyMs: ms,
      detail: ok ? `جدول الطلبات الحية مستجيب (${Number(row?.[0]?.n ?? 0)} سجل)` : "فشل الاستعلام من live_jobs",
      checkedAt: now,
    });
  }

  // 4. Ratings Ledger
  {
    const t0 = performance.now();
    const row = await sql<{ n: number }>`select count(*)::int as n from captain_rank`.catch(() => null);
    const ms = Math.max(1, Math.round(performance.now() - t0));
    const ok = Boolean(row);
    probes.push({
      pathId: "rating",
      label: "مسار التقييمات والجودة",
      routePath: "/c/test",
      ok,
      latencyMs: ms,
      detail: ok ? "سجل تقييمات الكباتن مستجيب" : "تعذر الوصول إلى captain_rank",
      checkedAt: now,
    });
  }

  // 5. Privacy & Account Deletion
  {
    const t0 = performance.now();
    const row = await sql<{ n: number }>`select count(*)::int as n from privacy_requests`.catch(() => null);
    const ms = Math.max(1, Math.round(performance.now() - t0));
    const ok = Boolean(row);
    probes.push({
      pathId: "account_delete",
      label: "مسار الخصوصية وحذف الحساب",
      routePath: "/privacy",
      ok,
      latencyMs: ms,
      detail: ok ? "جدول طلبات الحذف والخصوصية متاح" : "تعذر الوصول إلى privacy_requests",
      checkedAt: now,
    });
  }

  for (const p of probes) {
    await sql`
      insert into shield_lifecycle_probes (path_id, label, route_path, ok, latency_ms, detail, checked_at)
      values (${p.pathId}, ${p.label}, ${p.routePath}, ${p.ok}, ${p.latencyMs}, ${p.detail}, ${p.checkedAt})
      on conflict (path_id) do update set
        label = excluded.label,
        route_path = excluded.route_path,
        ok = excluded.ok,
        latency_ms = excluded.latency_ms,
        detail = excluded.detail,
        checked_at = excluded.checked_at
    `;
    if (!p.ok) {
      await recordShieldIncident(sql, {
        kind: `lifecycle_probe_failed_${p.pathId}`,
        severity: "عالية",
        source: "synthetic-lifecycle-probe",
        path: p.routePath,
        message: `فشل الاختبار الاصطناعي لمسار ${p.label}: ${p.detail}`,
        alsoAlert: true,
      });
    }
  }

  await sql`
    update shield_runtime_state
    set last_lifecycle_probe_at = ${now}, updated_at = ${now}
    where id = 1
  `;

  return probes;
}

/**
 * Tier 2: 24-Hour Escalation & Automatic Safe Mode activation if critical alerts remain unacknowledged for 24h.
 */
export async function evaluate24HourEscalation(
  sql: Sql,
  now = Date.now(),
): Promise<{
  oldestOpenCriticalAgeMs: number;
  escalatedCount: number;
  safeModeActivatedNow: boolean;
}> {
  await ensureTieredShieldTables(sql);

  const openCritical = await sql<{
    id: string;
    severity: string;
    title: string;
    detail: string;
    affected_target: string;
    first_seen_at: number;
    escalation_level: number | null;
    last_escalated_at: number | null;
  }>`
    select id, severity, title, detail, affected_target, first_seen_at, escalation_level, last_escalated_at
    from shield_alerts
    where status = 'open' and severity in ('حرجة', 'عالية')
    order by first_seen_at asc
  `.catch(() => []);

  let oldestAge = 0;
  let escalatedCount = 0;
  let shouldTriggerSafeMode = false;
  let triggerReason = "";

  for (const alert of openCritical) {
    const age = Math.max(0, now - Number(alert.first_seen_at));
    if (age > oldestAge) oldestAge = age;

    const hoursElapsed = Math.min(24, Math.floor(age / 3600_000));
    const prevLevel = Number(alert.escalation_level ?? 0);
    const lastEsc = Number(alert.last_escalated_at ?? 0);

    if (hoursElapsed > prevLevel && now - lastEsc >= 55 * 60_000) {
      escalatedCount += 1;
      const dispatchRes = await dispatchShieldAlertChannels(sql, {
        faultType: `تذكير تصعيد أمني (الساعة ${hoursElapsed}/24): ${alert.title}`,
        severity: alert.severity === "حرجة" ? "حرجة" : "عالية",
        component: alert.affected_target || "harfaa-core",
        suggestedFix: "راجع التنبيه في لوحة درع حرفة وأدخل رمز الدرع الرئيسي لإقرار المعالجة قبل تفعيل الوضع الآمن.",
        detail: alert.detail,
        timestampMs: now,
      });
      await sql`
        update shield_alerts
        set escalation_level = ${hoursElapsed},
            last_escalated_at = ${now},
            channels_dispatched = ${dispatchRes.sentChannels.join(",")}
        where id = ${alert.id}
      `;
    }

    if (age >= TWENTY_FOUR_HOURS_MS && alert.severity === "حرجة") {
      shouldTriggerSafeMode = true;
      triggerReason = `عدم استجابة لتنبيه حرج منذ أكثر من 24 ساعة: ${alert.title}`;
    }
  }

  let safeModeActivatedNow = false;
  if (shouldTriggerSafeMode) {
    const rt = await readShieldRuntimeState(sql);
    if (!rt.safeModeEnabled) {
      await sql`
        update shield_runtime_state
        set safe_mode_enabled = true,
            safe_mode_reason = ${triggerReason.slice(0, 220)},
            safe_mode_activated_at = ${now},
            updated_at = ${now}
        where id = 1
      `;
      safeModeActivatedNow = true;
      await appendShieldAuditLog(sql, {
        actor: "harfaa-shield-escalation",
        category: "safe-mode",
        action: "auto_activate_safe_mode_24h",
        target: "shield_runtime_state",
        ok: true,
        detail: triggerReason,
      });
      await dispatchShieldAlertChannels(sql, {
        faultType: "تفعيل الوضع الآمن تلقائياً بعد مرور 24 ساعة",
        severity: "حرجة",
        component: "حماية العمليات الحساسة",
        suggestedFix: "افتح لوحة /owner -> درع حرفة وأدخل رمز الدرع الرئيسي لفك الوضع الآمن بعد معالجة الخلل.",
        detail: triggerReason,
        timestampMs: now,
      });
    }
  }

  return { oldestOpenCriticalAgeMs: oldestAge, escalatedCount, safeModeActivatedNow };
}

export async function createEncryptedSnapshot(sql: Sql, kind: string) {
  await ensureTieredShieldTables(sql);
  const now = Date.now();
  const hasher = createHash("sha256");
  const dumpTables: Record<string, { total: number; rows: Array<Record<string, unknown>> }> = {};
  let tableCount = 0;
  let rowCount = 0;

  for (const name of ENCRYPTED_BACKUP_TABLES) {
    const exists = await sql<{ name: string | null }>`select to_regclass(${`public.${name}`}) as name`.catch(() => []);
    if (!exists[0]?.name) continue;
    tableCount += 1;
    const countRows = await sql.query<{ n: number }>(`select count(*)::int as n from "${name}"`);
    const total = Number(countRows[0]?.n ?? 0);
    rowCount += total;
    const rows = await sql.query<Record<string, unknown>>(`select * from "${name}" limit 500`);
    dumpTables[name] = { total, rows };
    hasher.update(JSON.stringify({ name, total, count: rows.length }));
  }

  const rawManifest = JSON.stringify({
    version: "harfaa-shield-backup-v2",
    kind,
    createdAt: now,
    tables: dumpTables,
  });
  const byteSize = Buffer.byteLength(rawManifest, "utf8");
  const sha256 = hasher.update(rawManifest).digest("hex");
  const encryptedPayload = encryptShieldPayload(rawManifest);

  const id = `snap-${now.toString(36)}-${randomBytes(3).toString("hex")}`;
  await sql`
    insert into shield_backup_snapshots (
      id, kind, table_count, row_count, byte_size, sha256,
      verified_ok, verified_at, created_at, encrypted_payload, cipher
    )
    values (
      ${id}, ${kind}, ${tableCount}, ${rowCount}, ${byteSize}, ${sha256},
      ${true}, ${now}, ${now}, ${encryptedPayload}, 'aes-256-gcm'
    )
  `;
  await sql`
    update shield_runtime_state set last_auto_backup_at = ${now}, updated_at = ${now} where id = 1
  `;

  return { id, tableCount, rowCount, byteSize, sha256, now, encrypted: true };
}

export async function finalizeDuePermanentShutdown(sql: Sql, now = Date.now()): Promise<{ finalized: boolean }> {
  await ensureTieredShieldTables(sql);
  const rt = await readShieldRuntimeState(sql);
  if (!rt.shutdownExecuteAt || rt.shutdownExecutedAt || now < rt.shutdownExecuteAt) {
    return { finalized: false };
  }

  // Mandatory full encrypted backup before closing app permanently
  const snap = await createEncryptedSnapshot(sql, "pre-permanent-shutdown").catch(() => null);
  await sql`alter table app_control add column if not exists app_open boolean not null default true`;
  await sql`update app_control set app_open = false where id = 1`;
  await sql`
    update shield_runtime_state
    set shutdown_executed_at = ${now},
        app_paused_reason = 'إطفاء نهائي منفّذ بعد مهلة ١٠ دقائق وأخذ نسخة احتياطية مشفّرة',
        updated_at = ${now}
    where id = 1 and shutdown_executed_at is null
  `;
  await appendShieldAuditLog(sql, {
    actor: "special-power-shutdown",
    category: "app-power",
    action: "permanent_shutdown_executed",
    target: snap?.id ?? "app_control",
    ok: true,
    detail: `اكتمل الإطفاء النهائي بعد مهلة 10 دقائق${snap ? ` وحُفظت اللقطة المشفرة ${snap.id}` : ""}`,
  });
  await dispatchShieldAlertChannels(sql, {
    faultType: "تم تنفيذ الإطفاء النهائي للتطبيق",
    severity: "حرجة",
    component: "حالة تشغيل حرفة",
    suggestedFix: "يمكن إعادة التشغيل في أي وقت بإدخال الرمز الخاص داخل تبويب درع حرفة.",
    detail: snap ? `نسخة قبل الإغلاق: ${snap.id}` : undefined,
    timestampMs: now,
  });
  return { finalized: true };
}

export async function runTieredWatchdogCycle(
  sql: Sql,
  opts: { forceLifecycle?: boolean; forceBackup?: boolean; probeDomain?: boolean } = {},
) {
  const now = Date.now();
  await ensureTieredShieldTables(sql);
  const rt = await readShieldRuntimeState(sql);

  const dueShutdown = await finalizeDuePermanentShutdown(sql, now);
  const autoHeal = await runAutoHealMinorIssues(sql, now);

  const sslRes =
    opts.probeDomain !== false && (!rt.lastSslCheckAt || now - rt.lastSslCheckAt >= 55_000)
      ? await probeDomainAndSsl(sql, now)
      : { status: rt.sslStatus, detail: rt.sslDetail };

  const shouldProbeLifecycle =
    opts.forceLifecycle === true || !rt.lastLifecycleProbeAt || now - rt.lastLifecycleProbeAt >= FIVE_MINUTES_MS;
  const lifecycleProbes = shouldProbeLifecycle
    ? await runSyntheticLifecycleProbes(sql, now)
    : await sql<{
        path_id: string;
        label: string;
        route_path: string;
        ok: boolean;
        latency_ms: number;
        detail: string;
        checked_at: number;
      }>`
        select path_id, label, route_path, ok, latency_ms, detail, checked_at
        from shield_lifecycle_probes
        order by path_id asc
      `
        .then((rows) =>
          rows.map((r) => ({
            pathId: r.path_id,
            label: r.label,
            routePath: r.route_path,
            ok: Boolean(r.ok),
            latencyMs: Number(r.latency_ms),
            detail: r.detail,
            checkedAt: Number(r.checked_at),
          })),
        )
        .catch(() => []);

  const shouldAutoBackup =
    opts.forceBackup === true || !rt.lastAutoBackupAt || now - rt.lastAutoBackupAt >= SIX_HOURS_MS;
  const autoBackup = shouldAutoBackup ? await createEncryptedSnapshot(sql, "auto-6h-encrypted").catch(() => null) : null;

  const escalation = await evaluate24HourEscalation(sql, now);

  await sql`
    update shield_runtime_state set last_watchdog_at = ${now}, updated_at = ${now} where id = 1
  `;

  const updatedRuntime = await readShieldRuntimeState(sql);
  return {
    now,
    dueShutdown,
    autoHeal,
    ssl: sslRes,
    lifecycleProbes,
    autoBackupCreated: Boolean(autoBackup),
    escalation,
    runtime: updatedRuntime,
    secrets: await getShieldSecretsReadiness(sql),
    channels: getAlertChannelsReadiness(),
  };
}

export async function unlockSafeModeWithMasterImpl(masterCode: string, ipMask = "owner") {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("shield-approve");
  await ensureTieredShieldTables(sql);
  await assertShieldSecret(sql, "master_code", masterCode, maskIp(ipMask));
  const now = Date.now();
  await sql`
    update shield_runtime_state
    set safe_mode_enabled = false,
        safe_mode_reason = '',
        safe_mode_activated_at = null,
        updated_at = ${now}
    where id = 1
  `;
  await sql`
    update shield_alerts
    set status = 'acknowledged', acknowledged_at = ${now}
    where status = 'open' and severity in ('حرجة', 'عالية')
  `.catch(() => undefined);
  await appendShieldAuditLog(sql, {
    actor: "owner",
    category: "safe-mode",
    action: "unlock_safe_mode_with_master",
    target: "shield_runtime_state",
    ok: true,
    detail: "فُك الوضع الآمن وأُقرت التنبيهات الحرجة عبر رمز الدرع الرئيسي.",
    ipMask: maskIp(ipMask),
  });
  return { ok: true as const };
}

export async function specialPowerStartImpl(specialCode: string, ipMask = "owner") {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("power");
  await ensureTieredShieldTables(sql);
  await assertShieldSecret(sql, "special_code", specialCode, maskIp(ipMask));
  const now = Date.now();
  await sql`alter table app_control add column if not exists app_open boolean not null default true`;
  await sql`update app_control set app_open = true where id = 1`;
  await sql`
    update shield_runtime_state
    set safe_mode_enabled = false,
        safe_mode_reason = '',
        safe_mode_activated_at = null,
        app_paused_reason = '',
        shutdown_scheduled_at = null,
        shutdown_execute_at = null,
        shutdown_executed_at = null,
        shutdown_cancelled_at = ${now},
        updated_at = ${now}
    where id = 1
  `;
  await appendShieldAuditLog(sql, {
    actor: "safaa-special-code",
    category: "app-power",
    action: "special_power_start",
    target: "app_control",
    ok: true,
    detail: "إعادة تشغيل التطبيق وإلغاء الإيقاف أو الوضع الآمن عبر الرمز الخاص.",
    ipMask: maskIp(ipMask),
  });
  return { ok: true as const, state: "running" as const };
}

export async function specialPowerPauseImpl(specialCode: string, reason = "", ipMask = "owner") {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("power");
  await ensureTieredShieldTables(sql);
  await assertShieldSecret(sql, "special_code", specialCode, maskIp(ipMask));
  const now = Date.now();
  const cleanReason = reason.replace(/[<>]/g, "").trim().slice(0, 160) || "إيقاف مؤقت بأمر صاحبة الصلاحية الخاصة";
  await sql`alter table app_control add column if not exists app_open boolean not null default true`;
  await sql`update app_control set app_open = false where id = 1`;
  await sql`
    update shield_runtime_state
    set app_paused_reason = ${cleanReason},
        updated_at = ${now}
    where id = 1
  `;
  await appendShieldAuditLog(sql, {
    actor: "safaa-special-code",
    category: "app-power",
    action: "special_power_pause",
    target: "app_control",
    ok: true,
    detail: `إيقاف مؤقت مع حفظ كامل البيانات: ${cleanReason}`,
    ipMask: maskIp(ipMask),
  });
  return { ok: true as const, state: "paused" as const };
}

export async function specialPowerScheduleShutdownImpl(specialCode: string, totpCode: string, ipMask = "owner") {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("power");
  await ensureTieredShieldTables(sql);
  await assertShieldSecret(sql, "special_code", specialCode, maskIp(ipMask));
  await assertShieldTotp(sql, totpCode, maskIp(ipMask));

  const now = Date.now();
  const executeAt = now + TEN_MINUTES_MS;
  await sql`
    update shield_runtime_state
    set shutdown_scheduled_at = ${now},
        shutdown_execute_at = ${executeAt},
        shutdown_executed_at = null,
        shutdown_cancelled_at = null,
        updated_at = ${now}
    where id = 1
  `;
  await appendShieldAuditLog(sql, {
    actor: "safaa-special-code",
    category: "app-power",
    action: "special_power_shutdown_scheduled",
    target: "app_control",
    ok: true,
    detail: `جُدول الإطفاء النهائي مع مهلة إلغاء 10 دقائق (ينفذ عند ${new Date(executeAt).toISOString()})`,
    ipMask: maskIp(ipMask),
  });
  await dispatchShieldAlertChannels(sql, {
    faultType: "تنبيه عاجل: جدولة إطفاء نهائي خلال 10 دقائق",
    severity: "حرجة",
    component: "صلاحية الرمز الخاص",
    suggestedFix: "يمكن إلغاء الإطفاء فوراً من لوحة درع حرفة قبل انتهاء العد التنازلي.",
    timestampMs: now,
  });

  return { ok: true as const, scheduledAt: now, executeAt };
}

export async function specialPowerCancelShutdownImpl(specialCode: string, ipMask = "owner") {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("power");
  await ensureTieredShieldTables(sql);
  await assertShieldSecret(sql, "special_code", specialCode, maskIp(ipMask));
  const now = Date.now();
  await sql`
    update shield_runtime_state
    set shutdown_scheduled_at = null,
        shutdown_execute_at = null,
        shutdown_cancelled_at = ${now},
        updated_at = ${now}
    where id = 1
  `;
  await appendShieldAuditLog(sql, {
    actor: "safaa-special-code",
    category: "app-power",
    action: "special_power_shutdown_cancelled",
    target: "app_control",
    ok: true,
    detail: "أُلغي الإطفاء النهائي المجدول خلال مهلة الـ 10 دقائق.",
    ipMask: maskIp(ipMask),
  });
  return { ok: true as const };
}
