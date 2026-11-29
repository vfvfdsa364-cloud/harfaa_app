create table if not exists wallet_logs (
  id text primary key,
  phone text not null,
  amount integer not null,
  kind text not null,
  reference text not null unique,
  created_at bigint not null
);
