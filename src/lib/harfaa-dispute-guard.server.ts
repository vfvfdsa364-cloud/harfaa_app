import { randomBytes, randomUUID } from "node:crypto";
import type { Sql } from "@/lib/db";
import {
  calculateDisputeEntitlements,
  canCloseOrderWithDisputes,
  clampMoney,
  isDuplicateOpenDispute,
  isValidReasonCode,
  reasonLabelFor,
  sanitizeDisputeForViewer,
  TERMINAL_DISPUTE_STATUSES,
  type DisputeCaseView,
  type DisputeEvidenceKind,
  type DisputeStatus,
} from "@/lib/harfaa-dispute-guard";
import { toIraqiPhone } from "@/lib/phone";
import { consumeRate, isSafeDocumentDataUrl, type RateBucket } from "@/lib/security";

export const MAX_DISPUTE_ATTACHMENT_BYTES = 2 * 1024 * 1024;
const schemaReady = new WeakMap<object, Promise<void>>();
const disputeRate = new Map<string, RateBucket>();

function cleanText(raw: unknown, max: number): string {
  return String(raw ?? "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function validateAttachment(dataUrl: string, fileName: string, mimeType: string) {
  const cleanUrl = String(dataUrl ?? "").trim();
  if (!cleanUrl) return { dataUrl: "", mimeType: "", fileSize: 0, fileName: cleanText(fileName, 120) };
  if (cleanUrl.length > MAX_DISPUTE_ATTACHMENT_BYTES * 1.45) {
    throw new Error("حجم المرفق يتجاوز الحد المسموح (2MB).");
  }
  if (!isSafeDocumentDataUrl(cleanUrl)) {
    throw new Error("نوع المرفق غير مسموح. المسموح: JPG أو PNG أو WEBP أو PDF فقط.");
  }
  const detectedMime = cleanUrl.slice(5, cleanUrl.indexOf(";")).toLowerCase();
  const base64 = cleanUrl.slice(cleanUrl.indexOf(",") + 1);
  const byteSize = Math.floor((base64.length * 3) / 4);
  if (byteSize > MAX_DISPUTE_ATTACHMENT_BYTES) {
    throw new Error("حجم الملف يتجاوز 2 ميغابايت.");
  }
  return {
    dataUrl: cleanUrl,
    mimeType: detectedMime || cleanText(mimeType, 60),
    fileSize: byteSize,
    fileName: cleanText(fileName, 120),
  };
}

export async function ensureDisputeGuardTables(sql: Sql) {
  const { oncePerDb } = await import("@/lib/db-once");
  await oncePerDb(schemaReady, sql, async () => {
    await sql`
      create table if not exists dispute_cases (
        id text primary key,
        case_number text not null unique,
        order_id text not null,
        customer_phone text not null,
        captain_phone text not null default '',
        opened_by text not null,
        reason_code text not null,
        reason_label text not null,
        summary text not null default '',
        status text not null,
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
      )
    `;
    await sql`create index if not exists dispute_cases_order_idx on dispute_cases (order_id, created_at desc)`;
    await sql`create index if not exists dispute_cases_customer_idx on dispute_cases (customer_phone, created_at desc)`;
    await sql`create index if not exists dispute_cases_captain_idx on dispute_cases (captain_phone, created_at desc)`;
    await sql`create index if not exists dispute_cases_status_idx on dispute_cases (status, updated_at desc)`;
    await sql`
      create table if not exists dispute_evidence (
        id text primary key,
        dispute_id text not null references dispute_cases(id) on delete cascade,
        submitted_by_role text not null,
        submitted_by_phone text not null,
        kind text not null,
        title text not null,
        description text not null default '',
        file_name text not null default '',
        mime_type text not null default '',
        file_size integer not null default 0,
        data_url text not null default '',
        locked boolean not null default true,
        approved_at bigint not null default 0,
        created_at bigint not null
      )
    `;
    await sql`
      create table if not exists dispute_messages (
        id text primary key,
        dispute_id text not null references dispute_cases(id) on delete cascade,
        sender_role text not null,
        sender_phone text not null,
        visibility text not null default 'parties',
        body text not null,
        created_at bigint not null
      )
    `;
    await sql`
      create table if not exists dispute_decisions (
        id text primary key,
        dispute_id text not null references dispute_cases(id) on delete cascade,
        decision_type text not null,
        decided_by text not null,
        reasoning text not null,
        attendance_fee integer not null default 0,
        approved_materials_cost integer not null default 0,
        completed_work_value integer not null default 0,
        proven_defect_value integer not null default 0,
        captain_due integer not null default 0,
        customer_refund integer not null default 0,
        harfaa_commission integer not null default 0,
        execution_mode text not null,
        executed_at bigint not null default 0,
        created_at bigint not null
      )
    `;
    await sql`
      create table if not exists dispute_appeals (
        id text primary key,
        dispute_id text not null references dispute_cases(id) on delete cascade,
        appellant_role text not null,
        appellant_phone text not null,
        reason text not null,
        status text not null,
        owner_response text not null default '',
        created_at bigint not null,
        reviewed_at bigint not null default 0
      )
    `;
    await sql`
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
        payout_status text not null,
        reference text not null default '',
        created_at bigint not null,
        settled_at bigint not null default 0
      )
    `;
    await sql`
      create table if not exists customer_refunds (
        id text primary key,
        dispute_id text not null unique references dispute_cases(id) on delete cascade,
        order_id text not null,
        customer_phone text not null,
        amount integer not null default 0,
        refund_status text not null,
        reference text not null default '',
        created_at bigint not null,
        settled_at bigint not null default 0
      )
    `;
    await sql`
      create table if not exists dispute_audit_log (
        id text primary key,
        dispute_id text not null,
        actor_role text not null,
        actor_phone text not null,
        action text not null,
        details text not null default '',
        created_at bigint not null
      )
    `;
    await sql`
      create table if not exists dispute_policy_settings (
        id integer primary key,
        block_order_closure_on_open_dispute boolean not null default true,
        allow_duplicate_only_after_closed boolean not null default true,
        require_evidence_for_compensation boolean not null default true,
        max_attachment_bytes integer not null default 2097152,
        auto_escalate_hours integer not null default 24,
        require_owner_approval_for_payout boolean not null default true,
        updated_at bigint not null default 0
      )
    `;
    await sql`insert into dispute_policy_settings (id, updated_at) values (1, 0) on conflict (id) do nothing`;
  });
}

async function appendAudit(
  sql: Sql,
  disputeId: string,
  actorRole: string,
  actorPhone: string,
  action: string,
  details: string,
  now = Date.now(),
) {
  await sql`
    insert into dispute_audit_log (id, dispute_id, actor_role, actor_phone, action, details, created_at)
    values (${`da_${now}_${randomBytes(4).toString("hex")}`}, ${disputeId}, ${actorRole}, ${actorPhone}, ${action}, ${cleanText(details, 300)}, ${now})
  `;
}

async function notifySafe(
  sql: Sql,
  phones: string[],
  title: string,
  safeBody: string,
  url: string,
  caseTag: string,
) {
  const valid = [...new Set(phones.map((p) => toIraqiPhone(p)).filter(Boolean))];
  if (!valid.length) return;
  const now = Date.now();
  await sql`
    create table if not exists admin_notices (
      id text primary key,
      phone text not null,
      title text not null,
      body text not null,
      created_at bigint not null
    )
  `.catch(() => undefined);
  for (const phone of valid) {
    const id = `dsp-${caseTag}-${phone}-${now}`.slice(0, 80);
    await sql`
      insert into admin_notices (id, phone, title, body, created_at)
      values (${id}, ${phone}, ${cleanText(title, 80)}, ${cleanText(safeBody, 240)}, ${now})
      on conflict (id) do nothing
    `.catch(() => undefined);
  }
  void import("@/lib/push-dispatch.server")
    .then(({ alertPhones }) =>
      alertPhones(valid, {
        title: cleanText(title, 80),
        // Privacy requirement: never leak sensitive complaint text on lock screen
        body: "يوجد تحديث في مركز حماية الحقوق والنزاعات. افتح التطبيق للاطلاع.",
        url,
        tag: `harfaa-dispute-${caseTag}`,
      }),
    )
    .catch(() => undefined);
}

export async function readDisputePolicyServer(sql: Sql) {
  await ensureDisputeGuardTables(sql);
  const rows = await sql<{
    block_order_closure_on_open_dispute: boolean;
    allow_duplicate_only_after_closed: boolean;
    require_evidence_for_compensation: boolean;
    max_attachment_bytes: number;
    auto_escalate_hours: number;
    require_owner_approval_for_payout: boolean;
    updated_at: number;
  }>`select * from dispute_policy_settings where id = 1 limit 1`;
  const row = rows[0];
  return {
    blockOrderClosureOnOpenDispute: row ? Boolean(row.block_order_closure_on_open_dispute) : true,
    allowDuplicateOnlyAfterClosed: row ? Boolean(row.allow_duplicate_only_after_closed) : true,
    requireEvidenceForCompensation: row ? Boolean(row.require_evidence_for_compensation) : true,
    maxAttachmentBytes: row ? Number(row.max_attachment_bytes) : MAX_DISPUTE_ATTACHMENT_BYTES,
    autoEscalateHours: row ? Number(row.auto_escalate_hours) : 24,
    requireOwnerApprovalForPayout: row ? Boolean(row.require_owner_approval_for_payout) : true,
    updatedAt: row ? Number(row.updated_at) : 0,
  };
}

export async function verifyPartyActor(
  role: "customer" | "captain",
  phoneInput: string,
  deviceKey: string,
) {
  const cleanPhone = toIraqiPhone(phoneInput);
  const { readActor, openCustomer, openCaptain, requireActor } = await import("@/lib/access.server");
  const session = await readActor().catch(() => null);
  if (session?.phone && (!cleanPhone || session.phone === cleanPhone)) {
    if (role === "captain" && session.role !== "captain" && session.role !== "owner") {
      throw new Error("هذه العملية مخصصة للكابتن فقط.");
    }
    return { phone: session.phone, role };
  }
  if (!cleanPhone) throw new Error("رقم الهاتف غير صالح.");
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(deviceKey)) throw new Error("تعذر التحقق من الجهاز.");
  if (role === "captain") {
    const actor = await openCaptain(cleanPhone, deviceKey);
    if (actor.role !== "captain" && actor.role !== "owner") throw new Error("هذه العملية للكابتن فقط.");
    return { phone: actor.phone, role: "captain" as const };
  }
  try {
    const actor = await openCustomer(cleanPhone, deviceKey);
    return { phone: actor.phone, role: "customer" as const };
  } catch {
    const actor = await requireActor(deviceKey, cleanPhone);
    return { phone: actor.phone, role: "customer" as const };
  }
}

