-- Hot path is pullLiveJobs: one phone, or one trade, newest first.
-- The older single-column indexes are prefixes of these and only slow writes.
drop index if exists live_jobs_phone_idx;
drop index if exists live_jobs_trade_idx;

create index if not exists live_jobs_phone_updated_idx on live_jobs (phone, updated_at desc);
create index if not exists live_jobs_owner_updated_idx on live_jobs (owner_phone, updated_at desc);
create index if not exists live_jobs_trade_city_updated_idx on live_jobs (trade_id, city_id, updated_at desc);
create index if not exists live_jobs_trade_updated_idx on live_jobs (trade_id, updated_at desc);
create index if not exists live_jobs_status_updated_idx on live_jobs (status, updated_at desc);

create index if not exists members_active_updated_idx on members (updated_at desc) where trashed_at is null;
create index if not exists wallet_logs_phone_created_idx on wallet_logs (phone, created_at desc);
create index if not exists wallet_receipts_phone_created_idx on wallet_receipts (phone, created_at desc);
create index if not exists wallet_charges_phone_idx on wallet_charges (phone);
create index if not exists wallet_holds_phone_status_idx on wallet_holds (phone, status);
