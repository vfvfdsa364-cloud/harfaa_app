create table if not exists customer_wallet (
  phone text primary key,
  balance integer not null default 0,
  updated_at bigint not null
);

create table if not exists customer_wallet_tx (
  id text primary key,
  phone text not null,
  amount integer not null,
  kind text not null,
  counter_phone text not null default '',
  job_id text not null default '',
  reference text not null default '',
  note text not null default '',
  created_at bigint not null
);

create index if not exists customer_wallet_tx_phone_idx on customer_wallet_tx (phone, created_at desc);
create unique index if not exists customer_wallet_tx_ref_idx on customer_wallet_tx (reference) where reference <> '';

create table if not exists customer_wallet_payments (
  job_id text primary key,
  customer_phone text not null,
  captain_phone text not null,
  gross_amount integer not null,
  commission integer not null,
  captain_net integer not null,
  created_at bigint not null
);

create table if not exists customer_wallet_receipts (
  id text primary key,
  phone text not null,
  amount integer not null,
  reference text not null unique,
  image text not null default '',
  status text not null default 'PENDING',
  created_at bigint not null,
  reviewed_at bigint not null default 0
);

create table if not exists owner_zaincash_ledger (
  id text primary key,
  source text not null,
  phone text not null,
  amount integer not null,
  job_id text not null default '',
  reference text not null unique,
  note text not null default '',
  created_at bigint not null
);

create index if not exists owner_zaincash_ledger_created_idx on owner_zaincash_ledger (created_at desc);

create table if not exists owner_zaincash_withdrawals (
  id text primary key,
  amount integer not null,
  destination_phone text not null,
  reference text not null default '',
  note text not null default '',
  status text not null default 'COMPLETED',
  created_at bigint not null
);