async function hydrateDisputeCase(sql: Sql, caseRow: Record<string, unknown>, includeAudit = false): Promise<DisputeCaseView> {
  const disputeId = String(caseRow.id);
  const [evidenceRows, messageRows, decisionRows, appealRows, auditRows] = await Promise.all([
    sql<{
      id: string;
      submitted_by_role: string;
      kind: string;
      title: string;
      description: string;
      file_name: string;
      mime_type: string;
      file_size: number;
      data_url: string;
      locked: boolean;
      approved_at: number;
      created_at: number;
    }>`
      select id, submitted_by_role, kind, title, description, file_name, mime_type, file_size, data_url, locked, approved_at, created_at
      from dispute_evidence where dispute_id = ${disputeId} order by created_at asc
    `,
    sql<{ id: string; sender_role: string; visibility: string; body: string; created_at: number }>`
      select id, sender_role, visibility, body, created_at
      from dispute_messages where dispute_id = ${disputeId} order by created_at asc
    `,
    sql<{
      id: string;
      decision_type: string;
      decided_by: string;
      reasoning: string;
      attendance_fee: number;
      approved_materials_cost: number;
      completed_work_value: number;
      proven_defect_value: number;
      captain_due: number;
      customer_refund: number;
      harfaa_commission: number;
      execution_mode: string;
      created_at: number;
    }>`
      select id, decision_type, decided_by, reasoning, attendance_fee, approved_materials_cost,
             completed_work_value, proven_defect_value, captain_due, customer_refund, harfaa_commission,
             execution_mode, created_at
      from dispute_decisions where dispute_id = ${disputeId} order by created_at desc
    `,
    sql<{
      id: string;
      appellant_role: string;
      reason: string;
      status: string;
      owner_response: string;
      created_at: number;
      reviewed_at: number;
    }>`
      select id, appellant_role, reason, status, owner_response, created_at, reviewed_at
      from dispute_appeals where dispute_id = ${disputeId} order by created_at desc
    `,
    includeAudit
      ? sql<{ id: string; actor_role: string; action: string; details: string; created_at: number }>`
          select id, actor_role, action, details, created_at
          from dispute_audit_log where dispute_id = ${disputeId} order by created_at desc limit 50
        `
      : Promise.resolve([]),
  ]);

  return {
    id: disputeId,
    caseNumber: String(caseRow.case_number),
    orderId: String(caseRow.order_id),
    customerPhone: String(caseRow.customer_phone),
    captainPhone: String(caseRow.captain_phone || ""),
    openedBy: caseRow.opened_by === "captain" ? "captain" : "customer",
    reasonCode: String(caseRow.reason_code),
    reasonLabel: String(caseRow.reason_label),
    summary: String(caseRow.summary || ""),
    status: String(caseRow.status) as DisputeStatus,
    orderStatusSnapshot: String(caseRow.order_status_snapshot || ""),
    orderStageSnapshot: String(caseRow.order_stage_snapshot || ""),
    tradeId: String(caseRow.trade_id || ""),
    cityId: String(caseRow.city_id || ""),
    agreedQuote: Number(caseRow.agreed_quote || 0),
    attendanceFee: Number(caseRow.attendance_fee || 0),
    approvedMaterialsCost: Number(caseRow.approved_materials_cost || 0),
    completedWorkValue: Number(caseRow.completed_work_value || 0),
    provenDefectValue: Number(caseRow.proven_defect_value || 0),
    claimedExtraAmount: Number(caseRow.claimed_extra_amount || 0),
    extraApprovedByCustomer: Boolean(caseRow.extra_approved_by_customer),
    materialsApprovedByCustomer: Boolean(caseRow.materials_approved_by_customer),
    paidOnline: Boolean(caseRow.paid_online),
    paidOnlineAmount: Number(caseRow.paid_online_amount || 0),
    settlementProposalNote: String(caseRow.settlement_proposal_note || ""),
    settlementCaptainAmount: Number(caseRow.settlement_captain_amount || 0),
    settlementCustomerRefund: Number(caseRow.settlement_customer_refund || 0),
    settlementCommissionAmount: Number(caseRow.settlement_commission_amount || 0),
    customerSettlementReply: (caseRow.customer_settlement_reply || "") as "" | "accepted" | "rejected",
    captainSettlementReply: (caseRow.captain_settlement_reply || "") as "" | "accepted" | "rejected",
    blocksOrderClosure: Boolean(caseRow.blocks_order_closure),
    finalCaptainAmount: Number(caseRow.final_captain_amount || 0),
    finalCustomerRefund: Number(caseRow.final_customer_refund || 0),
    finalCommissionAmount: Number(caseRow.final_commission_amount || 0),
    adminNote: String(caseRow.admin_note || ""),
    createdAt: Number(caseRow.created_at || 0),
    updatedAt: Number(caseRow.updated_at || 0),
    closedAt: Number(caseRow.closed_at || 0),
    evidence: evidenceRows.map((ev) => ({
      id: ev.id,
      submittedByRole: ev.submitted_by_role === "captain" ? "captain" : ev.submitted_by_role === "owner" ? "owner" : "customer",
      kind: (ev.kind || "note") as DisputeEvidenceKind,
      title: ev.title,
      description: ev.description,
      fileName: ev.file_name,
      mimeType: ev.mime_type,
      fileSize: Number(ev.file_size || 0),
      dataUrl: ev.data_url,
      locked: Boolean(ev.locked),
      approvedAt: Number(ev.approved_at || 0),
      createdAt: Number(ev.created_at || 0),
    })),
    messages: messageRows.map((msg) => ({
      id: msg.id,
      senderRole: msg.sender_role === "captain" ? "captain" : msg.sender_role === "owner" ? "owner" : "customer",
      visibility: (msg.visibility || "parties") as DisputeCaseView["messages"][number]["visibility"],
      body: msg.body,
      createdAt: Number(msg.created_at || 0),
    })),
    decisions: decisionRows.map((dec) => ({
      id: dec.id,
      decisionType: dec.decision_type,
      decidedBy: dec.decided_by,
      reasoning: dec.reasoning,
      attendanceFee: Number(dec.attendance_fee || 0),
      approvedMaterialsCost: Number(dec.approved_materials_cost || 0),
      completedWorkValue: Number(dec.completed_work_value || 0),
      provenDefectValue: Number(dec.proven_defect_value || 0),
      captainDue: Number(dec.captain_due || 0),
      customerRefund: Number(dec.customer_refund || 0),
      harfaaCommission: Number(dec.harfaa_commission || 0),
      executionMode: dec.execution_mode,
      createdAt: Number(dec.created_at || 0),
    })),
    appeals: appealRows.map((ap) => ({
      id: ap.id,
      appellantRole: ap.appellant_role === "captain" ? "captain" : "customer",
      reason: ap.reason,
      status: ap.status,
      ownerResponse: ap.owner_response,
      createdAt: Number(ap.created_at || 0),
      reviewedAt: Number(ap.reviewed_at || 0),
    })),
    auditLogs: includeAudit
      ? auditRows.map((au) => ({
          id: au.id,
          actorRole: au.actor_role,
          action: au.action,
          details: au.details,
          createdAt: Number(au.created_at || 0),
        }))
      : undefined,
  };
}

