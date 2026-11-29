create table if not exists job_messages (
  id text primary key,
  job_id text not null,
  sender text not null,
  kind text not null,
  body text not null,
  duration_ms integer not null default 0,
  created_at bigint not null
);

create index if not exists job_messages_job_idx on job_messages (job_id, created_at);
