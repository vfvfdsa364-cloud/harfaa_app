alter table vehicle_papers add column if not exists chassis text not null default '';

create table if not exists captain_files (
  phone text primary key,
  trade_id text not null,
  admin_phone text not null,
  summary text not null,
  portrait text not null,
  pdf_data text not null,
  chassis text not null default '',
  updated_at bigint not null
);
