create table if not exists brand_mark (
  kind text primary key,
  image text not null,
  updated_at bigint not null
);
