create table if not exists privacy_requests (
  id bigserial primary key,
  phone text not null,
  kind text not null,
  note text not null default '',
  created_at bigint not null
);
