create table if not exists zaincash_orders (
  id text primary key,
  user_id text not null,
  amount integer not null,
  title text not null,
  created_at bigint not null
);

create table if not exists zaincash_payments (
  id text primary key,
  order_id text not null,
  external_reference_id text not null unique,
  transaction_id text,
  amount integer not null,
  status text not null,
  user_id text not null,
  redirect_url text,
  created_at bigint not null,
  updated_at bigint not null
);

create index if not exists zaincash_payments_order_idx on zaincash_payments (order_id, user_id, created_at desc);
create unique index if not exists zaincash_payments_txn_idx on zaincash_payments (transaction_id) where transaction_id is not null;
create unique index if not exists zaincash_payments_open_idx on zaincash_payments (order_id, user_id) where status in ('CREATED', 'PENDING');