export async function assertOrderParticipant(
  sql: Sql,
  orderId: string,
  actorPhone: string,
  role: "customer" | "captain",
) {
  const rows = await sql<{
    id: string;
    trade_id: string;
    city_id: string;
    phone: string;
    owner_phone: string;
    status: string;
    stage: string;
    quote: number | null;
    payload: string;
    accepted_captain?: string;
  }>`
    select id, trade_id, city_id, phone, owner_phone, status, stage, quote, payload
    from live_jobs where id = ${orderId} limit 1
  `;
  const row = rows[0];
  if (!row) throw new Error("الطلب غير موجود.");
  let parsed: {
    phone?: string;
    ownerPhone?: string;
    makerId?: string | null;
    quote?: number | null;
    earned?: number | null;
    paidOnline?: boolean;
    paidOnlineAmount?: number;
  } = {};
  try {
    parsed = JSON.parse(row.payload || "{}") as typeof parsed;
  } catch {
    parsed = {};
  }
  const customerPhone = toIraqiPhone(row.owner_phone || row.phone || parsed.ownerPhone || parsed.phone || "");
  const captainPhone = toIraqiPhone(parsed.makerId || row.accepted_captain || "");

  if (role === "customer") {
    if (!customerPhone || customerPhone !== actorPhone) {
      throw new Error("غير مصرح لك بالوصول إلى طلب لا يخصك.");
    }
  } else {
    if (!captainPhone || captainPhone !== actorPhone) {
      throw new Error("غير مصرح لك بفتح نزاع على طلب لا يخصك.");
    }
  }

  return {
    orderId: row.id,
    tradeId: row.trade_id,
    cityId: row.city_id,
    status: row.status,
    stage: row.stage,
    quote: Number(parsed.earned ?? parsed.quote ?? row.quote ?? 0),
    customerPhone,
    captainPhone,
    paidOnline: Boolean(parsed.paidOnline),
    paidOnlineAmount: Number(parsed.paidOnlineAmount ?? 0),
  };
}

