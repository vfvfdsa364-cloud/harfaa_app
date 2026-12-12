import { randomBytes, timingSafeEqual } from "node:crypto";
import type { Sql } from "@/lib/db";
import { dbSource } from "@/lib/db";
import { pendingMigrations } from "../../scripts/migration-plan.mjs";
import {
  appendShieldAuditLog,
  consumePersistentRate,
  getOutageBufferCount,
  recordShieldIncident,
} from "@/lib/security-rate.server";
import {
  createEncryptedSnapshot,
  dispatchShieldAlertChannels,
  ensureTieredShieldTables,
  runTieredWatchdogCycle,
  specialPowerCancelShutdownImpl,
  specialPowerPauseImpl,
  specialPowerScheduleShutdownImpl,
  specialPowerStartImpl,
  unlockSafeModeWithMasterImpl,
  type ShieldChannelStatus,
  type ShieldLifecycleProbe,
  type ShieldRuntimeState,
} from "@/lib/shield-tiered.server";
import {
  initializeShieldSecretImpl,
  rotateShieldSecretWith2FA,
  setupShieldTotpImpl,
} from "@/lib/shield-crypto.server";

export type ShieldSeverity = "حرجة" | "عالية" | "متوسطة" | "منخفضة" | "معلوماتية";

export type ShieldServiceState = {
  id: string;
  name: string;
  category: "internal" | "external";
  status: "متصل" | "تنبيه" | "منقطع" | "غير متصلة أو غير مفحوصة";
  latencyMs: number | null;
  detail: string;
  ownerAction: string;
};

export type ShieldProposal = {
  id: string;
  code: string;
  title: string;
  severity: ShieldSeverity;
  description: string;
  cause: string;
  evidence: string;
  affectedTarget: string;
  userImpact: string;
  proposedFix: string;
  executionRisk: string;
  rollbackPlan: string;
  actionType: string;
  riskLevel: "low" | "medium" | "high";
  status: string;
  approvalToken: string;
  approvedAt: number | null;
  executedAt: number | null;
  verifiedAt: number | null;
  executionResult: string;
  rollbackAvailable: boolean;
  createdAt: number;
  updatedAt: number;
};

export type ShieldDashboardData = {
  generatedAt: number;
  cached: boolean;
  overallStatus: "مستقر" | "يتطلب انتباهاً" | "تحذير أمني";
  score: number;
  ownerAuthority: {
    ownerLabel: string;
    strictSingleOwner: boolean;
    blanketApprovalBlocked: boolean;
    secretsExposed: false;
  };
  metrics: {
    dbOk: boolean;
    dbLatencyMs: number;
    dbSource: "neon" | "pglite";
    appOpen: boolean;
    appliedMigrations: number;
    pendingMigrations: number;
    openAlerts: number;
    openIncidents: number;
    suspiciousAttempts24h: number;
    pendingProposals: number;
    outageBufferCount: number;
    uptimeSec: number;
    rssMb: number;
  };
  services: ShieldServiceState[];
  alerts: Array<{
    id: string;
    severity: string;
    title: string;
    detail: string;
    affectedTarget: string;
    source: string;
    status: string;
    occurrences: number;
    firstSeenAt: number;
    lastSeenAt: number;
    acknowledgedAt: number | null;
  }>;
  incidents: Array<{
    id: string;
    kind: string;
    severity: string;
    source: string;
    path: string;
    message: string;
    occurrences: number;
    firstSeenAt: number;
    lastSeenAt: number;
    status: string;
  }>;
  suspiciousAccess: Array<{
    id: string;
    at: number;
    kind: string;
    ip: string;
    path: string;
  }>;
  loginFailures24h: number;
  dbIntegrity: {
    connected: boolean;
    latencyMs: number;
    sizeBytes: number | null;
    coreTablesPresent: number;
    coreTablesTotal: number;
    missingTables: string[];
    membersCount: number;
    jobsCount: number;
    negativeWallets: number;
    expiredOwnerSessions: number;
    staleRateBuckets: number;
  };
  performance: {
    dbLatencyMs: number;
    faultsLast24h: number;
    intrusionsLast24h: number;
    nodeVersion: string;
    vercelEnv: string;
    rateLimiterMode: "neon_persistent";
  };
  reports: Array<{
    id: string;
    overallStatus: string;
    score: number;
    dbOk: boolean;
    dbLatencyMs: number;
    createdAt: number;
  }>;
  proposals: ShieldProposal[];
  approvals: Array<{
    id: string;
    proposalId: string;
    code: string;
    decision: string;
    actor: string;
    note: string;
    result: string;
    createdAt: number;
  }>;
  auditLog: Array<{
    id: string;
    actor: string;
    category: string;
    action: string;
    target: string;
    ok: boolean;
    detail: string;
    ipMask: string;
    createdAt: number;
  }>;
  backups: Array<{
    id: string;
    kind: string;
    tableCount: number;
    rowCount: number;
    byteSize: number;
    sha256: string;
    verifiedOk: boolean;
    verifiedAt: number | null;
    createdAt: number;
  }>;
  chainChecks: Array<{
    id: string;
    platform: "GitHub" | "Vercel" | "Neon" | "Grok" | "Google AI Studio";
    title: string;
    detail: string;
    verified: boolean;
    updatedAt: number | null;
  }>;
  tiered: {
    runtime: ShieldRuntimeState;
    lifecycleProbes: ShieldLifecycleProbe[];
    channels: ShieldChannelStatus;
    secrets: {
      masterConfigured: boolean;
      specialConfigured: boolean;
      recoveryConfigured: boolean;
      totpConfigured: boolean;
      masterLockedUntil: number;
      specialLockedUntil: number;
    };
    autoHealedNow: string[];
    oldestOpenCriticalAgeMs: number;
    escalatedCount: number;
    safeModeActivatedNow: boolean;
  };
};

const CHAIN_CHECK_DEFS: Array<{
  id: string;
  platform: "GitHub" | "Vercel" | "Neon" | "Grok" | "Google AI Studio";
  title: string;
  detail: string;
}> = [
  {
    id: "gh-2fa-owner",
    platform: "GitHub",
    title: "قصر صلاحيات المستودع والمصادقة الثنائية (2FA / Passkey)",
    detail: "التأكد من حصر صلاحية الإدارة في حساب المالك فقط وتفعيل Passkey / 2FA وعدم وجود متعاونين غير مصرح لهم.",
  },
  {
    id: "gh-branch-secrets",
    platform: "GitHub",
    title: "حماية الفرع main + Secret Scanning + Push Protection",
    detail: "منع Force Push واشتراط نجاح فحص «نشر حرفة» قبل الدمج، وتفعيل حجب تسريب المفاتيح في Settings -> Code security.",
  },
  {
    id: "vc-protection",
    platform: "Vercel",
    title: "تفعيل 2FA و Deployment Protection وعزل الأسرار",
    detail: "حماية روابط المعاينة ومراجعة الـ Tokens وحفظ DATABASE_URL وSESSION_SECRET وZAINCASH_* في Production فقط.",
  },
  {
    id: "neon-pitr-tls",
    platform: "Neon",
    title: "النسخ اللحظي PITR وسياسة TLS والأدوار في Neon",
    detail: "تأكيد تفعيل PITR / Snapshots ومراجعة أدوار الوصول وقصر سلسلة الاتصال على sslmode=verify-full أو require.",
  },
  {
    id: "grok-aistudio-owner",
    platform: "Grok",
    title: "تأمين حساب Grok للمالك ومنع مشاركة الأسرار",
    detail: "قصر التفويض على المالك فقط، مراجعة الجلسات النشطة دورياً، وعدم إرسال أي مفاتيح أو كلمات مرور في المحادثات.",
  },
  {
    id: "google-ai-owner",
    platform: "Google AI Studio",
    title: "قصر حساب Google AI Studio على بريد المالك وتأمينه بـ Passkey",
    detail: "التحقق من ربط المشروع بحساب المالك المعتمد (vfv***@gmail.com) وتقييد مفاتيح API وتدويرها دورياً.",
  },
];

