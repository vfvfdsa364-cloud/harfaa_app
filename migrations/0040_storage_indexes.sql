create index if not exists match_offers_created_idx on match_offers (created_at);
create index if not exists match_state_updated_idx on match_state (updated_at);
create index if not exists match_notices_created_idx on match_notices (created_at);
create index if not exists job_messages_created_idx on job_messages (created_at);
create index if not exists admin_notices_created_idx on admin_notices (created_at);
alter table captain_revisions add column if not exists status text not null default 'pending';
alter table captain_revisions add column if not exists payload text;
create index if not exists captain_revisions_status_created_idx on captain_revisions (status, created_at desc);
