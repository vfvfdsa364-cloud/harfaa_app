create table if not exists guest_visits (
  phone text primary key,
  used integer not null default 0
);

create table if not exists guest_visit_jobs (
  job_id text primary key,
  phone text not null
);
