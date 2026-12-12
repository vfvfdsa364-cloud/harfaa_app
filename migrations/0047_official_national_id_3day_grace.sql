create table if not exists user_national_id_records (
  phone text primary key,
  role text not null default 'customer',
  registered_at bigint not null,
  deadline_at bigint not null,
  national_id_encrypted text not null default '',
  national_id_hash text unique,
  national_id_masked text not null default '',
  national_id_image_path text not null default '',
  status text not null default 'pending',
  team_allowed boolean not null default false,
  team_allowed_at bigint not null default 0,
  team_allowed_note text not null default '',
  rejection_reason text not null default '',
  submitted_at bigint not null default 0,
  reviewed_at bigint not null default 0,
  updated_at bigint not null
);

create index if not exists user_national_id_records_status_idx
  on user_national_id_records (status, deadline_at asc);

create index if not exists user_national_id_records_team_allowed_idx
  on user_national_id_records (team_allowed, deadline_at asc);
