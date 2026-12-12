-- درع حرفة المتدرج (Tiered Harfaa Security Shield) — الترحيل الإضافي 0045
-- يضيف جداول حالة الدرع، أسرار Argon2id/2FA المشفّرة، فحوصات دورة الحياة، وحقول التصعيد 24 ساعة والوضع الآمن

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
);

insert into shield_runtime_state (id, updated_at)
values (1, 0)
on conflict (id) do nothing;

create table if not exists shield_secrets (
  kind text primary key,
  hash_value text not null,
  fail_count integer not null default 0,
  locked_until bigint not null default 0,
  rotated_at bigint not null,
  updated_at bigint not null
);

create table if not exists shield_lifecycle_probes (
  path_id text primary key,
  label text not null,
  route_path text not null,
  ok boolean not null default true,
  latency_ms integer not null default 0,
  detail text not null default '',
  checked_at bigint not null
);

alter table shield_alerts add column if not exists escalation_level integer not null default 0;
alter table shield_alerts add column if not exists last_escalated_at bigint;
alter table shield_alerts add column if not exists suggested_fix text not null default '';
alter table shield_alerts add column if not exists channels_dispatched text not null default '';

alter table shield_backup_snapshots add column if not exists encrypted_payload text;
alter table shield_backup_snapshots add column if not exists cipher text not null default '';

create index if not exists idx_shield_alerts_open_age on shield_alerts (status, first_seen_at);
create index if not exists idx_shield_lifecycle_checked on shield_lifecycle_probes (checked_at desc);
