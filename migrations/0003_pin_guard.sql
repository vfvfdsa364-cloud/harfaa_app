create table if not exists pin_guard (
  id integer primary key,
  fails integer not null default 0,
  locked_until bigint not null default 0
);

insert into pin_guard (id, fails, locked_until)
values (1, 0, 0)
on conflict (id) do nothing;
