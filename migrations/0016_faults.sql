create table if not exists app_faults (
  id text primary key,
  message text not null,
  path text not null default '',
  created_at bigint not null
);
