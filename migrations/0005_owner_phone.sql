alter table live_jobs add column if not exists owner_phone text not null default '';
update live_jobs set owner_phone = phone where owner_phone = '' and phone <> '';
