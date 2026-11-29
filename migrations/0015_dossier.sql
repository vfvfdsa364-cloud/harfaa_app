alter table members add column if not exists address text not null default '';
alter table members add column if not exists age integer;
alter table members add column if not exists fitness text not null default '';
alter table members add column if not exists photo text not null default '';
alter table members add column if not exists trashed_at bigint;

create table if not exists admin_notices (
  id text primary key,
  phone text not null,
  title text not null,
  body text not null,
  created_at bigint not null
);

create table if not exists owner_trash (
  id text primary key,
  phone text not null,
  label text not null,
  days integer not null,
  purge_at bigint not null,
  created_at bigint not null
);
