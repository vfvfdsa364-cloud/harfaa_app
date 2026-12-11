-- درع حرفة – منظومة الأمن والحماية والمراقبة والإصلاح الذاتي (إضافة آمنة بلا أي تعديل على البيانات القائمة)

create table if not exists shield_rate_limits (
  bucket_key text primary key,
  count integer not null default 0,
  reset_at bigint not null
);

create table if not exists shield_checks (
  id text primary key,
  overall_status text not null,
  score integer not null,
  app_ok boolean not null default true,
  db_ok boolean not null default true,
  db_latency_ms integer not null default 0,
  summary_json text not null,
  created_at bigint not null
);

create index if not exists shield_checks_created_idx on shield_checks (created_at desc);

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
);

create index if not exists shield_alerts_status_idx on shield_alerts (status, last_seen_at desc);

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
);

create index if not exists shield_incidents_last_idx on shield_incidents (last_seen_at desc);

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
);

create index if not exists shield_repair_proposals_status_idx on shield_repair_proposals (status, updated_at desc);

create table if not exists shield_owner_approvals (
  id text primary key,
  proposal_id text not null,
  code text not null,
  decision text not null,
  actor text not null,
  note text not null default '',
  result text not null default '',
  created_at bigint not null
);

create index if not exists shield_owner_approvals_created_idx on shield_owner_approvals (created_at desc);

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
);

create index if not exists shield_audit_log_created_idx on shield_audit_log (created_at desc);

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
);

create index if not exists shield_backup_snapshots_created_idx on shield_backup_snapshots (created_at desc);

create table if not exists shield_chain_verifications (
  item_id text primary key,
  platform text not null,
  verified boolean not null default false,
  verified_by text not null default '',
  updated_at bigint not null
);
