create table if not exists owner_sessions (
  token_hash text primary key,
  owner_id text not null,
  expires_at bigint not null,
  created_at bigint not null
);

create table if not exists owner_login_guard (
  id text primary key,
  fails integer not null,
  locked_until bigint not null
);
