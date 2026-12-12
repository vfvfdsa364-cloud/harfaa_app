-- HARFAA: Resident & Foreign Verification System
-- Adds encrypted passport storage, private document vault metadata, and auto-prune policy.

create table if not exists user_verifications (
  id text primary key,
  phone text not null unique,
  purpose text not null default 'customer' check (purpose in ('customer', 'captain')),
  nationality_type text not null default 'iraqi' check (nationality_type in ('iraqi', 'foreign')),
  passport_number text not null default '',
  passport_number_hash text unique,
  residency_expiry_date text not null default '',
  passport_image_path text not null default '',
  residency_image_path text not null default '',
  selfie_with_passport_path text not null default '',
  verification_status text not null default 'pending' check (verification_status in ('pending', 'approved', 'rejected')),
  rejection_reason text not null default '',
  device_hash text not null default '',
  approved_at bigint,
  rejected_at bigint,
  images_pruned_at bigint,
  created_at bigint not null,
  updated_at bigint not null
);

create index if not exists idx_user_verifications_status
  on user_verifications (nationality_type, verification_status, created_at desc);

create index if not exists idx_user_verifications_prune
  on user_verifications (verification_status, approved_at)
  where nationality_type = 'foreign' and verification_status = 'approved' and images_pruned_at is null;

create table if not exists private_verification_files (
  storage_path text primary key,
  phone text not null,
  slot text not null check (slot in ('passport', 'residency', 'selfie')),
  device_hash text not null default '',
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  byte_size integer not null check (byte_size > 0 and byte_size <= 5242880),
  cipher_payload text not null,
  created_at bigint not null
);

create index if not exists idx_private_verification_files_phone
  on private_verification_files (phone, slot, created_at desc);

alter table app_control
  add column if not exists auto_prune_foreign_passport_images boolean not null default false;