export async function openDisputeCaseServer(input: {
  orderId: string;
  role: "customer" | "captain";
  phone: string;
  deviceKey: string;
  reasonCode: string;
  details: string;
  attendanceFee?: number;
  materialsCost?: number;
  materialsApproved?: boolean;
  extraAmount?: number;
  extraApproved?: boolean;
  attachment?: { title?: string; kind?: DisputeEvidenceKind; fileName?: string; mimeType?: string; dataUrl?: string };
}) {
  const actor = await verifyPartyActor(input.role, input.phone, input.deviceKey);
  const now = Date.now();
  const limit = consumeRate(disputeRate, `open:${actor.phone}`, 8, 10 * 60 * 1000, now);
  if (!limit.ok) throw new Error("أرسلت عدة بلاغات متتالية. انتظر قليلاً.");

  if (!isValidReasonCode(actor.role, input.reasonCode)) {
    throw new Error("سبب النزاع غير صالح.");
  }
  const details = cleanText(input.details, 1500);
  if (details.length < 6) throw new Error("يرجى كتابة تفاصيل واضحة للنزاع (٦ أحرف على الأقل).");

  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await ensureDisputeGuardTables(sql);
  const policy = await readDisputePolicyServer(sql);

  const order = await assertOrderParticipant(sql, input.orderId, actor.phone, actor.role);

  const existing = await sql<{ id: string; status: string }>`
    select id, status from dispute_cases where order_id = ${order.orderId} order by created_at desc
  `;
  if (isDuplicateOpenDispute(existing, policy.allowDuplicateOnlyAfterClosed)) {
    throw new Error("يوجد نزاع مفتوح أو مسجل بالفعل لهذا الطلب ولا يمكن تكراره دون مبرر.");
  }

  const paidOnlineRows = await sql<{ gross_amount: number }>`
    select gross_amount from customer_wallet_payments where job_id = ${order.orderId} limit 1
  `.catch(() => []);
  const paidOnline = Boolean(paidOnlineRows[0] || order.paidOnline);
  const paidOnlineAmount = Number(paidOnlineRows[0]?.gross_amount ?? order.paidOnlineAmount ?? 0);

  const attachment = input.attachment?.dataUrl
    ? validateAttachment(
        input.attachment.dataUrl,
        input.attachment.fileName ?? "evidence",
        input.attachment.mimeType ?? "",
      )
    : null;

  const disputeId = `dsp_${now}_${randomBytes(4).toString("hex")}`;
  const year = new Date(now).getUTCFullYear();
  const caseNumber = `DSP-${year}-${randomBytes(3).toString("hex").toUpperCase()}`;
  const reasonLabel = reasonLabelFor(actor.role, input.reasonCode);
  const attendanceFee = actor.role === "captain" ? clampMoney(input.attendanceFee) : 0;
  const approvedMaterialsCost = actor.role === "captain" ? clampMoney(input.materialsCost) : 0;
  const claimedExtraAmount = actor.role === "captain" ? clampMoney(input.extraAmount) : 0;
  const initialStatus: DisputeStatus = attachment ? "NEW" : "EVIDENCE_PENDING";

  await sql`
    insert into dispute_cases (
      id, case_number, order_id, customer_phone, captain_phone, opened_by,
      reason_code, reason_label, summary, status, order_status_snapshot, order_stage_snapshot,
      trade_id, city_id, agreed_quote, attendance_fee, approved_materials_cost,
      completed_work_value, proven_defect_value, claimed_extra_amount,
      extra_approved_by_customer, materials_approved_by_customer,
      paid_online, paid_online_amount, blocks_order_closure,
      created_at, updated_at
    )
    values (
      ${disputeId}, ${caseNumber}, ${order.orderId}, ${order.customerPhone}, ${order.captainPhone}, ${actor.role},
      ${input.reasonCode}, ${reasonLabel}, ${details}, ${initialStatus}, ${order.status}, ${order.stage},
      ${order.tradeId}, ${order.cityId}, ${order.quote}, ${attendanceFee}, ${approvedMaterialsCost},
      ${order.quote}, ${0}, ${claimedExtraAmount},
      ${Boolean(input.extraApproved)}, ${Boolean(input.materialsApproved)},
      ${paidOnline}, ${paidOnlineAmount}, ${policy.blockOrderClosureOnOpenDispute},
      ${now}, ${now}
    )
  `;

  // Save complainant's full statement in role-private visibility so opposite party never sees private complaint text
  await sql`
    insert into dispute_messages (id, dispute_id, sender_role, sender_phone, visibility, body, created_at)
    values (
      ${`dm_${now}_${randomBytes(4).toString("hex")}`},
      ${disputeId},
      ${actor.role},
      ${actor.phone},
      ${actor.role === "customer" ? "customer_private" : "captain_private"},
      ${details},
      ${now}
    )
  `;

  if (attachment && attachment.dataUrl) {
    const kind: DisputeEvidenceKind =
      input.attachment?.kind && ["photo", "invoice", "agreement", "document", "note"].includes(input.attachment.kind)
        ? input.attachment.kind
        : "photo";
    await sql`
      insert into dispute_evidence (
        id, dispute_id, submitted_by_role, submitted_by_phone, kind, title, description,
        file_name, mime_type, file_size, data_url, locked, approved_at, created_at
      )
      values (
        ${`de_${now}_${randomBytes(4).toString("hex")}`},
        ${disputeId},
        ${actor.role},
        ${actor.phone},
        ${kind},
        ${cleanText(input.attachment?.title || "مرفق البلاغ الأولي", 100)},
        ${cleanText(reasonLabel, 140)},
        ${attachment.fileName},
        ${attachment.mimeType},
        ${attachment.fileSize},
        ${attachment.dataUrl},
        ${true},
        ${now},
        ${now}
      )
    `;
  }

  await appendAudit(sql, disputeId, actor.role, actor.phone, "OPEN_DISPUTE", `${caseNumber}: ${reasonLabel}`, now);

  // Notify counterparty cleanly without exposing private complainant details
  const counterparty = actor.role === "customer" ? order.captainPhone : order.customerPhone;
  const partyUrl = actor.role === "customer" ? `/captain/j/${order.orderId}` : "/requests";
  if (counterparty) {
    await notifySafe(
      sql,
      [counterparty],
      `فتح قضية رقم ${caseNumber}`,
      `تم فتح مراجعة في مركز حماية الحقوق للطلب (${reasonLabel}). أضف ردك أو أدلتك داخل التطبيق.`,
      partyUrl,
      caseNumber,
    );
  }
  const { ADMIN_PHONE } = await import("@/lib/admin-phone.server");
  await notifySafe(
    sql,
    [ADMIN_PHONE],
    `نزاع جديد ${caseNumber}`,
    `قضية جديدة (${reasonLabel}) بانتظار المتابعة في مركز حماية الحقوق.`,
    "/owner",
    `adm-${caseNumber}`,
  );

  const created = await sql`select * from dispute_cases where id = ${disputeId} limit 1`;
  return sanitizeDisputeForViewer(await hydrateDisputeCase(sql, created[0]!), actor.role);
}

export async function getDisputeForPartyServer(input: {
  disputeId?: string;
  orderId?: string;
  role: "customer" | "captain";
  phone: string;
  deviceKey: string;
}) {
  const actor = await verifyPartyActor(input.role, input.phone, input.deviceKey);
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await ensureDisputeGuardTables(sql);

  const rows = input.disputeId
    ? await sql<Record<string, unknown>>`select * from dispute_cases where id = ${input.disputeId} limit 1`
    : input.orderId
      ? await sql<Record<string, unknown>>`select * from dispute_cases where order_id = ${input.orderId} order by created_at desc limit 5`
      : [];

  const list: DisputeCaseView[] = [];
  for (const row of rows) {
    const ownerCheck =
      actor.role === "customer"
        ? String(row.customer_phone) === actor.phone
        : String(row.captain_phone) === actor.phone;
    if (!ownerCheck) {
      if (input.disputeId) throw new Error("غير مصرح لك بالاطلاع على نزاع لا يخصك.");
      continue;
    }
    list.push(sanitizeDisputeForViewer(await hydrateDisputeCase(sql, row), actor.role));
  }
  return list;
}

export async function appendDisputeEvidenceServer(input: {
  disputeId: string;
  role: "customer" | "captain";
  phone: string;
  deviceKey: string;
  kind: DisputeEvidenceKind;
  title: string;
  description: string;
  fileName?: string;
  mimeType?: string;
  dataUrl?: string;
}) {
  const actor = await verifyPartyActor(input.role, input.phone, input.deviceKey);
  const now = Date.now();
  const limit = consumeRate(disputeRate, `ev:${actor.phone}`, 15, 10 * 60 * 1000, now);
  if (!limit.ok) throw new Error("أرفقت أدلة كثيرة خلال وقت قصير.");

  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await ensureDisputeGuardTables(sql);

  const rows = await sql<Record<string, unknown>>`select * from dispute_cases where id = ${input.disputeId} limit 1`;
  const caseRow = rows[0];
  if (!caseRow) throw new Error("القضية غير موجودة.");
  const owns =
    actor.role === "customer"
      ? String(caseRow.customer_phone) === actor.phone
      : String(caseRow.captain_phone) === actor.phone;
  if (!owns) throw new Error("غير مصرح لك بإضافة أدلة لهذه القضية.");

  if (String(caseRow.status) === "CLOSED") {
    throw new Error("القضية مغلقة ولا تقبل مرفقات جديدة.");
  }

  const title = cleanText(input.title, 100);
  if (title.length < 2) throw new Error("اكتب عنواناً للدليل.");
  const description = cleanText(input.description, 600);
  const att = input.dataUrl
    ? validateAttachment(input.dataUrl, input.fileName ?? "attachment", input.mimeType ?? "")
    : { dataUrl: "", mimeType: "", fileSize: 0, fileName: "" };

  const evId = `de_${now}_${randomBytes(4).toString("hex")}`;
  const kind: DisputeEvidenceKind = ["photo", "invoice", "agreement", "document", "note"].includes(input.kind)
    ? input.kind
    : "document";

  await sql`
    insert into dispute_evidence (
      id, dispute_id, submitted_by_role, submitted_by_phone, kind, title, description,
      file_name, mime_type, file_size, data_url, locked, approved_at, created_at
    )
    values (
      ${evId}, ${input.disputeId}, ${actor.role}, ${actor.phone}, ${kind}, ${title}, ${description},
      ${att.fileName}, ${att.mimeType}, ${att.fileSize}, ${att.dataUrl}, ${true}, ${now}, ${now}
    )
  `;

  const nextStatus: DisputeStatus =
    caseRow.status === "EVIDENCE_PENDING" ||
    caseRow.status === "AWAITING_CUSTOMER" ||
    caseRow.status === "AWAITING_CAPTAIN"
      ? "UNDER_REVIEW"
      : (String(caseRow.status) as DisputeStatus);

  await sql`
    update dispute_cases set status = ${nextStatus}, updated_at = ${now}
    where id = ${input.disputeId}
  `;
  await appendAudit(sql, input.disputeId, actor.role, actor.phone, "APPEND_EVIDENCE", title, now);

  const otherPhone = actor.role === "customer" ? String(caseRow.captain_phone) : String(caseRow.customer_phone);
  if (otherPhone) {
    await notifySafe(
      sql,
      [otherPhone],
      `دليل جديد في القضية ${caseRow.case_number}`,
      `أضاف الطرف الآخر دليلاً موثقاً جديداً في القضية رقم ${caseRow.case_number}.`,
      actor.role === "customer" ? `/captain/j/${caseRow.order_id}` : "/requests",
      `ev-${evId}`,
    );
  }

  const updated = await sql<Record<string, unknown>>`select * from dispute_cases where id = ${input.disputeId} limit 1`;
  return sanitizeDisputeForViewer(await hydrateDisputeCase(sql, updated[0]!), actor.role);
}

