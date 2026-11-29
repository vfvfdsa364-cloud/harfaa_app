create table if not exists members (
  phone text primary key,
  name text not null default '',
  role text not null,
  trade_id text not null default '',
  city_id text not null default '',
  created_at bigint not null,
  updated_at bigint not null
);
