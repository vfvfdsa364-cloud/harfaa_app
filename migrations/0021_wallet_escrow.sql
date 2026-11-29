alter table captain_wallet add column if not exists pending integer not null default 0;

create table if not exists wallet_holds (
  job_id text primary key,
  phone text not null,
  amount integer not null,
  commission integer not null default 0,
  status text not null,
  created_at bigint not null,
  settled_at bigint not null default 0
);
