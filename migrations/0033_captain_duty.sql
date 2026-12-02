alter table captain_settings add column if not exists availability text not null default 'AVAILABLE';
alter table captain_settings add column if not exists active_order_id text not null default '';
