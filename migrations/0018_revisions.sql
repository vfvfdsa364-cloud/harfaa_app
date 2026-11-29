create table if not exists captain_revisions (
  id text primary key,
  phone text not null,
  kind text not null,
  summary text not null,
  proof text not null,
  created_at bigint not null
);