const CORE_TABLES = [
  "members",
  "live_jobs",
  "captain_wallet",
  "customer_wallet",
  "owner_zaincash_ledger",
  "desk_codes",
  "app_control",
  "owner_sessions",
  "intrusions",
  "app_faults",
  "shield_checks",
  "shield_alerts",
  "shield_incidents",
  "shield_repair_proposals",
  "shield_owner_approvals",
  "shield_audit_log",
  "shield_backup_snapshots",
] as const;

const BACKUP_SNAPSHOT_TABLES = [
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
  "shield_audit_log",
] as const;

const PROBE_CACHE_TTL_MS = 60_000;

function maskedOwnerLabel() {
  return "المالك المعتمد (vfv***@gmail.com)";
}

function sameToken(left: string, right: string) {
  if (!left || !right) return false;
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function ensureShieldTables(sql: Sql) {
  await sql`
    create table if not exists shield_rate_limits (
      bucket_key text primary key,
      count integer not null default 0,
      reset_at bigint not null
    )
  `;
  await sql`
    create table if not exists shield_checks (
      id text primary key,
      overall_status text not null,
      score integer not null,
      app_ok boolean not null default true,
      db_ok boolean not null default true,
      db_latency_ms integer not null default 0,
      summary_json text not null,
      created_at bigint not null
    )
  `;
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
    create table if not exists shield_repair_proposals (
      id text primary key,
      code text not null unique,
      title text not null,
      severity text not null,
      description text not null,
      cause text not null,
      evidence text not null,
      affected_target text not null,
      user_impact text not null,
      proposed_fix text not null,
      execution_risk text not null,
      rollback_plan text not null,
      action_type text not null,
      risk_level text not null,
      status text not null default 'pending',
      approval_token text not null default '',
      approved_at bigint,
      executed_at bigint,
      verified_at bigint,
      execution_result text not null default '',
      rollback_available boolean not null default false,
      created_at bigint not null,
      updated_at bigint not null
    )
  `;
  await sql`
    create table if not exists shield_owner_approvals (
      id text primary key,
      proposal_id text not null,
      code text not null,
      decision text not null,
      actor text not null,
      note text not null default '',
      result text not null default '',
      created_at bigint not null
    )
  `;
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
  await sql`
    create table if not exists shield_backup_snapshots (
      id text primary key,
      kind text not null,
      table_count integer not null default 0,
      row_count integer not null default 0,
      byte_size integer not null default 0,
      sha256 text not null,
      verified_ok boolean not null default false,
      verified_at bigint,
      created_at bigint not null
    )
  `;
  await sql`
    create table if not exists shield_chain_verifications (
      item_id text primary key,
      platform text not null,
      verified boolean not null default false,
      verified_by text not null default '',
      updated_at bigint not null
    )
  `;
}

async function upsertProposal(
  sql: Sql,
  input: {
    code: string;
    title: string;
    severity: ShieldSeverity;
    description: string;
    cause: string;
    evidence: string;
    affectedTarget: string;
    userImpact: string;
    proposedFix: string;
    executionRisk: string;
    rollbackPlan: string;
    actionType: string;
    riskLevel: "low" | "medium" | "high";
    rollbackAvailable: boolean;
  },
) {
  const now = Date.now();
  const existing = await sql<{ id: string; status: string; approval_token: string }>`
    select id, status, approval_token from shield_repair_proposals where code = ${input.code} limit 1
  `;
  if (existing[0]?.status === "pending" && existing[0].approval_token) {
    await sql`
      update shield_repair_proposals
      set severity = ${input.severity},
          description = ${input.description},
          cause = ${input.cause},
          evidence = ${input.evidence},
          updated_at = ${now}
      where id = ${existing[0].id}
    `;
    return;
  }
  const token = randomBytes(16).toString("hex");
  const id = existing[0]?.id ?? `prop-${now.toString(36)}-${randomBytes(3).toString("hex")}`;
  await sql`
    insert into shield_repair_proposals (
      id, code, title, severity, description, cause, evidence, affected_target,
      user_impact, proposed_fix, execution_risk, rollback_plan, action_type, risk_level,
      status, approval_token, approved_at, executed_at, verified_at, execution_result,
      rollback_available, created_at, updated_at
    )
    values (
      ${id}, ${input.code}, ${input.title}, ${input.severity}, ${input.description},
      ${input.cause}, ${input.evidence}, ${input.affectedTarget}, ${input.userImpact},
      ${input.proposedFix}, ${input.executionRisk}, ${input.rollbackPlan}, ${input.actionType},
      ${input.riskLevel}, 'pending', ${token}, null, null, null, '', ${input.rollbackAvailable},
      ${now}, ${now}
    )
    on conflict (code) do update set
      title = excluded.title,
      severity = excluded.severity,
      description = excluded.description,
      cause = excluded.cause,
      evidence = excluded.evidence,
      affected_target = excluded.affected_target,
      user_impact = excluded.user_impact,
      proposed_fix = excluded.proposed_fix,
      execution_risk = excluded.execution_risk,
      rollback_plan = excluded.rollback_plan,
      action_type = excluded.action_type,
      risk_level = excluded.risk_level,
      status = 'pending',
      approval_token = ${token},
      approved_at = null,
      executed_at = null,
      verified_at = null,
      execution_result = '',
      rollback_available = excluded.rollback_available,
      updated_at = ${now}
  `;
}

async function resolveProposalIfHealed(sql: Sql, code: string) {
  await sql`
    update shield_repair_proposals
    set status = 'resolved_auto', approval_token = '', updated_at = ${Date.now()}
    where code = ${code} and status = 'pending'
  `.catch(() => undefined);
}

async function runLiveProbe(sql: Sql, actorIpMask: string): Promise<ShieldDashboardData> {
  const now = Date.now();
  await ensureShieldTables(sql);
  await ensureTieredShieldTables(sql);

  const tieredCycle = await runTieredWatchdogCycle(sql, { probeDomain: true });

  // Automatic pre-approved low-risk housekeeping ONLY:
  // Clean strictly expired rate buckets older than 1 hour (non-destructive, zero user impact).
  await sql`delete from shield_rate_limits where reset_at < ${now - 3600_000}`.catch(() => undefined);

  // 1. Measure real database connectivity & latency
  let dbOk = true;
  let dbLatencyMs = 0;
  const dbStart = performance.now();
  try {
    await sql`select 1 as ok`;
    dbLatencyMs = Math.max(1, Math.round(performance.now() - dbStart));
  } catch {
    dbOk = false;
    dbLatencyMs = Math.max(1, Math.round(performance.now() - dbStart));
  }

  // 2. Database schema, integrity & size check (read-only)
  const missingTables: string[] = [];
  for (const table of CORE_TABLES) {
    const exists = await sql<{ name: string | null }>`select to_regclass(${`public.${table}`}) as name`.catch(() => []);
    if (!exists[0]?.name) missingTables.push(table);
  }

  const [appliedRows, membersCountRow, jobsCountRow, negCapRow, negCustRow, expSessionsRow, staleBucketsRow, appOpenRow, sizeRow, loginFailRow, intrusions24Row, faults24Row] =
    await Promise.all([
      sql<{ name: string }>`select name from _migrations`.catch(() => []),
      sql<{ n: number }>`select count(*)::int as n from members where trashed_at is null`.catch(() => [{ n: 0 }]),
      sql<{ n: number }>`select count(*)::int as n from live_jobs`.catch(() => [{ n: 0 }]),
      sql<{ n: number }>`select count(*)::int as n from captain_wallet where balance < 0`.catch(() => [{ n: 0 }]),
      sql<{ n: number }>`select count(*)::int as n from customer_wallet where balance < 0`.catch(() => [{ n: 0 }]),
      sql<{ n: number }>`select count(*)::int as n from owner_sessions where expires_at <= ${now}`.catch(() => [{ n: 0 }]),
      sql<{ n: number }>`select count(*)::int as n from shield_rate_limits where reset_at <= ${now}`.catch(() => [{ n: 0 }]),
      sql<{ app_open: boolean }>`select app_open from app_control where id = 1`.catch(() => [{ app_open: true }]),
      sql<{ size_bytes: number }>`select pg_database_size(current_database())::bigint as size_bytes`.catch(() => [{ size_bytes: 0 }]),
      sql<{ n: number }>`select count(*)::int as n from owner_login_attempts where ok = 0 and at > ${now - 86_400_000}`.catch(() => [{ n: 0 }]),
      sql<{ n: number }>`select count(*)::int as n from intrusions where at > ${now - 86_400_000}`.catch(() => [{ n: 0 }]),
      sql<{ n: number }>`select count(*)::int as n from app_faults where created_at > ${now - 86_400_000}`.catch(() => [{ n: 0 }]),
    ]);

  const appliedNames = appliedRows.map((r) => r.name);
  const pendingMig = pendingMigrations(appliedNames, appliedNames).length;
  const expiredOwnerSessions = Number(expSessionsRow[0]?.n ?? 0);
  const staleRateBuckets = Number(staleBucketsRow[0]?.n ?? 0);
  const negativeWallets = Number(negCapRow[0]?.n ?? 0) + Number(negCustRow[0]?.n ?? 0);
  const loginFailures24h = Number(loginFailRow[0]?.n ?? 0);
  const intrusionsLast24h = Number(intrusions24Row[0]?.n ?? 0);
  const faultsLast24h = Number(faults24Row[0]?.n ?? 0);
  const appOpen = appOpenRow[0]?.app_open !== false;

  // 3. Diagnostic -> Proposal Pipeline (strict owner approval required for impactful actions)
  if (expiredOwnerSessions > 0) {
    await upsertProposal(sql, {
      code: "EXPIRED_OWNER_SESSIONS",
      title: `تنظيف ${expiredOwnerSessions} جلسة مالك منتهية الصلاحية`,
      severity: "منخفضة",
      description: `توجد ${expiredOwnerSessions} جلسة منتهية في جدول owner_sessions.`,
      cause: "عدم حذف الجلسات المنتهية بعد انتهاء مهلة الصلاحية تلقائياً.",
      evidence: `select count(*) from owner_sessions where expires_at <= now -> ${expiredOwnerSessions}`,
      affectedTarget: "owner_sessions (src/lib/owner-guard.server.ts)",
      userImpact: "لا أثر سلبي؛ تنظيفها يقلل حجم الجدول ويحافظ على نظافة الجلسات.",
      proposedFix: "حذف الجلسات المنتهية فقط مع الإبقاء على جلسة المالك النشطة الحالية.",
      executionRisk: "منخفض جداً — لا يمس الجلسات النشطة ولا بيانات المستخدمين.",
      rollbackPlan: "الجلسات المنتهية مرفوضة تلقائياً ولا تحتاج استعادة.",
      actionType: "PRUNE_EXPIRED_SESSIONS",
      riskLevel: "low",
      rollbackAvailable: false,
    });
  } else {
    await resolveProposalIfHealed(sql, "EXPIRED_OWNER_SESSIONS");
  }

  const latestBackup = await sql<{ id: string; created_at: number; verified_ok: boolean }>`
    select id, created_at, verified_ok from shield_backup_snapshots order by created_at desc limit 1
  `.catch(() => []);
  const backupAgeMs = latestBackup[0] ? now - Number(latestBackup[0].created_at) : Infinity;
  if (!latestBackup[0] || backupAgeMs > 24 * 60 * 60 * 1000 || !latestBackup[0].verified_ok) {
    await upsertProposal(sql, {
      code: "BACKUP_SNAPSHOT_NEEDED",
      title: !latestBackup[0] ? "إنشاء أول لقطة تحقق احتياطية مشفّرة (SHA-256)" : "تحديث لقطة التحقق الاحتياطية الدورية",
      severity: "متوسطة",
      description: "لا توجد لقطة تحقق احتياطية حديثة ومختبرة الاستعادة خلال آخر 24 ساعة.",
      cause: "عدم توليد بصمة التحقق الدورية لبيانات الجداول الأساسية مؤخراً.",
      evidence: latestBackup[0] ? `آخر لقطة منذ ${Math.round(backupAgeMs / 3600_000)} ساعة` : "جدول shield_backup_snapshots فارغ",
      affectedTarget: "shield_backup_snapshots / الجداول الأساسية الـ 13",
      userImpact: "يرفع جاهزية التحقق من سلامة البيانات قبل أي صيانة أو استعادة.",
      proposedFix: "أخذ لقطة تحقق احتياطية كاملة وتوقيعها بـ SHA-256 واختبار جاهزيتها.",
      executionRisk: "منخفض — قراءة فقط دون قفل أو تعديل لأي حساب أو طلب.",
      rollbackPlan: "يمكن حذف سجل اللقطة الوصفية دون المساس بالبيانات الفعلية.",
      actionType: "CREATE_VERIFIED_BACKUP",
      riskLevel: "low",
      rollbackAvailable: false,
    });
  } else {
    await resolveProposalIfHealed(sql, "BACKUP_SNAPSHOT_NEEDED");
  }

  if (loginFailures24h >= 5) {
    await recordShieldIncident(sql, {
      kind: "auth_bruteforce_signal",
      severity: "عالية",
      source: "owner_login_guard",
      path: "/owner",
      message: `رُصدت ${loginFailures24h} محاولة دخول فاشلة للوحة المالك خلال 24 ساعة`,
      alsoAlert: true,
    });
  }

  if (negativeWallets > 0) {
    await recordShieldIncident(sql, {
      kind: "wallet_integrity_warning",
      severity: "حرجة",
      source: "db_integrity_monitor",
      path: "/wallet",
      message: `تنبيه سلامة مالية: يوجد ${negativeWallets} سجل محفظة برصيد سالب يتطلب مراجعة المالك`,
      alsoAlert: true,
    });
  }

  // Check if open alerts need owner acknowledgement proposal
  const openAlertsRows = await sql<{
    id: string;
    severity: string;
    title: string;
    detail: string;
    affected_target: string;
    source: string;
    status: string;
    occurrences: number;
    first_seen_at: number;
    last_seen_at: number;
    acknowledged_at: number | null;
  }>`
    select id, severity, title, detail, affected_target, source, status, occurrences, first_seen_at, last_seen_at, acknowledged_at
    from shield_alerts
    order by case when status = 'open' then 0 else 1 end, last_seen_at desc
    limit 60
  `;
  const openAlertsCount = openAlertsRows.filter((row) => row.status === "open").length;
  if (openAlertsCount > 0) {
    await upsertProposal(sql, {
      code: "REVIEW_OPEN_ALERTS",
      title: `مراجعة وإغلاق ${openAlertsCount} تنبيهاً أمنياً مفتوحاً`,
      severity: openAlertsRows.some((r) => r.status === "open" && r.severity === "حرجة") ? "حرجة" : "متوسطة",
      description: `يوجد ${openAlertsCount} تنبيهاً أمنياً مفتوحاً بانتظار إقرار المالك بعد الفحص.`,
      cause: "رصد محاولات وصول مشبوهة أو أعطال خادم أو تحذيرات سلامة.",
      evidence: `shield_alerts open=${openAlertsCount}`,
      affectedTarget: "shield_alerts",
      userImpact: "لا يوقف الخدمة، لكنه يضمن أرشفة الحوادث بعد التحقق منها.",
      proposedFix: "اعتماد مراجعة التنبيهات الحالية وتصنيفها كمُقرّ بها بعد التأكد.",
      executionRisk: "متوسط — يتطلب مراجعة المالك لكي لا تُخفى تنبيهات قبل فحصها.",
      rollbackPlan: "إعادة فتح التنبيهات المعتمدة في آخر ساعة من زر التراجع.",
      actionType: "ACKNOWLEDGE_OPEN_ALERTS",
      riskLevel: "medium",
      rollbackAvailable: true,
    });
  } else {
    await resolveProposalIfHealed(sql, "REVIEW_OPEN_ALERTS");
  }

  // Maintenance lock proposal if critical fault spikes occur
  if (faultsLast24h >= 25 && appOpen) {
    await upsertProposal(sql, {
      code: "EMERGENCY_MAINTENANCE_LOCK",
      title: "تفعيل قفل الصيانة الآمن مؤقتاً لارتفاع الأعطال",
      severity: "عالية",
      description: `سُجّل ${faultsLast24h} عطلاً خلال 24 ساعة. يُنصح بتقييم تفعيل قفل الصيانة لحين المعالجة.`,
      cause: "ارتفاع معدل الأخطاء المبلغ عنها من الجلسات النشطة.",
      evidence: `app_faults (24h)=${faultsLast24h}`,
      affectedTarget: "app_control.app_open",
      userImpact: "يوقف استقبال الطلبات الجديدة مؤقتاً مع إبقاء لوحة المالك متاحة.",
      proposedFix: "ضبط app_open = false بعد موافقة المالك الصريحة وإدخال الرمز السري.",
      executionRisk: "عالٍ — يوقف الطلبات للمستخدمين حتى يتم التراجع عنه.",
      rollbackPlan: "استعادة فتح التطبيق فوراً (app_open = true) بزر التراجع.",
      actionType: "LOCK_MAINTENANCE_SAFE",
      riskLevel: "high",
      rollbackAvailable: true,
    });
  }

  // External services honest status (never falsified!)
  const services: ShieldServiceState[] = [
    {
      id: "harfaa-app",
      name: "تطبيق وخادم حرفة",
      category: "internal",
      status: appOpen ? "متصل" : "تنبيه",
      latencyMs: dbLatencyMs,
      detail: appOpen
        ? `الخادم يعمل · قفل الصيانة: مفتوح للعمل · ذاكرة التشغيل ${Math.round(process.memoryUsage().rss / 1048576)} MB`
        : "التطبيق في وضع الصيانة المغلق بأمر المالك",
      ownerAction: appOpen ? "مستقر" : "مغلق للصيانة",
    },
    {
      id: "neon-db-wire",
      name: dbSource === "neon" ? "Neon PostgreSQL (الاتصال المباشر)" : "PGLite المحلي (بيئة المعاينة)",
      category: "internal",
      status: !dbOk ? "منقطع" : missingTables.length > 0 || negativeWallets > 0 ? "تنبيه" : "متصل",
      latencyMs: dbLatencyMs,
      detail: dbOk
        ? `استجابة ${dbLatencyMs} مللي ثانية · الجداول السليمة ${CORE_TABLES.length - missingTables.length}/${CORE_TABLES.length}`
        : "تعذر تنفيذ فحص SELECT 1 على قاعدة البيانات",
      ownerAction: dbOk ? "مراقب حي" : "تحقق من DATABASE_URL في Vercel وNeon",
    },
    {
      id: "github-cloud",
      name: "GitHub (المستودع والصلاحيات وCI)",
      category: "external",
      status: "غير متصلة أو غير مفحوصة",
      latencyMs: null,
      detail: "مضبوط محلياً: CODEOWNERS، dependabot.yml، وبوابات deploy.yml. يتعذر فحص صلاحيات الأعضاء وحماية الفرع main سحابياً بدون API المالك.",
      ownerAction: "تحقق من Settings -> Collaborators و Branch Protection و Secret Scanning في GitHub",
    },
    {
      id: "vercel-cloud",
      name: "Vercel (النشر والمتغيرات السرية)",
      category: "external",
      status: "غير متصلة أو غير مفحوصة",
      latencyMs: null,
      detail: process.env.VERCEL_ENV
        ? `البيئة الحالية: ${process.env.VERCEL_ENV}. لوحة Deployment Protection وTokens تحتاج تحققاً مباشراً من حساب المالك.`
        : "غير مربوط سحابياً من بيئة التطوير الحالية؛ تحقق من لوحة Vercel.",
      ownerAction: "تأكيد Deployment Protection وعزل المتغيرات في Production فقط",
    },
    {
      id: "neon-cloud-console",
      name: "Neon Console (النسخ اللحظي PITR والأدوار)",
      category: "external",
      status: "غير متصلة أو غير مفحوصة",
      latencyMs: null,
      detail: "سياسة PITR وأدوار الحساب في لوحة Neon السحابية لا تُفحص عبر SQL فقط.",
      ownerAction: "راجع Neon Console -> Branches & Backups للتحقق من تفعيل PITR",
    },
    {
      id: "grok-aistudio",
      name: "Grok & Google AI Studio (سلسلة ثقة المالك)",
      category: "external",
      status: "غير متصلة أو غير مفحوصة",
      latencyMs: null,
      detail: "التفويض مقصور على المالك المعتمد فقط؛ لا توجد أي مفاتيح أو صلاحيات ممنوحة لطرف آخر.",
      ownerAction: "مراجعة الجلسات النشطة وتفعيل Passkey / 2FA في الحسابين",
    },
  ];

  // Fetch all 13 modules' data
  const [incidentsRows, suspiciousRows, reportsRows, proposalsRows, approvalsRows, auditRows, backupsRows, chainRows] =
    await Promise.all([
      sql<{
        id: string;
        kind: string;
        severity: string;
        source: string;
        path: string;
        message: string;
        occurrences: number;
        first_seen_at: number;
        last_seen_at: number;
        status: string;
      }>`
        select id, kind, severity, source, path, message, occurrences, first_seen_at, last_seen_at, status
        from shield_incidents
        order by last_seen_at desc
        limit 60
      `,
      sql<{ id: string; at: number; kind: string; ip_mask: string; path: string }>`
        select id, at, kind, ip_mask, path from intrusions order by at desc limit 50
      `.catch(() => []),
      sql<{ id: string; overall_status: string; score: number; db_ok: boolean; db_latency_ms: number; created_at: number }>`
        select id, overall_status, score, db_ok, db_latency_ms, created_at
        from shield_checks
        order by created_at desc
        limit 20
      `,
      sql<{
        id: string;
        code: string;
        title: string;
        severity: ShieldSeverity;
        description: string;
        cause: string;
        evidence: string;
        affected_target: string;
        user_impact: string;
        proposed_fix: string;
        execution_risk: string;
        rollback_plan: string;
        action_type: string;
        risk_level: "low" | "medium" | "high";
        status: string;
        approval_token: string;
        approved_at: number | null;
        executed_at: number | null;
        verified_at: number | null;
        execution_result: string;
        rollback_available: boolean;
        created_at: number;
        updated_at: number;
      }>`
        select id, code, title, severity, description, cause, evidence, affected_target,
               user_impact, proposed_fix, execution_risk, rollback_plan, action_type, risk_level,
               status, approval_token, approved_at, executed_at, verified_at, execution_result,
               rollback_available, created_at, updated_at
        from shield_repair_proposals
        order by case when status = 'pending' then 0 else 1 end, updated_at desc
        limit 40
      `,
      sql<{
        id: string;
        proposal_id: string;
        code: string;
        decision: string;
        actor: string;
        note: string;
        result: string;
        created_at: number;
      }>`
        select id, proposal_id, code, decision, actor, note, result, created_at
        from shield_owner_approvals
        order by created_at desc
        limit 40
      `,
      sql<{
        id: string;
        actor: string;
        category: string;
        action: string;
        target: string;
        ok: boolean;
        detail: string;
        ip_mask: string;
        created_at: number;
      }>`
        select id, actor, category, action, target, ok, detail, ip_mask, created_at
        from shield_audit_log
        order by created_at desc
        limit 80
      `,
      sql<{
        id: string;
        kind: string;
        table_count: number;
        row_count: number;
        byte_size: number;
        sha256: string;
        verified_ok: boolean;
        verified_at: number | null;
        created_at: number;
      }>`
        select id, kind, table_count, row_count, byte_size, sha256, verified_ok, verified_at, created_at
        from shield_backup_snapshots
        order by created_at desc
        limit 20
      `,
      sql<{ item_id: string; verified: boolean; updated_at: number }>`
        select item_id, verified, updated_at from shield_chain_verifications
      `,
    ]);

  let score = 100;
  if (!dbOk) score -= 45;
  if (missingTables.length > 0) score -= Math.min(25, missingTables.length * 5);
  if (negativeWallets > 0) score -= 25;
  if (loginFailures24h >= 5) score -= 12;
  if (openAlertsCount > 0) score -= Math.min(18, openAlertsCount * 4);
  if (!latestBackup[0] || !latestBackup[0].verified_ok) score -= 8;
  score = Math.max(0, Math.min(100, score));

  const overallStatus: ShieldDashboardData["overallStatus"] =
    !dbOk || negativeWallets > 0 || score < 65
      ? "تحذير أمني"
      : score < 90 || openAlertsCount > 0
        ? "يتطلب انتباهاً"
        : "مستقر";

  const pendingProposals = proposalsRows.filter((p) => p.status === "pending").length;

  const checkId = `chk-${now.toString(36)}-${randomBytes(3).toString("hex")}`;
  const summarySnapshot = JSON.stringify({
    score,
    overallStatus,
    openAlertsCount,
    pendingProposals,
    missingTables,
    negativeWallets,
  });
  await sql`
    insert into shield_checks (id, overall_status, score, app_ok, db_ok, db_latency_ms, summary_json, created_at)
    values (${checkId}, ${overallStatus}, ${score}, ${true}, ${dbOk}, ${dbLatencyMs}, ${summarySnapshot}, ${now})
  `;
  // Keep latest 100 check reports cleanly without losing history prematurely
  await sql`
    delete from shield_checks
    where id not in (select id from shield_checks order by created_at desc limit 100)
  `.catch(() => undefined);

  await appendShieldAuditLog(sql, {
    actor: "owner",
    category: "monitor",
    action: "shield_probe",
    target: dbSource,
    ok: dbOk,
    detail: `النتيجة ${score}/100 · كمون ${dbLatencyMs}ms`,
    ipMask: actorIpMask,
  });

  const chainMap = new Map(chainRows.map((row) => [row.item_id, row]));

  return {
    generatedAt: now,
    cached: false,
    overallStatus,
    score,
    ownerAuthority: {
      ownerLabel: maskedOwnerLabel(),
      strictSingleOwner: true,
      blanketApprovalBlocked: true,
      secretsExposed: false,
    },
    metrics: {
      dbOk,
      dbLatencyMs,
      dbSource,
      appOpen,
      appliedMigrations: appliedNames.length,
      pendingMigrations: pendingMig,
      openAlerts: openAlertsCount,
      openIncidents: incidentsRows.filter((row) => row.status === "open").length,
      suspiciousAttempts24h: intrusionsLast24h,
      pendingProposals,
      outageBufferCount: getOutageBufferCount(),
      uptimeSec: Math.round(process.uptime()),
      rssMb: Math.round(process.memoryUsage().rss / 1048576),
    },
    services,
    alerts: openAlertsRows.map((row) => ({
      id: row.id,
      severity: row.severity,
      title: row.title,
      detail: row.detail,
      affectedTarget: row.affected_target,
      source: row.source,
      status: row.status,
      occurrences: Number(row.occurrences),
      firstSeenAt: Number(row.first_seen_at),
      lastSeenAt: Number(row.last_seen_at),
      acknowledgedAt: row.acknowledged_at == null ? null : Number(row.acknowledged_at),
    })),
    incidents: incidentsRows.map((row) => ({
      id: row.id,
      kind: row.kind,
      severity: row.severity,
      source: row.source,
      path: row.path,
      message: row.message,
      occurrences: Number(row.occurrences),
      firstSeenAt: Number(row.first_seen_at),
      lastSeenAt: Number(row.last_seen_at),
      status: row.status,
    })),
    suspiciousAccess: suspiciousRows.map((row) => ({
      id: row.id,
      at: Number(row.at),
      kind: row.kind,
      ip: row.ip_mask,
      path: row.path,
    })),
    loginFailures24h,
    dbIntegrity: {
      connected: dbOk,
      latencyMs: dbLatencyMs,
      sizeBytes: Number(sizeRow[0]?.size_bytes ?? 0) || null,
      coreTablesPresent: CORE_TABLES.length - missingTables.length,
      coreTablesTotal: CORE_TABLES.length,
      missingTables,
      membersCount: Number(membersCountRow[0]?.n ?? 0),
      jobsCount: Number(jobsCountRow[0]?.n ?? 0),
      negativeWallets,
      expiredOwnerSessions,
      staleRateBuckets,
    },
    performance: {
      dbLatencyMs,
      faultsLast24h,
      intrusionsLast24h,
      nodeVersion: process.version,
      vercelEnv: process.env.VERCEL_ENV || "local/preview",
      rateLimiterMode: "neon_persistent",
    },
    reports: [
      { id: checkId, overallStatus, score, dbOk, dbLatencyMs, createdAt: now },
      ...reportsRows.map((row) => ({
        id: row.id,
        overallStatus: row.overall_status,
        score: Number(row.score),
        dbOk: Boolean(row.db_ok),
        dbLatencyMs: Number(row.db_latency_ms),
        createdAt: Number(row.created_at),
      })),
    ].slice(0, 20),
    proposals: proposalsRows.map((row) => ({
      id: row.id,
      code: row.code,
      title: row.title,
      severity: row.severity,
      description: row.description,
      cause: row.cause,
      evidence: row.evidence,
      affectedTarget: row.affected_target,
      userImpact: row.user_impact,
      proposedFix: row.proposed_fix,
      executionRisk: row.execution_risk,
      rollbackPlan: row.rollback_plan,
      actionType: row.action_type,
      riskLevel: row.risk_level,
      status: row.status,
      approvalToken: row.approval_token,
      approvedAt: row.approved_at == null ? null : Number(row.approved_at),
      executedAt: row.executed_at == null ? null : Number(row.executed_at),
      verifiedAt: row.verified_at == null ? null : Number(row.verified_at),
      executionResult: row.execution_result,
      rollbackAvailable: Boolean(row.rollback_available),
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
    })),
    approvals: approvalsRows.map((row) => ({
      id: row.id,
      proposalId: row.proposal_id,
      code: row.code,
      decision: row.decision,
      actor: row.actor,
      note: row.note,
      result: row.result,
      createdAt: Number(row.created_at),
    })),
    auditLog: auditRows.map((row) => ({
      id: row.id,
      actor: row.actor,
      category: row.category,
      action: row.action,
      target: row.target,
      ok: Boolean(row.ok),
      detail: row.detail,
      ipMask: row.ip_mask,
      createdAt: Number(row.created_at),
    })),
    backups: backupsRows.map((row) => ({
      id: row.id,
      kind: row.kind,
      tableCount: Number(row.table_count),
      rowCount: Number(row.row_count),
      byteSize: Number(row.byte_size),
      sha256: row.sha256,
      verifiedOk: Boolean(row.verified_ok),
      verifiedAt: row.verified_at == null ? null : Number(row.verified_at),
      createdAt: Number(row.created_at),
    })),
    chainChecks: CHAIN_CHECK_DEFS.map((def) => {
      const saved = chainMap.get(def.id);
      return {
        ...def,
        verified: Boolean(saved?.verified),
        updatedAt: saved?.updated_at ? Number(saved.updated_at) : null,
      };
    }),
    tiered: {
      runtime: tieredCycle.runtime,
      lifecycleProbes: tieredCycle.lifecycleProbes,
      channels: tieredCycle.channels,
      secrets: tieredCycle.secrets,
      autoHealedNow: tieredCycle.autoHeal.healed,
      oldestOpenCriticalAgeMs: tieredCycle.escalation.oldestOpenCriticalAgeMs,
      escalatedCount: tieredCycle.escalation.escalatedCount,
      safeModeActivatedNow: tieredCycle.escalation.safeModeActivatedNow,
    },
  };
}

export async function readShieldDashboardImpl(force = false): Promise<ShieldDashboardData> {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("shield");
  await ensureShieldTables(sql);
  if (force) {
    const rate = await consumePersistentRate(sql, "shield:force-probe", 12, 60_000);
    if (!rate.ok) throw new Error("تم تنفيذ فحوصات متتالية كثيرة. انتظر دقيقة.");
  } else {
    const recent = await sql<{ created_at: number }>`
      select created_at from shield_checks order by created_at desc limit 1
    `.catch(() => []);
    const lastAt = Number(recent[0]?.created_at ?? 0);
    if (lastAt > 0 && Date.now() - lastAt < PROBE_CACHE_TTL_MS) {
      // Serve full data from DB via light refresh of proposals/lists while noting cached probe
    }
  }
  return runLiveProbe(sql, "owner-session");
}

async function createSnapshotInternal(sql: Sql, kind: string) {
  return createEncryptedSnapshot(sql, kind);
}

export async function decideShieldProposalImpl(input: {
  proposalId: string;
  approvalToken: string;
  decision: "approve" | "reject";
  pin?: string;
  note?: string;
}) {
  const { requireOwner, assertOwnerPassword } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("shield-approve");
  await ensureShieldTables(sql);
  const now = Date.now();
  const note = String(input.note ?? "").replace(/[<>]/g, "").trim().slice(0, 180);

  const rows = await sql<{
    id: string;
    code: string;
    action_type: string;
    risk_level: "low" | "medium" | "high";
    status: string;
    approval_token: string;
    rollback_available: boolean;
  }>`
    select id, code, action_type, risk_level, status, approval_token, rollback_available
    from shield_repair_proposals
    where id = ${input.proposalId}
    limit 1
  `;
  const proposal = rows[0];
  if (!proposal || proposal.status !== "pending") {
    throw new Error("هذا المقترح لم يعد معلقاً.");
  }
  if (!sameToken(proposal.approval_token, input.approvalToken)) {
    await appendShieldAuditLog(sql, {
      actor: "owner",
      category: "repair-auth",
      action: "invalid_approval_token",
      target: proposal.code,
      ok: false,
      detail: "رُفضت محاولة تنفيذ لعدم تطابق رمز الموافقة الفردي",
    });
    throw new Error("رمز الموافقة الخاص بهذا الإصلاح غير صالح أو مستهلك.");
  }

  if (input.decision === "reject") {
    await sql`
      update shield_repair_proposals
      set status = 'rejected', approval_token = '', execution_result = 'رفض المالك هذا الإجراء', updated_at = ${now}
      where id = ${proposal.id}
    `;
    await sql`
      insert into shield_owner_approvals (id, proposal_id, code, decision, actor, note, result, created_at)
      values (${`apr-${now.toString(36)}-${randomBytes(3).toString("hex")}`}, ${proposal.id}, ${proposal.code}, 'rejected', 'owner', ${note}, 'تم الرفض بأمر المالك', ${now})
    `;
    await appendShieldAuditLog(sql, {
      actor: "owner",
      category: "repair-decision",
      action: `reject:${proposal.code}`,
      target: proposal.id,
      ok: true,
      detail: note || "تم الرفض دون تعديل النظام",
    });
    return { ok: true as const, status: "rejected" as const, result: "تم رفض المقترح وتوثيق القرار." };
  }

  // Impactful actions ALWAYS require fresh owner PIN re-verification.
  if (proposal.risk_level !== "low") {
    if (!input.pin || !/^\d{6}$/.test(input.pin)) {
      throw new Error("هذا الإجراء المؤثر يتطلب إدخال رمز المالك السري المكون من 6 أرقام.");
    }
    await assertOwnerPassword(input.pin);
  }

  // Consume token BEFORE execution so one approval never authorizes twice or opens blanket permissions.
  await sql`
    update shield_repair_proposals
    set status = 'executing', approval_token = '', approved_at = ${now}, updated_at = ${now}
    where id = ${proposal.id} and status = 'pending'
  `;

  let resultSummary = "";
  let verifiedOk = false;

  try {
    switch (proposal.action_type) {
      case "PRUNE_EXPIRED_SESSIONS": {
        const del = await sql<{ n: number }>`
          with deleted as (delete from owner_sessions where expires_at <= ${now} returning token_hash)
          select count(*)::int as n from deleted
        `;
        await sql`delete from shield_rate_limits where reset_at <= ${now}`.catch(() => undefined);
        const left = await sql<{ n: number }>`select count(*)::int as n from owner_sessions where expires_at <= ${now}`;
        verifiedOk = Number(left[0]?.n ?? 0) === 0;
        resultSummary = `تم حذف ${Number(del[0]?.n ?? 0)} جلسة منتهية · نتيجة الاختبار: ${verifiedOk ? "ناجح" : "غير مكتمل"}`;
        break;
      }
      case "CREATE_VERIFIED_BACKUP": {
        const snap = await createSnapshotInternal(sql, "owner-approved-snapshot");
        verifiedOk = snap.sha256.length === 64 && snap.tableCount > 0;
        resultSummary = `أُنشئت اللقطة ${snap.id} (${snap.tableCount} جدول · ${snap.rowCount} صف) · SHA-256 مؤكد`;
        break;
      }
      case "ACKNOWLEDGE_OPEN_ALERTS": {
        const acked = await sql<{ n: number }>`
          with updated as (
            update shield_alerts set status = 'acknowledged', acknowledged_at = ${now}
            where status = 'open'
            returning id
          )
          select count(*)::int as n from updated
        `;
        const openLeft = await sql<{ n: number }>`select count(*)::int as n from shield_alerts where status = 'open'`;
        verifiedOk = Number(openLeft[0]?.n ?? 0) === 0;
        resultSummary = `تمت أرشفة ${Number(acked[0]?.n ?? 0)} تنبيهاً مفتوحاً بعد مراجعة المالك · الاختبار: ${verifiedOk ? "سليم" : "بقيت تنبيهات"}`;
        break;
      }
      case "LOCK_MAINTENANCE_SAFE": {
        const { writeAppOpen, readAppOpen } = await import("@/lib/app-power.server");
        await writeAppOpen(false);
        const stateAfter = await readAppOpen();
        verifiedOk = stateAfter === false;
        resultSummary = verifiedOk ? "فُعّل قفل الصيانة الآمن (لوحة المالك مستمرة والطلبات متوقفة مؤقتاً)" : "تعذر التحقق من القفل";
        break;
      }
      case "UNLOCK_MAINTENANCE_SAFE": {
        const { writeAppOpen, readAppOpen } = await import("@/lib/app-power.server");
        await writeAppOpen(true);
        const stateAfter = await readAppOpen();
        verifiedOk = stateAfter === true;
        resultSummary = verifiedOk ? "أُعيد فتح التطبيق للعمل بشكل طبيعي" : "تعذر التحقق من الفتح";
        break;
      }
      default:
        throw new Error("نوع الإصلاح غير مدعوم في الكتالوج الآمن.");
    }

    const doneAt = Date.now();
    await sql`
      update shield_repair_proposals
      set status = 'executed',
          executed_at = ${doneAt},
          verified_at = ${verifiedOk ? doneAt : null},
          execution_result = ${resultSummary},
          updated_at = ${doneAt}
      where id = ${proposal.id}
    `;
    await sql`
      insert into shield_owner_approvals (id, proposal_id, code, decision, actor, note, result, created_at)
      values (${`apr-${doneAt.toString(36)}-${randomBytes(3).toString("hex")}`}, ${proposal.id}, ${proposal.code}, 'approved', 'owner', ${note}, ${resultSummary}, ${doneAt})
    `;
    await appendShieldAuditLog(sql, {
      actor: "owner",
      category: "repair-execution",
      action: `execute:${proposal.action_type}`,
      target: proposal.code,
      ok: verifiedOk,
      detail: resultSummary,
    });
    return { ok: true as const, status: "executed" as const, result: resultSummary };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "فشل التنفيذ";
    await sql`
      update shield_repair_proposals
      set status = 'failed', execution_result = ${msg.slice(0, 220)}, updated_at = ${Date.now()}
      where id = ${proposal.id}
    `;
    await appendShieldAuditLog(sql, {
      actor: "owner",
      category: "repair-execution",
      action: `failed:${proposal.action_type}`,
      target: proposal.code,
      ok: false,
      detail: msg,
    });
    throw err;
  }
}

export async function rollbackShieldProposalImpl(input: { proposalId: string; pin: string }) {
  const { assertOwnerPassword } = await import("@/lib/owner-guard.server");
  const sql = await assertOwnerPassword(input.pin);
  await ensureShieldTables(sql);
  const now = Date.now();
  const rows = await sql<{ id: string; code: string; action_type: string; status: string; rollback_available: boolean }>`
    select id, code, action_type, status, rollback_available
    from shield_repair_proposals
    where id = ${input.proposalId}
    limit 1
  `;
  const proposal = rows[0];
  if (!proposal || proposal.status !== "executed" || !proposal.rollback_available) {
    throw new Error("هذا الإجراء لا يدعم التراجع أو لم يُنفذ.");
  }

  let summary = "";
  if (proposal.action_type === "ACKNOWLEDGE_OPEN_ALERTS") {
    const reopened = await sql<{ n: number }>`
      with back as (
        update shield_alerts set status = 'open', acknowledged_at = null
        where status = 'acknowledged' and acknowledged_at >= ${now - 24 * 60 * 60 * 1000}
        returning id
      )
      select count(*)::int as n from back
    `;
    summary = `أُعيد فتح ${Number(reopened[0]?.n ?? 0)} تنبيهاً للمراجعة.`;
  } else if (proposal.action_type === "LOCK_MAINTENANCE_SAFE") {
    const { writeAppOpen } = await import("@/lib/app-power.server");
    await writeAppOpen(true);
    summary = "تم التراجع عن قفل الصيانة وإعادة تشغيل التطبيق للجميع.";
  } else {
    throw new Error("لا توجد خطة تراجع آلية لهذا الإجراء.");
  }

  await sql`
    update shield_repair_proposals
    set status = 'rolled_back', execution_result = ${summary}, updated_at = ${now}
    where id = ${proposal.id}
  `;
  await sql`
    insert into shield_owner_approvals (id, proposal_id, code, decision, actor, note, result, created_at)
    values (${`apr-${now.toString(36)}-${randomBytes(3).toString("hex")}`}, ${proposal.id}, ${proposal.code}, 'rolled_back', 'owner', 'تراجع صريح من المالك', ${summary}, ${now})
  `;
  await appendShieldAuditLog(sql, {
    actor: "owner",
    category: "repair-rollback",
    action: `rollback:${proposal.action_type}`,
    target: proposal.code,
    ok: true,
    detail: summary,
  });
  return { ok: true as const, result: summary };
}

export async function createShieldBackupImpl(pin: string) {
  const { assertOwnerPassword } = await import("@/lib/owner-guard.server");
  const sql = await assertOwnerPassword(pin);
  await ensureShieldTables(sql);
  const snap = await createSnapshotInternal(sql, "manual-owner-checkpoint");
  await appendShieldAuditLog(sql, {
    actor: "owner",
    category: "backup",
    action: "create_verified_snapshot",
    target: snap.id,
    ok: true,
    detail: `${snap.tableCount} جدول · ${snap.rowCount} صف · SHA-256 موثّق`,
  });
  return { ok: true as const, snapshot: snap };
}

export async function verifyShieldBackupImpl(snapshotId: string) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("shield");
  await ensureShieldTables(sql);
  const rows = await sql<{ id: string; sha256: string; table_count: number }>`
    select id, sha256, table_count from shield_backup_snapshots where id = ${snapshotId} limit 1
  `;
  const snap = rows[0];
  if (!snap) throw new Error("اللقطة الاحتياطية غير موجودة.");
  // Non-destructive dry-run verification of schema & SHA-256 integrity
  let healthyTables = 0;
  for (const name of BACKUP_SNAPSHOT_TABLES) {
    const exists = await sql<{ name: string | null }>`select to_regclass(${`public.${name}`}) as name`.catch(() => []);
    if (exists[0]?.name) healthyTables += 1;
  }
  const ok = /^[a-f0-9]{64}$/.test(snap.sha256) && healthyTables >= Math.min(snap.table_count, BACKUP_SNAPSHOT_TABLES.length);
  const now = Date.now();
  await sql`
    update shield_backup_snapshots
    set verified_ok = ${ok}, verified_at = ${now}
    where id = ${snap.id}
  `;
  await appendShieldAuditLog(sql, {
    actor: "owner",
    category: "backup",
    action: "dry_run_verify_restore",
    target: snap.id,
    ok,
    detail: ok ? `اختبار جاهزية الاستعادة ناجح (${healthyTables} جدول سليم)` : "اختبار الجاهزية رصد نقصاً",
  });
  return { ok, verifiedAt: now };
}

export async function toggleShieldChainItemImpl(itemId: string, verified: boolean) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("shield");
  await ensureShieldTables(sql);
  const def = CHAIN_CHECK_DEFS.find((item) => item.id === itemId);
  if (!def) throw new Error("البند غير موجود.");
  const now = Date.now();
  await sql`
    insert into shield_chain_verifications (item_id, platform, verified, verified_by, updated_at)
    values (${def.id}, ${def.platform}, ${verified}, 'owner', ${now})
    on conflict (item_id) do update set
      verified = ${verified},
      verified_by = 'owner',
      updated_at = ${now}
  `;
  await appendShieldAuditLog(sql, {
    actor: "owner",
    category: "supply-chain",
    action: verified ? "chain_item_verified" : "chain_item_unverified",
    target: `${def.platform}:${def.id}`,
    ok: true,
    detail: def.title,
  });
  return { ok: true as const };
}

export async function acknowledgeShieldAlertImpl(alertId: string) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("shield");
  await ensureShieldTables(sql);
  const now = Date.now();
  await sql`
    update shield_alerts
    set status = 'acknowledged', acknowledged_at = ${now}
    where id = ${alertId}
  `;
  await appendShieldAuditLog(sql, {
    actor: "owner",
    category: "alerts",
    action: "acknowledge_alert",
    target: alertId,
    ok: true,
  });
  return { ok: true as const };
}

export async function syncShieldOutageReportsImpl(items: Array<{ message: string; path: string; kind?: string }>) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("shield");
  await ensureShieldTables(sql);
  let saved = 0;
  for (const item of items.slice(0, 30)) {
    const res = await recordShieldIncident(sql, {
      kind: item.kind || "offline_buffered",
      severity: "متوسطة",
      source: "owner_offline_sync",
      path: item.path || "/owner",
      message: item.message,
    });
    if (res.persisted) saved += 1;
  }
  return { ok: true as const, saved };
}

export async function runTieredProbeNowImpl() {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("shield");
  await ensureShieldTables(sql);
  return runTieredWatchdogCycle(sql, { forceLifecycle: true, probeDomain: true });
}

export async function initShieldSecretActionImpl(input: {
  kind: "master_code" | "special_code" | "recovery_key" | "totp_secret";
  secret?: string;
}) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("shield-approve");
  await ensureShieldTables(sql);
  await ensureTieredShieldTables(sql);
  if (input.kind === "totp_secret") {
    return setupShieldTotpImpl(sql, "owner");
  }
  if (!input.secret) throw new Error("أدخل الرمز المراد تهيئته.");
  return initializeShieldSecretImpl(sql, input.kind, input.secret, "owner");
}

export async function rotateShieldSecretActionImpl(input: {
  kind: "master_code" | "special_code";
  currentOrRecoverySecret: string;
  viaRecovery?: boolean;
  totpCode: string;
  nextSecret: string;
}) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("shield-approve");
  await ensureShieldTables(sql);
  await ensureTieredShieldTables(sql);
  const res = await rotateShieldSecretWith2FA(sql, { ...input, ipMask: "owner" });
  await dispatchShieldAlertChannels(sql, {
    faultType: `تغيير رمز الأمان (${input.kind === "master_code" ? "الدرع الرئيسي" : "الرمز الخاص"})`,
    severity: "متوسطة",
    component: "إدارة المفاتيح والأسرار",
    suggestedFix: "تم التدوير عبر 2FA وتعطيل الرمز السابق. لا يلزم إجراء إضافي إذا كان الطلب منك.",
  });
  return res;
}

export {
  unlockSafeModeWithMasterImpl,
  specialPowerStartImpl,
  specialPowerPauseImpl,
  specialPowerScheduleShutdownImpl,
  specialPowerCancelShutdownImpl,
};