/**
 * Explicit immutability guard: approved/locked evidence cannot be modified or deleted by any user.
 */
export async function attemptModifyLockedEvidenceServer(sql: Sql, evidenceId: string, actorPhone: string) {
  await ensureDisputeGuardTables(sql);
  const rows = await sql<{ id: string; dispute_id: string; locked: boolean }>`
    select id, dispute_id, locked from dispute_evidence where id = ${evidenceId} limit 1
  `;
  if (!rows[0]) throw new Error("الدليل غير موجود.");
  if (rows[0].locked) {
    await appendAudit(sql, rows[0].dispute_id, "party", actorPhone, "BLOCKED_EVIDENCE_MUTATION", `Refused edit on locked evidence ${evidenceId}`);
    throw new Error("الأدلة المعتمدة محمية ولا يمكن تعديلها أو حذفها؛ يمكنك إضافة دليل جديد موثق فقط.");
  }
}

export async function postDisputeMessageServer(input: {
  disputeId: string;
  role: "customer" | "captain";
  phone: string;
  deviceKey: string;
  body: string;
}) {
  const actor = await verifyPartyActor(input.role, input.phone, input.deviceKey);
  const body = cleanText(input.body, 1000);
  if (body.length < 2) throw new Error("اكتب رسالتك أولاً.");

  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await ensureDisputeGuardTables(sql);

  const rows = await sql<Record<string, unknown>>`select * from dispute_cases where id = ${input.disputeId} limit 1`;
  const caseRow = rows[0];
  if (!caseRow) throw new Error("القضية غير موجودة.");
  const owns =
    actor.role === "customer"
      ? String(caseRow.customer_phone) === actor.phone
      : String(caseRow.captain_phone) === actor.phone;
  if (!owns) throw new Error("غير مصرح لك بالمراسلة في هذه القضية.");
  if (String(caseRow.status) === "CLOSED") throw new Error("القضية مغلقة.");

  const now = Date.now();
  const msgId = `dm_${now}_${randomBytes(4).toString("hex")}`;
  await sql`
    insert into dispute_messages (id, dispute_id, sender_role, sender_phone, visibility, body, created_at)
    values (${msgId}, ${input.disputeId}, ${actor.role}, ${actor.phone}, 'parties', ${body}, ${now})
  `;

  const nextStatus =
    (actor.role === "customer" && caseRow.status === "AWAITING_CUSTOMER") ||
    (actor.role === "captain" && caseRow.status === "AWAITING_CAPTAIN")
      ? "UNDER_REVIEW"
      : String(caseRow.status);

  await sql`update dispute_cases set status = ${nextStatus}, updated_at = ${now} where id = ${input.disputeId}`;
  await appendAudit(sql, input.disputeId, actor.role, actor.phone, "PARTY_MESSAGE", "رسالة متبادلة في القضية", now);

  const otherPhone = actor.role === "customer" ? String(caseRow.captain_phone) : String(caseRow.customer_phone);
  if (otherPhone) {
    await notifySafe(
      sql,
      [otherPhone],
      `رد جديد في القضية ${caseRow.case_number}`,
      `وصل رد جديد من الطرف الآخر على القضية ${caseRow.case_number}.`,
      actor.role === "customer" ? `/captain/j/${caseRow.order_id}` : "/requests",
      `msg-${msgId}`,
    );
  }

  const updated = await sql<Record<string, unknown>>`select * from dispute_cases where id = ${input.disputeId} limit 1`;
  return sanitizeDisputeForViewer(await hydrateDisputeCase(sql, updated[0]!), actor.role);
}

export async function respondAmicableSettlementServer(input: {
  disputeId: string;
  role: "customer" | "captain";
  phone: string;
  deviceKey: string;
  accept: boolean;
  note?: string;
}) {
  const actor = await verifyPartyActor(input.role, input.phone, input.deviceKey);
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await ensureDisputeGuardTables(sql);

  const rows = await sql<Record<string, unknown>>`select * from dispute_cases where id = ${input.disputeId} limit 1`;
  const caseRow = rows[0];
  if (!caseRow) throw new Error("القضية غير موجودة.");
  const owns =
    actor.role === "customer"
      ? String(caseRow.customer_phone) === actor.phone
      : String(caseRow.captain_phone) === actor.phone;
  if (!owns) throw new Error("غير مصرح لك بالرد على هذه التسوية.");
  const rowStatus = String(caseRow.status);
  const canReplySettlement =
    rowStatus === "AMICABLE_SETTLEMENT" ||
    rowStatus === "NEW" ||
    rowStatus === "UNDER_REVIEW" ||
    rowStatus === "AWAITING_CUSTOMER" ||
    rowStatus === "AWAITING_CAPTAIN";
  if (!canReplySettlement) {
    throw new Error("لا توجد تسوية ودية مفتوحة للرد عليها الآن.");
  }

  const now = Date.now();
  const reply = input.accept ? "accepted" : "rejected";
  const nextCustomerReply = actor.role === "customer" ? reply : String(caseRow.customer_settlement_reply || "");
  const nextCaptainReply = actor.role === "captain" ? reply : String(caseRow.captain_settlement_reply || "");

  let nextStatus: DisputeStatus = "AMICABLE_SETTLEMENT";
  let blocksClosure = Boolean(caseRow.blocks_order_closure);

  if (!input.accept) {
    // Escalate to Harfaa Admin review
    nextStatus = "UNDER_REVIEW";
  } else if (nextCustomerReply === "accepted" && nextCaptainReply === "accepted") {
    // Mutual amicable agreement!
    nextStatus = "RESOLVED";
    blocksClosure = false;
  } else {
    nextStatus = actor.role === "customer" ? "AWAITING_CAPTAIN" : "AWAITING_CUSTOMER";
  }

  const settledCaptain = nextStatus === "RESOLVED" ? Number(caseRow.settlement_captain_amount || 0) : Number(caseRow.final_captain_amount || 0);
  const settledRefund = nextStatus === "RESOLVED" ? Number(caseRow.settlement_customer_refund || 0) : Number(caseRow.final_customer_refund || 0);
  const settledComm = nextStatus === "RESOLVED" ? Number(caseRow.settlement_commission_amount || 0) : Number(caseRow.final_commission_amount || 0);

  await sql`
    update dispute_cases set
      customer_settlement_reply = ${nextCustomerReply},
      captain_settlement_reply = ${nextCaptainReply},
      status = ${nextStatus},
      blocks_order_closure = ${blocksClosure},
      final_captain_amount = ${settledCaptain},
      final_customer_refund = ${settledRefund},
      final_commission_amount = ${settledComm},
      updated_at = ${now}
    where id = ${input.disputeId}
  `;

  if (nextStatus === "RESOLVED") {
    await sql`
      insert into dispute_decisions (
        id, dispute_id, decision_type, decided_by, reasoning,
        attendance_fee, approved_materials_cost, completed_work_value, proven_defect_value,
        captain_due, customer_refund, harfaa_commission, execution_mode, executed_at, created_at
      )
      values (
        ${`dec_${now}_${randomBytes(4).toString("hex")}`}, ${input.disputeId}, 'AMICABLE_SETTLEMENT', 'parties',
        ${cleanText(String(caseRow.settlement_proposal_note || "تسوية ودية بموافقة الطرفين"), 800)},
        ${Number(caseRow.attendance_fee || 0)}, ${Number(caseRow.approved_materials_cost || 0)}, ${Number(caseRow.completed_work_value || 0)}, ${Number(caseRow.proven_defect_value || 0)},
        ${settledCaptain}, ${settledRefund}, ${settledComm}, 'MANUAL_REVIEW', ${0}, ${now}
      )
    `.catch(() => undefined);
  }

  if (input.note) {
    await sql`
      insert into dispute_messages (id, dispute_id, sender_role, sender_phone, visibility, body, created_at)
      values (${`dm_${now}_${randomBytes(4).toString("hex")}`}, ${input.disputeId}, ${actor.role}, ${actor.phone}, 'parties', ${cleanText(input.note, 500)}, ${now})
    `;
  }

  await appendAudit(
    sql,
    input.disputeId,
    actor.role,
    actor.phone,
    input.accept ? "SETTLEMENT_ACCEPTED" : "SETTLEMENT_REJECTED",
    `الرد: ${reply} -> الحالة ${nextStatus}`,
    now,
  );

  const otherPhone = actor.role === "customer" ? String(caseRow.captain_phone) : String(caseRow.customer_phone);
  if (otherPhone) {
    await notifySafe(
      sql,
      [otherPhone],
      input.accept ? `موافقة على التسوية (${caseRow.case_number})` : `رفض التسوية (${caseRow.case_number})`,
      input.accept
        ? nextStatus === "RESOLVED"
          ? `وافق الطرفان على التسوية الودية للقضية ${caseRow.case_number}.`
          : `وافق الطرف الآخر على التسوية الودية. يرجى تأكيد موقفك.`
        : `رفض الطرف الآخر التسوية وانتقلت القضية ${caseRow.case_number} إلى مراجعة إدارة حرفة.`,
      actor.role === "customer" ? `/captain/j/${caseRow.order_id}` : "/requests",
      `set-${now}`,
    );
  }

  const updated = await sql<Record<string, unknown>>`select * from dispute_cases where id = ${input.disputeId} limit 1`;
  return sanitizeDisputeForViewer(await hydrateDisputeCase(sql, updated[0]!), actor.role);
}

