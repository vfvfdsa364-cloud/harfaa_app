create table if not exists harfaa_member_codes (
  phone text not null,
  role text not null,
  code text not null unique,
  created_at bigint not null,
  primary key (phone, role)
);

create index if not exists harfaa_member_codes_code_idx
  on harfaa_member_codes (code);

create index if not exists harfaa_member_codes_role_created_idx
  on harfaa_member_codes (role, created_at desc);
