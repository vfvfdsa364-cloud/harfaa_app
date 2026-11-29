create table if not exists vehicle_papers (
  phone text primary key,
  trade_id text not null,
  kind text not null,
  model text not null,
  color text not null,
  plate text not null,
  holder text not null,
  doc_name text not null,
  doc_data text not null,
  updated_at bigint not null
);
