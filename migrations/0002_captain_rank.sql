create table if not exists captain_rank (
  phone text primary key,
  trade_id text not null default '',
  score numeric not null default 0,
  reviews integer not null default 0
);