export async function submitDisputeAppealServer(input: {
  disputeId: string;
  role: "customer" | "captain";
  phone: string;
  deviceKey: string;
  reason: string;
}) {
  const actor = await verifyPartyActor(input.role, input.phone, input.deviceKey);
  const reason = cleanText(input.reason, 1000);
  if (reason.length < 6) throw new Error("اكتب أسباب الاعتراض بوضوح (٦ أحرف على الأقل).");

  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await ensureDisputeGuardTables(sql);

  const rows = await sql<Record<string, unknown>>`select * from dispute_cases where id = ${input.disputeId} limit 1`;
  const caseRow = rows[0];
  if (!caseRow) throw new Error("القضية غير موجودة.");
  const owns =
    actor.role === "customer"
      ? String(caseRow.customer_phone) === actor.phone
      : String(caseRow.captain_phone) === actor.phone;
  if (!owns) throw new Error("غير مصرح لك بتقديم اعتراض على هذه القضية.");
  if (!["ADMIN_DECISION", "RESOLVED", "REJECTED"].includes(String(caseRow.status))) {
    throw new Error("يُسمح بالاعتراض بعد صدور القرار فقط.");
  }

  const now = Date.now();
  await sql`
    insert into dispute_appeals (id, dispute_id, appellant_role, appellant_phone, reason, status, created_at)
    values (${`ap_${now}_${randomBytes(4).toString("hex")}`}, ${input.disputeId}, ${actor.role}, ${actor.phone}, ${reason}, 'PENDING', ${now})
  `;
  await sql`
    update dispute_cases set status = 'APPEALED', blocks_order_closure = true, updated_at = ${now}
    where id = ${input.disputeId}
  `;
  await appendAudit(sql, input.disputeId, actor.role, actor.phone, "APPEAL_SUBMITTED", reason, now);

  const { ADMIN_PHONE } = await import("@/lib/admin-phone.server");
  await notifySafe(
    sql,
    [ADMIN_PHONE, String(caseRow.customer_phone), String(caseRow.captain_phone)],
    `اعتراض على قرار (${caseRow.case_number})`,
    `تم تسجيل اعتراض على قرار القضية ${caseRow.case_number} وأُحيل للمراجعة.`,
    "/owner",
    `ap-${now}`,
  );

  const updated = await sql<Record<string, unknown>>`select * from dispute_cases where id = ${input.disputeId} limit 1`;
  return sanitizeDisputeForViewer(await hydrateDisputeCase(sql, updated[0]!), actor.role);
}

// ======================= OWNER ADMIN ENGINE =======================

export async function readOwnerDisputeCenterServer() {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("disputes");
  await ensureDisputeGuardTables(sql);

  const [caseRows, policy, decisionsHistory, auditRows, compTotals, refundTotals] = await Promise.all([
    sql<Record<string, unknown>>`select * from dispute_cases order by updated_at desc limit 150`,
    readDisputePolicyServer(sql),
    sql<{
      id: string;
      dispute_id: string;
      decision_type: string;
      decided_by: string;
      reasoning: string;
      captain_due: number;
      customer_refund: number;
      harfaa_commission: number;
      execution_mode: string;
      created_at: number;
    }>`select id, dispute_id, decision_type, decided_by, reasoning, captain_due, customer_refund, harfaa_commission, execution_mode, created_at from dispute_decisions order by created_at desc limit 60`,
    sql<{ id: string; dispute_id: string; actor_role: string; action: string; details: string; created_at: number }>`
      select id, dispute_id, actor_role, action, details, created_at from dispute_audit_log order by created_at desc limit 80
    `,
    sql<{ total: number }>`select coalesce(sum(net_due), 0)::bigint as total from captain_compensation`,
    sql<{ total: number }>`select coalesce(sum(amount), 0)::bigint as total from customer_refunds`,
  ]);

  const cases: DisputeCaseView[] = [];
  for (const row of caseRows) {
    cases.push(await hydrateDisputeCase(sql, row, true));
  }

  const caseNumberById = new Map(cases.map((c) => [c.id, c.caseNumber]));

  const stats = {
    total: cases.length,
    newCount: cases.filter((c) => c.status === "NEW" || c.status === "EVIDENCE_PENDING").length,
    underReviewCount: cases.filter((c) => c.status === "UNDER_REVIEW" || c.status === "APPEALED").length,
    awaitingCustomerCount: cases.filter((c) => c.status === "AWAITING_CUSTOMER").length,
    awaitingCaptainCount: cases.filter((c) => c.status === "AWAITING_CAPTAIN").length,
    awaitingSettlementCount: cases.filter((c) => c.status === "AMICABLE_SETTLEMENT").length,
    resolvedCount: cases.filter((c) => TERMINAL_DISPUTE_STATUSES.has(c.status)).length,
    appealedCount: cases.filter((c) => c.status === "APPEALED").length,
    totalCaptainComp: Number(compTotals[0]?.total ?? 0),
    totalCustomerRefunds: Number(refundTotals[0]?.total ?? 0),
  };

  return {
    stats,
    cases,
    decisionsHistory: decisionsHistory.map((d) => ({
      id: d.id,
      disputeId: d.dispute_id,
      caseNumber: caseNumberById.get(d.dispute_id) ?? d.dispute_id,
      decisionType: d.decision_type,
      decidedBy: d.decided_by,
      reasoning: d.reasoning,
      captainDue: Number(d.captain_due || 0),
      customerRefund: Number(d.customer_refund || 0),
      harfaaCommission: Number(d.harfaa_commission || 0),
      executionMode: d.execution_mode,
      createdAt: Number(d.created_at || 0),
    })),
    auditTrail: auditRows.map((a) => ({
      id: a.id,
      disputeId: a.dispute_id,
      caseNumber: caseNumberById.get(a.dispute_id) ?? a.dispute_id,
      actorRole: a.actor_role,
      action: a.action,
      details: a.details,
      createdAt: Number(a.created_at || 0),
    })),
    policy,
  };
}

