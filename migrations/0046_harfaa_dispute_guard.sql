-- HARFAA DISPUTE GUARD (مركز حماية الحقوق والنزاعات)
-- Additive schema only: preserves all existing tables and data.

create table if not exists dispute_cases (
  id text primary key,
  case_number text not null unique,
  order_id text not null,
  customer_phone text not null,
  captain_phone text not null default '',
  opened_by text not null check (opened_by in ('customer', 'captain')),
  reason_code text not null,
  reason_label text not null,
  summary text not null default '',
  status text not null check (
    status in (
      'NEW',
      'EVIDENCE_PENDING',
      'UNDER_REVIEW',
      'AMICABLE_SETTLEMENT',
      'AWAITING_CUSTOMER',
      'AWAITING_CAPTAIN',
      'ADMIN_DECISION',
      'RESOLVED',
      'REJECTED',
      'APPEALED',
      'CLOSED'
    )
  ),
  order_status_snapshot text not null default '',
  order_stage_snapshot text not null default '',
  trade_id text not null default '',
  city_id text not null default '',
  agreed_quote integer not null default 0,
  attendance_fee integer not null default 0,
  approved_materials_cost integer not null default 0,
  completed_work_value integer not null default 0,
  proven_defect_value integer not null default 0,
  claimed_extra_amount integer not null default 0,
  extra_approved_by_customer boolean not null default false,
  materials_approved_by_customer boolean not null default false,
  paid_online boolean not null default false,
  paid_online_amount integer not null default 0,
  settlement_proposal_note text not null default '',
  settlement_captain_amount integer not null default 0,
  settlement_customer_refund integer not null default 0,
  settlement_commission_amount integer not null default 0,
  customer_settlement_reply text not null default '',
  captain_settlement_reply text not null default '',
  blocks_order_closure boolean not null default true,
  final_captain_amount integer not null default 0,
  final_customer_refund integer not null default 0,
  final_commission_amount integer not null default 0,
  admin_note text not null default '',
  created_at bigint not null,
  updated_at bigint not null,
  closed_at bigint not null default 0
);

create index if not exists dispute_cases_order_idx on dispute_cases (order_id, created_at desc);
create index if not exists dispute_cases_customer_idx on dispute_cases (customer_phone, created_at desc);
create index if not exists dispute_cases_captain_idx on dispute_cases (captain_phone, created_at desc);
create index if not exists dispute_cases_status_idx on dispute_cases (status, updated_at desc);

create table if not exists dispute_evidence (
  id text primary key,
  dispute_id text not null references dispute_cases(id) on delete cascade,
  submitted_by_role text not null check (submitted_by_role in ('customer', 'captain', 'owner')),
  submitted_by_phone text not null,
  kind text not null check (kind in ('photo', 'invoice', 'agreement', 'document', 'note')),
  title text not null,
  description text not null default '',
  file_name text not null default '',
  mime_type text not null default '',
  file_size integer not null default 0,
  data_url text not null default '',
  locked boolean not null default true,
  approved_at bigint not null default 0,
  created_at bigint not null
);

create index if not exists dispute_evidence_case_idx on dispute_evidence (dispute_id, created_at asc);

create table if not exists dispute_messages (
  id text primary key,
  dispute_id text not null references dispute_cases(id) on delete cascade,
  sender_role text not null check (sender_role in ('customer', 'captain', 'owner')),
  sender_phone text not null,
  visibility text not null default 'parties' check (
    visibility in ('parties', 'customer_private', 'captain_private', 'owner_only')
  ),
  body text not null,
  created_at bigint not null
);

create index if not exists dispute_messages_case_idx on dispute_messages (dispute_id, created_at asc);

create table if not exists dispute_decisions (
  id text primary key,
  dispute_id text not null references dispute_cases(id) on delete cascade,
  decision_type text not null check (
    decision_type in ('PROPOSED_SETTLEMENT', 'ADMIN_DECISION', 'APPEAL_REVIEW', 'REJECTED')
  ),
  decided_by text not null,
  reasoning text not null,
  attendance_fee integer not null default 0,
  approved_materials_cost integer not null default 0,
  completed_work_value integer not null default 0,
  proven_defect_value integer not null default 0,
  captain_due integer not null default 0,
  customer_refund integer not null default 0,
  harfaa_commission integer not null default 0,
  execution_mode text not null check (execution_mode in ('NO_TRANSFER', 'WALLET_LEDGER', 'MANUAL_REVIEW')),
  executed_at bigint not null default 0,
  created_at bigint not null
);

create index if not exists dispute_decisions_case_idx on dispute_decisions (dispute_id, created_at desc);

create table if not exists dispute_appeals (
  id text primary key,
  dispute_id text not null references dispute_cases(id) on delete cascade,
  appellant_role text not null check (appellant_role in ('customer', 'captain')),
  appellant_phone text not null,
  reason text not null,
  status text not null check (status in ('PENDING', 'UPHELD', 'MODIFIED', 'DISMISSED')),
  owner_response text not null default '',
  created_at bigint not null,
  reviewed_at bigint not null default 0
);

create index if not exists dispute_appeals_case_idx on dispute_appeals (dispute_id, created_at desc);

create table if not exists captain_compensation (
  id text primary key,
  dispute_id text not null unique references dispute_cases(id) on delete cascade,
  order_id text not null,
  captain_phone text not null,
  attendance_fee integer not null default 0,
  approved_materials_cost integer not null default 0,
  completed_work_value integer not null default 0,
  proven_defect_value integer not null default 0,
  net_due integer not null default 0,
  commission_due integer not null default 0,
  payout_status text not null check (payout_status in ('NONE', 'CREDITED_WALLET', 'MANUAL_REVIEW')),
  reference text not null default '',
  created_at bigint not null,
  settled_at bigint not null default 0
);

create index if not exists captain_compensation_phone_idx on captain_compensation (captain_phone, created_at desc);

create table if not exists customer_refunds (
  id text primary key,
  dispute_id text not null unique references dispute_cases(id) on delete cascade,
  order_id text not null,
  customer_phone text not null,
  amount integer not null default 0,
  refund_status text not null check (refund_status in ('NONE', 'CREDITED_WALLET', 'MANUAL_REVIEW')),
  reference text not null default '',
  created_at bigint not null,
  settled_at bigint not null default 0
);

create index if not exists customer_refunds_phone_idx on customer_refunds (customer_phone, created_at desc);

create table if not exists dispute_audit_log (
  id text primary key,
  dispute_id text not null,
  actor_role text not null,
  actor_phone text not null,
  action text not null,
  details text not null default '',
  created_at bigint not null
);

create index if not exists dispute_audit_log_case_idx on dispute_audit_log (dispute_id, created_at desc);

create table if not exists dispute_policy_settings (
  id integer primary key check (id = 1),
  block_order_closure_on_open_dispute boolean not null default true,
  allow_duplicate_only_after_closed boolean not null default true,
  require_evidence_for_compensation boolean not null default true,
  max_attachment_bytes integer not null default 2097152,
  auto_escalate_hours integer not null default 24,
  require_owner_approval_for_payout boolean not null default true,
  updated_at bigint not null default 0
);

insert into dispute_policy_settings (id, updated_at)
values (1, 0)
on conflict (id) do nothing;
