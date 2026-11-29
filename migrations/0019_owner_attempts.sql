alter table owner_login_guard add column if not exists last_try bigint not null default 0;

create table if not exists owner_login_attempts (
  id text primary key,
  at bigint not null,
  ip_mask text not null,
  ok integer not null
);
