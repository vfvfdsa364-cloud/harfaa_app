-- HARFAA Dual Security Shield: idempotency keys, session UA/idle tracking, and Row Level Security hardening

create table if not exists security_idempotency_keys (
  id_key text primary key,
  scope text not null,
  actor text not null default '',
  created_at bigint not null,
  expires_at bigint not null default 0
);

create index if not exists security_idempotency_expires_idx
  on security_idempotency_keys (expires_at);

create table if not exists account_sessions (
  token_hash text primary key,
  phone text not null,
  expires_at bigint not null,
  device_hash text,
  role text,
  user_id text,
  revoked_at bigint,
  ua_hash text not null default '',
  seen_at bigint not null default 0
);

alter table account_sessions add column if not exists device_hash text;
alter table account_sessions add column if not exists role text;
alter table account_sessions add column if not exists user_id text;
alter table account_sessions add column if not exists revoked_at bigint;
alter table account_sessions add column if not exists ua_hash text not null default '';
alter table account_sessions add column if not exists seen_at bigint not null default 0;

do $$
declare
  tbl text;
  sensitive_tables text[] := array[
    'account_sessions',
    'signed_devices',
    'owner_sessions',
    'owner_login_guard',
    'owner_login_attempts',
    'app_secret',
    'shield_secrets',
    'shield_audit_log',
    'shield_backup_snapshots',
    'user_verifications',
    'private_verification_files',
    'user_national_id_records',
    'customer_wallet',
    'customer_wallet_tx',
    'customer_wallet_payments',
    'customer_wallet_receipts',
    'captain_wallet',
    'wallet_holds',
    'wallet_logs',
    'wallet_receipts',
    'owner_zaincash_ledger',
    'owner_zaincash_withdrawals',
    'dispute_cases',
    'dispute_evidence',
    'dispute_decisions',
    'security_idempotency_keys'
  ];
begin
  foreach tbl in array sensitive_tables loop
    if to_regclass('public.' || tbl) is not null then
      execute format('alter table %I enable row level security', tbl);
      execute format('drop policy if exists harfaa_server_role_policy on %I', tbl);
      execute format(
        'create policy harfaa_server_role_policy on %I for all using (current_setting(''harfaa.server_role'', true) = ''owner'') with check (current_setting(''harfaa.server_role'', true) = ''owner'')',
        tbl
      );
    end if;
  end loop;
end $$;
