create table if not exists user_bans (
  phone text primary key,
  reason text not null,
  created_at bigint not null
);
