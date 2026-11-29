alter table app_control add column if not exists customer_wipe bigint not null default 0;
alter table app_control add column if not exists captain_wipe bigint not null default 0;
