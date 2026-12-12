/** تشغيل التطبيق أو إطفاؤه والوضع الآمن وجدولة الإطفاء النهائي. محفوظة ومحمية على السيرفر فقط. */
import type { Sql } from "@/lib/db";

export type AppPowerState = {
  open: boolean;
  safeMode: boolean;
  safeModeReason: string;
  safeModeActivatedAt: number | null;
  appPausedReason: string;
  shutdownScheduledAt: number | null;
  shutdownExecuteAt: number | null;
  shutdownExecutedAt: number | null;
};

async function ensureAppPowerColumns(sql: Sql) {
  await sql`alter table app_control add column if not exists app_open boolean not null default true`;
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
}

export async function readAppPowerState(existingSql?: Sql): Promise<AppPowerState> {
  const sql = existingSql ?? (await (await import("@/lib/db")).getSql());
  await ensureAppPowerColumns(sql);

  const [ctrlRows, stateRows] = await Promise.all([
    sql<{ app_open: boolean }>`select app_open from app_control where id = 1`.catch(() => [{ app_open: true }]),
    sql<{
      safe_mode_enabled: boolean;
      safe_mode_reason: string;
      safe_mode_activated_at: number | null;
      app_paused_reason: string;
      shutdown_scheduled_at: number | null;
      shutdown_execute_at: number | null;
      shutdown_executed_at: number | null;
    }>`
      select safe_mode_enabled, safe_mode_reason, safe_mode_activated_at,
             app_paused_reason, shutdown_scheduled_at, shutdown_execute_at, shutdown_executed_at
      from shield_runtime_state
      where id = 1
    `.catch(() => []),
  ]);

  const rt = stateRows[0];
  let open = ctrlRows[0]?.app_open !== false;
  const now = Date.now();
  const executeAt = rt?.shutdown_execute_at == null ? null : Number(rt.shutdown_execute_at);
  const executedAt = rt?.shutdown_executed_at == null ? null : Number(rt.shutdown_executed_at);

  // If the mandatory 10-minute grace window has elapsed, finalize shutdown atomically after taking an encrypted backup.
  if (executeAt && !executedAt && now >= executeAt) {
    try {
      const { finalizeDuePermanentShutdown } = await import("@/lib/shield-tiered.server");
      await finalizeDuePermanentShutdown(sql, now);
      open = false;
    } catch {
      await sql`update app_control set app_open = false where id = 1`.catch(() => undefined);
      await sql`
        update shield_runtime_state
        set shutdown_executed_at = ${now}, app_paused_reason = 'إطفاء نهائي مجدول بعد انتهاء مهلة ١٠ دقائق', updated_at = ${now}
        where id = 1 and shutdown_executed_at is null
      `.catch(() => undefined);
      open = false;
    }
  }

  return {
    open,
    safeMode: Boolean(rt?.safe_mode_enabled),
    safeModeReason: String(rt?.safe_mode_reason ?? ""),
    safeModeActivatedAt: rt?.safe_mode_activated_at == null ? null : Number(rt.safe_mode_activated_at),
    appPausedReason: String(rt?.app_paused_reason ?? ""),
    shutdownScheduledAt: rt?.shutdown_scheduled_at == null ? null : Number(rt.shutdown_scheduled_at),
    shutdownExecuteAt: executeAt,
    shutdownExecutedAt: executedAt,
  };
}

export async function readAppOpen(): Promise<boolean> {
  const state = await readAppPowerState();
  return state.open;
}

export async function writeAppOpen(open: boolean): Promise<boolean> {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await ensureAppPowerColumns(sql);
  await sql`update app_control set app_open = ${open} where id = 1`;
  return open;
}
