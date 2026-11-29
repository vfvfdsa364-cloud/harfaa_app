create table if not exists captain_settings (
  captain_id text primary key,
  radar_enabled boolean not null default false,
  smart_alerts_enabled boolean not null default false,
  last_lat double precision,
  last_lng double precision,
  last_seen_at bigint,
  craft_id text not null default '',
  is_visible boolean not null default false
);

create table if not exists match_offers (
  id text primary key,
  order_id text not null,
  captain_id text not null,
  status text not null,
  created_at bigint not null,
  expires_at bigint not null
);

create index if not exists match_offers_order_idx on match_offers (order_id, status);
create index if not exists match_offers_captain_idx on match_offers (captain_id, status);

create table if not exists captain_rejections (
  captain_id text primary key,
  count integer not null default 0,
  blocked_until bigint
);

create table if not exists match_state (
  order_id text primary key,
  status text not null,
  captain_id text not null default '',
  skipped text not null default '[]',
  missed boolean not null default false,
  updated_at bigint not null
);
