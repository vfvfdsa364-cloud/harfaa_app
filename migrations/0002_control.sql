create table if not exists app_control (
  id integer primary key,
  fee_rate integer not null default 5,
  pin_hash text
);

insert into app_control (id, fee_rate)
values (1, 5)
on conflict (id) do nothing;