export async function ownerUpdateDisputeStageServer(input: {
  disputeId: string;
  status: DisputeStatus;
  note?: string;
  settlementProposalNote?: string;
  settlementCaptainAmount?: number;
  settlementCustomerRefund?: number;
  settlementCommissionAmount?: number;
}) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("disputes");
  await ensureDisputeGuardTables(sql);

  const rows = await sql<Record<string, unknown>>`select * from dispute_cases where id = ${input.disputeId} limit 1`;
  const caseRow = rows[0];
  if (!caseRow) throw new Error("القضية غير موجودة.");

  const now = Date.now();
  const note = cleanText(input.note ?? "", 800);
  const propNote = cleanText(input.settlementProposalNote ?? "", 800);

  await sql`
    update dispute_cases set
      status = ${input.status},
      settlement_proposal_note = case when ${propNote} <> '' then ${propNote} else settlement_proposal_note end,
      settlement_captain_amount = case when ${input.settlementCaptainAmount != null} then ${clampMoney(input.settlementCaptainAmount)} else settlement_captain_amount end,
      settlement_customer_refund = case when ${input.settlementCustomerRefund != null} then ${clampMoney(input.settlementCustomerRefund)} else settlement_customer_refund end,
      settlement_commission_amount = case when ${input.settlementCommissionAmount != null} then ${clampMoney(input.settlementCommissionAmount)} else settlement_commission_amount end,
      blocks_order_closure = ${!TERMINAL_DISPUTE_STATUSES.has(input.status)},
      closed_at = case when ${input.status === "CLOSED"} then ${now} else closed_at end,
      updated_at = ${now}
    where id = ${input.disputeId}
  `;

  if (note) {
    await sql`
      insert into dispute_messages (id, dispute_id, sender_role, sender_phone, visibility, body, created_at)
      values (${`dm_${now}_${randomBytes(4).toString("hex")}`}, ${input.disputeId}, 'owner', 'owner', 'parties', ${note}, ${now})
    `;
  }

  await appendAudit(sql, input.disputeId, "owner", "owner", "OWNER_STAGE_CHANGE", `الحالة: ${input.status} ${note}`, now);

  const phones = [String(caseRow.customer_phone), String(caseRow.captain_phone)];
  const eventTitle =
    input.status === "UNDER_REVIEW"
      ? "بدء مراجعة القضية"
      : input.status === "EVIDENCE_PENDING" || input.status === "AWAITING_CUSTOMER" || input.status === "AWAITING_CAPTAIN"
        ? "مطلوب أدلة أو رد إضافي"
        : input.status === "AMICABLE_SETTLEMENT"
          ? "عرض تسوية ودية"
          : input.status === "CLOSED"
            ? "إغلاق النزاع"
            : "تحديث القضية";

  await notifySafe(
    sql,
    input.status === "AWAITING_CUSTOMER" ? [String(caseRow.customer_phone)] : input.status === "AWAITING_CAPTAIN" ? [String(caseRow.captain_phone)] : phones,
    `${eventTitle} (${caseRow.case_number})`,
    note || propNote || `تم تحديث حالة القضية ${caseRow.case_number}.`,
    "/requests",
    `st-${now}`,
  );

  const updated = await sql<Record<string, unknown>>`select * from dispute_cases where id = ${input.disputeId} limit 1`;
  return hydrateDisputeCase(sql, updated[0]!, true);
}

