create table if not exists live_jobs (
  id text primary key,
  trade_id text not null,
  city_id text not null,
  phone text not null,
  status text not null,
  stage text not null default 'confirm',
  quote integer,
  fail_reason text not null default '',
  rating integer,
  payload text not null,
  updated_at bigint not null
);

create index if not exists live_jobs_trade_idx on live_jobs (trade_id, city_id);
create index if not exists live_jobs_phone_idx on live_jobs (phone);
