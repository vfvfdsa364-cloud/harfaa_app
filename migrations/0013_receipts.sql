create table if not exists wallet_receipts (
  id text primary key,
  phone text not null,
  reference text not null unique,
  status text not null default 'PENDING',
  created_at bigint not null
);