export async function ownerIssueDisputeDecisionServer(input: {
  disputeId: string;
  outcome: "RESOLVED" | "REJECTED";
  reasoning: string;
  attendanceFee: number;
  approvedMaterialsCost: number;
  materialsApprovedByCustomer: boolean;
  completedWorkValue: number;
  provenDefectValue: number;
  extraAmount: number;
  extraApprovedByCustomer: boolean;
  adminNote?: string;
}) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  await requireOwner("disputes");
  const reasoning = cleanText(input.reasoning, 1200);
  if (reasoning.length < 5) throw new Error("يجب كتابة سبب القرار الإداري بوضوح.");

  const { withTransaction } = await import("@/lib/db");
  const result = await withTransaction(async (tx) => {
    await ensureDisputeGuardTables(tx);
    const rows = await tx<Record<string, unknown>>`
      select * from dispute_cases where id = ${input.disputeId} limit 1 for update
    `;
    const caseRow = rows[0];
    if (!caseRow) throw new Error("القضية غير موجودة.");

    const policy = await readDisputePolicyServer(tx);
    const evCountRows = await tx<{ n: number }>`
      select count(*)::int as n from dispute_evidence where dispute_id = ${input.disputeId}
    `;
    const hasEvidence = Number(evCountRows[0]?.n ?? 0) > 0;
    const paidOnline = Boolean(caseRow.paid_online);
    const paidOnlineAmount = Number(caseRow.paid_online_amount || 0);

    const calc = calculateDisputeEntitlements({
      agreedQuote: Number(caseRow.agreed_quote || 0),
      attendanceFee: input.attendanceFee,
      requestedMaterialsCost: input.approvedMaterialsCost,
      materialsApprovedByCustomer: input.materialsApprovedByCustomer,
      completedWorkValue: input.completedWorkValue,
      provenDefectValue: input.provenDefectValue,
      requestedExtraAmount: input.extraAmount,
      extraApprovedByCustomer: input.extraApprovedByCustomer,
      paidOnline,
      paidOnlineAmount,
      hasEvidence,
      requireEvidenceForCompensation: policy.requireEvidenceForCompensation,
      captainArrived: ["arrived", "work", "pay"].includes(String(caseRow.order_stage_snapshot)) || String(caseRow.reason_code) === "CANCELLED_AFTER_ARRIVAL",
      customerCancelledAfterArrival: String(caseRow.reason_code) === "CANCELLED_AFTER_ARRIVAL",
      decisionOutcome: input.outcome === "REJECTED" ? "REJECT" : "SETTLE",
    });

    const now = Date.now();
    const decisionId = `dec_${now}_${randomBytes(4).toString("hex")}`;
    let executedOnlineRefund = false;

    // Real wallet transfer ONLY if customer actually paid online via customer_wallet_payments and wasn't refunded already
    if (
      input.outcome === "RESOLVED" &&
      calc.executionMode === "WALLET_LEDGER" &&
      calc.customerRefund > 0
    ) {
      const custPhone = toIraqiPhone(String(caseRow.customer_phone));
      const txRef = `dsp-refund-${input.disputeId}`;
      const existingTx = await tx<{ id: string }>`
        select id from customer_wallet_tx where reference = ${txRef} limit 1
      `.catch(() => []);
      if (custPhone && !existingTx[0]) {
        await tx`
          insert into customer_wallet (phone, balance, updated_at)
          values (${custPhone}, ${0}, ${now})
          on conflict (phone) do nothing
        `;
        await tx`
          insert into customer_wallet_tx (id, phone, amount, kind, counter_phone, job_id, reference, note, created_at)
          values (${`ctx-${randomUUID().slice(0, 16)}`}, ${custPhone}, ${calc.customerRefund}, 'DISPUTE_REFUND', ${String(caseRow.captain_phone || "")}, ${String(caseRow.order_id)}, ${txRef}, ${`استرداد نزاع ${caseRow.case_number}`}, ${now})
        `;
        await tx`
          update customer_wallet set balance = balance + ${calc.customerRefund}, updated_at = ${now}
          where phone = ${custPhone}
        `;
        executedOnlineRefund = true;
      }
    }

    await tx`
      insert into dispute_decisions (
        id, dispute_id, decision_type, decided_by, reasoning,
        attendance_fee, approved_materials_cost, completed_work_value, proven_defect_value,
        captain_due, customer_refund, harfaa_commission, execution_mode, executed_at, created_at
      )
      values (
        ${decisionId}, ${input.disputeId}, ${input.outcome === "REJECTED" ? "REJECTED" : "ADMIN_DECISION"}, 'owner', ${reasoning},
        ${calc.attendanceDue}, ${calc.approvedMaterialsDue}, ${calc.completedWorkDue}, ${calc.provenDefectDeduction},
        ${calc.captainDue}, ${calc.customerRefund}, ${calc.harfaaCommission}, ${calc.executionMode},
        ${executedOnlineRefund ? now : 0}, ${now}
      )
    `;

    const compStatus =
      calc.captainDue <= 0
        ? "NONE"
        : calc.executionMode === "WALLET_LEDGER"
          ? "CREDITED_WALLET"
          : "MANUAL_REVIEW";

    await tx`
      insert into captain_compensation (
        id, dispute_id, order_id, captain_phone,
        attendance_fee, approved_materials_cost, completed_work_value, proven_defect_value,
        net_due, commission_due, payout_status, reference, created_at, settled_at
      )
      values (
        ${`cmp_${input.disputeId}`}, ${input.disputeId}, ${String(caseRow.order_id)}, ${String(caseRow.captain_phone || "")},
        ${calc.attendanceDue}, ${calc.approvedMaterialsDue}, ${calc.completedWorkDue}, ${calc.provenDefectDeduction},
        ${calc.captainDue}, ${calc.harfaaCommission}, ${compStatus}, ${`dsp-cmp-${caseRow.case_number}`}, ${now},
        ${compStatus === "NONE" ? now : 0}
      )
      on conflict (dispute_id) do update set
        attendance_fee = excluded.attendance_fee,
        approved_materials_cost = excluded.approved_materials_cost,
        completed_work_value = excluded.completed_work_value,
        proven_defect_value = excluded.proven_defect_value,
        net_due = excluded.net_due,
        commission_due = excluded.commission_due,
        payout_status = excluded.payout_status
    `;

    const refundStatus =
      calc.customerRefund <= 0
        ? "NONE"
        : executedOnlineRefund
          ? "CREDITED_WALLET"
          : "MANUAL_REVIEW";

    await tx`
      insert into customer_refunds (
        id, dispute_id, order_id, customer_phone, amount, refund_status, reference, created_at, settled_at
      )
      values (
        ${`crf_${input.disputeId}`}, ${input.disputeId}, ${String(caseRow.order_id)}, ${String(caseRow.customer_phone)},
        ${calc.customerRefund}, ${refundStatus}, ${`dsp-ref-${caseRow.case_number}`}, ${now},
        ${executedOnlineRefund ? now : 0}
      )
      on conflict (dispute_id) do update set
        amount = excluded.amount,
        refund_status = excluded.refund_status,
        settled_at = excluded.settled_at
    `;

    // Resolve pending appeals when owner issues decision
    await tx`
      update dispute_appeals
      set status = ${input.outcome === "REJECTED" ? "DISMISSED" : "MODIFIED"},
          owner_response = ${reasoning},
          reviewed_at = ${now}
      where dispute_id = ${input.disputeId} and status = 'PENDING'
    `;

    await tx`
      update dispute_cases set
        status = ${input.outcome},
        attendance_fee = ${calc.attendanceDue},
        approved_materials_cost = ${calc.approvedMaterialsDue},
        completed_work_value = ${calc.completedWorkDue},
        proven_defect_value = ${calc.provenDefectDeduction},
        final_captain_amount = ${calc.captainDue},
        final_customer_refund = ${calc.customerRefund},
        final_commission_amount = ${calc.harfaaCommission},
        admin_note = ${cleanText(input.adminNote ?? "", 600)},
        blocks_order_closure = ${false},
        updated_at = ${now}
      where id = ${input.disputeId}
    `;

    await appendAudit(
      tx,
      input.disputeId,
      "owner",
      "owner",
      "ADMIN_DECISION",
      `${input.outcome}: كابتن ${calc.captainDue} | استرداد ${calc.customerRefund} | عمولة ${calc.harfaaCommission} (${calc.executionMode})`,
      now,
    );

    const updated = await tx<Record<string, unknown>>`select * from dispute_cases where id = ${input.disputeId} limit 1`;
    return {
      caseView: await hydrateDisputeCase(tx, updated[0]!, true),
      warnings: calc.warnings,
      customerPhone: String(caseRow.customer_phone),
      captainPhone: String(caseRow.captain_phone || ""),
      caseNumber: String(caseRow.case_number),
    };
  });

  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await notifySafe(
    sql,
    [result.customerPhone, result.captainPhone],
    `صدر قرار في القضية ${result.caseNumber}`,
    `أصدرت إدارة حرفة قرارها النهائي في القضية ${result.caseNumber}. يمكنك مراجعة القرار أو الاعتراض عليه من داخل التطبيق.`,
    "/requests",
    `dec-${result.caseNumber}`,
  );

  return { ok: true as const, dispute: result.caseView, warnings: result.warnings };
}

export async function ownerSaveDisputePolicyServer(input: {
  blockOrderClosureOnOpenDispute: boolean;
  allowDuplicateOnlyAfterClosed: boolean;
  requireEvidenceForCompensation: boolean;
  autoEscalateHours: number;
  requireOwnerApprovalForPayout: boolean;
}) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("disputes");
  await ensureDisputeGuardTables(sql);
  const now = Date.now();
  const hours = Math.max(1, Math.min(168, Math.round(Number(input.autoEscalateHours) || 24)));

  await sql`
    insert into dispute_policy_settings (
      id, block_order_closure_on_open_dispute, allow_duplicate_only_after_closed,
      require_evidence_for_compensation, auto_escalate_hours, require_owner_approval_for_payout, updated_at
    )
    values (
      1, ${input.blockOrderClosureOnOpenDispute}, ${input.allowDuplicateOnlyAfterClosed},
      ${input.requireEvidenceForCompensation}, ${hours}, ${input.requireOwnerApprovalForPayout}, ${now}
    )
    on conflict (id) do update set
      block_order_closure_on_open_dispute = excluded.block_order_closure_on_open_dispute,
      allow_duplicate_only_after_closed = excluded.allow_duplicate_only_after_closed,
      require_evidence_for_compensation = excluded.require_evidence_for_compensation,
      auto_escalate_hours = excluded.auto_escalate_hours,
      require_owner_approval_for_payout = excluded.require_owner_approval_for_payout,
      updated_at = excluded.updated_at
  `;
  await appendAudit(sql, "POLICY", "owner", "owner", "UPDATE_POLICY", `blockClosure=${input.blockOrderClosureOnOpenDispute}`, now);
  return readDisputePolicyServer(sql);
}

/**
 * Integrates with Order Lifecycle without breaking normal orders:
 * prevents closing an order permanently when an active blocking dispute exists under policy.
 */
export async function assertOrderCanCloseServer(sql: Sql, orderId: string) {
  await ensureDisputeGuardTables(sql);
  const policy = await readDisputePolicyServer(sql);
  if (!policy.blockOrderClosureOnOpenDispute) return;
  const rows = await sql<{ status: string; blocks_order_closure: boolean }>`
    select status, blocks_order_closure from dispute_cases where order_id = ${orderId}
  `.catch(() => []);
  const allowed = canCloseOrderWithDisputes(
    rows.map((r) => ({ status: r.status, blocksOrderClosure: Boolean(r.blocks_order_closure) })),
    policy.blockOrderClosureOnOpenDispute,
  );
  if (!allowed) {
    throw new Error("يوجد نزاع مفتوح على هذا الطلب يمنع إغلاقه نهائياً قبل البتّ فيه.");
  }
}
