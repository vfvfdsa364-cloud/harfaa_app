create table if not exists captain_identity_forms (
  phone text primary key,
  full_name text not null,
  national_id text not null,
  trade_id text not null default '',
  city_id text not null default '',
  address text not null default '',
  age integer,
  years integer not null default 0,
  bio text not null default '',
  photo text not null default '',
  status text not null default 'NEEDS_REVIEW',
  issues text not null default '[]',
  owner_note text not null default '',
  submitted_at bigint not null,
  reviewed_at bigint not null default 0
);

create index if not exists captain_identity_forms_status_idx on captain_identity_forms (status, submitted_at desc);

create table if not exists support_messages (
  id text primary key,
  phone text not null,
  role text not null,
  sender_name text not null default '',
  direction text not null,
  body text not null,
  read_by_owner boolean not null default false,
  created_at bigint not null
);

create index if not exists support_messages_phone_idx on support_messages (phone, created_at desc);
create index if not exists support_messages_unread_idx on support_messages (read_by_owner, created_at desc);
