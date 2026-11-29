alter table live_jobs add column if not exists mode text not null default 'instant';
alter table live_jobs add column if not exists opened_at bigint;
alter table live_jobs add column if not exists expires_at bigint;
alter table live_jobs add column if not exists accepted_captain text not null default '';
alter table live_jobs add column if not exists client_key text not null default '';
alter table live_jobs add column if not exists created_at bigint;

create unique index if not exists live_jobs_client_key_idx
  on live_jobs (phone, client_key)
  where client_key <> '';

create unique index if not exists match_offers_one_win_idx
  on match_offers (order_id)
  where status in ('accepted', 'confirmed');

create table if not exists match_notices (
  id text primary key,
  order_id text not null,
  captain_id text not null,
  attempt integer not null default 1,
  created_at bigint not null,
  ok boolean not null default false
);

create index if not exists match_notices_order_idx on match_notices (order_id, captain_id);
