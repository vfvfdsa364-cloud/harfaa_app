create table if not exists desk_codes (
  phone text not null,
  purpose text not null,
  name text not null default '',
  code text not null,
  device_hash text not null default '',
  created_at bigint not null,
  approved_at bigint,
  email text not null default '',
  address text not null default '',
  rejected_at bigint,
  primary key (phone, purpose)
);

alter table desk_codes add column if not exists email text not null default '';
alter table desk_codes add column if not exists address text not null default '';
alter table desk_codes add column if not exists rejected_at bigint;
