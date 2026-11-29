alter table app_control add column if not exists trial_open boolean not null default true;

create table if not exists captain_wallet (
  phone text primary key,
  balance integer not null,
  updated_at bigint not null
);

create table if not exists wallet_charges (
  job_id text primary key,
  phone text not null,
  amount integer not null,
  created_at bigint not null
);

create table if not exists credit_vouchers (
  code_hash text primary key,
  amount integer not null,
  created_at bigint not null,
  used_by text not null default '',
  used_at bigint not null default 0
);
