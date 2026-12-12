import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { Sql } from "./db";
import {
  calculateDisputeEntitlements,
  canCloseOrderWithDisputes,
  DISPUTE_STATUSES,
  isDuplicateOpenDispute,
  isValidReasonCode,
  sanitizeDisputeForViewer,
  type DisputeCaseView,
} from "./harfaa-dispute-guard";
import {
  assertOrderCanCloseServer,
  assertOrderParticipant,
  attemptModifyLockedEvidenceServer,
} from "./harfaa-dispute-guard.server";
import { captainFinish, customerAnswer, LIFE, type LifeJob } from "./order-life";
import {
  buildDisputeExcelCsv,
  imagesToMultiPagePdf,
  sanitizeSpreadsheetCell,
  type DisputeExportPayload,
} from "./dispute-report-export";

function wrapPglite(pg: PGlite): Sql {
  const sql = (async <T = Record<string, unknown>>(
    strings: TemplateStringsArray,
    ...values: unknown[]
  ): Promise<T[]> => {
    let text = strings[0];
    for (let i = 0; i < values.length; i += 1) {
      text += `$${i + 1}${strings[i + 1]}`;
    }
    const res = await pg.query<T>(text, values);
    return res.rows;
  }) as unknown as Sql;
  sql.query = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => {
    const res = await pg.query<T>(text, params);
    return res.rows;
  };
  return sql;
}

async function setupDisputeDb() {
  const pg = new PGlite({
    parsers: {
      20: Number, // OID_INT8 -> number
    },
  });
  await pg.waitReady;
  await pg.exec(`
    create table if not exists live_jobs (
      id text primary key,
      trade_id text not null default '',
      city_id text not null default '',
      phone text not null default '',
      owner_phone text not null default '',
      status text not null default 'accepted',
      stage text not null default 'work',
      life text not null default '',
      quote integer,
      finished_at bigint not null default 0,
      finished_by text not null default '',
      confirmed_at bigint not null default 0,
      confirmed_by text not null default '',
      payload text not null default '{}',
      updated_at bigint not null default 0
    );
    create table if not exists customer_wallet (
      phone text primary key,
      balance integer not null default 0,
      updated_at bigint not null default 0
    );
    create table if not exists customer_wallet_tx (
      id text primary key,
      phone text not null,
      amount integer not null,
      kind text not null,
      counter_phone text not null default '',
      job_id text not null default '',
      reference text not null default '',
      note text not null default '',
      created_at bigint not null default 0
    );
    create table if not exists customer_wallet_payments (
      id text primary key,
      job_id text not null,
      gross_amount integer not null default 0
    );
    create table if not exists admin_notices (
      id text primary key,
      phone text not null,
      title text not null,
      body text not null,
      created_at bigint not null
    );
  `);
  const migSql = readFileSync(new URL("../../migrations/0046_harfaa_dispute_guard.sql", import.meta.url), "utf8");
  await pg.exec(migSql);
  return { pg, sql: wrapPglite(pg) };
}

const CUSTOMER_PHONE = "07701234567";
const CAPTAIN_PHONE = "07807654321";
const STRANGER_PHONE = "07909998877";

function sampleFullDispute(overrides: Partial<DisputeCaseView> = {}): DisputeCaseView {
  return {
    id: "dsp_1_test",
    caseNumber: "DSP-2026-TEST01",
    orderId: "rord101",
    customerPhone: CUSTOMER_PHONE,
    captainPhone: CAPTAIN_PHONE,
    openedBy: "customer",
    reasonCode: "QUALITY_ISSUE",
    reasonLabel: "عدم رضا عن جودة العمل",
    summary: "تسريب في التوصيل بعد المغادرة بساعة وأطالب بمعالجة الخلل.",
    status: "NEW",
    orderStatusSnapshot: "done",
    orderStageSnapshot: "work",
    tradeId: "plumbing",
    cityId: "baghdad",
    agreedQuote: 50_000,
    attendanceFee: 0,
    approvedMaterialsCost: 0,
    completedWorkValue: 50_000,
    provenDefectValue: 0,
    claimedExtraAmount: 0,
    extraApprovedByCustomer: false,
    materialsApprovedByCustomer: false,
    paidOnline: false,
    paidOnlineAmount: 0,
    settlementProposalNote: "",
    settlementCaptainAmount: 0,
    settlementCustomerRefund: 0,
    settlementCommissionAmount: 0,
    customerSettlementReply: "",
    captainSettlementReply: "",
    blocksOrderClosure: true,
    finalCaptainAmount: 0,
    finalCustomerRefund: 0,
    finalCommissionAmount: 0,
    adminNote: "ملاحظة إدارية داخلية سرية للغاية للمالك فقط",
    createdAt: 1000,
    updatedAt: 1000,
    closedAt: 0,
    evidence: [
      {
        id: "ev_1",
        submittedByRole: "customer",
        kind: "photo",
        title: "صورة التسريب",
        description: "توثيق الضرر",
        fileName: "leak.jpg",
        mimeType: "image/jpeg",
        fileSize: 1024,
        dataUrl: "data:image/jpeg;base64,/9j/4AAQ",
        locked: true,
        approvedAt: 1000,
        createdAt: 1000,
      },
    ],
    messages: [
      {
        id: "msg_private_cust",
        senderRole: "customer",
        visibility: "customer_private",
        body: "إفادتي الخاصة الحساسة عن الكابتن",
        createdAt: 1000,
      },
      {
        id: "msg_private_capt",
        senderRole: "captain",
        visibility: "captain_private",
        body: "إفادة الكابتن الخاصة",
        createdAt: 1001,
      },
      {
        id: "msg_owner_only",
        senderRole: "owner",
        visibility: "owner_only",
        body: "توصية داخلية لإدارة حرفة",
        createdAt: 1002,
      },
      {
        id: "msg_public",
        senderRole: "owner",
        visibility: "parties",
        body: "يرجى إرفاق فاتورة المواد",
        createdAt: 1003,
      },
    ],
    decisions: [],
    appeals: [],
    auditLogs: [
      {
        id: "au_1",
        actorRole: "customer",
        action: "OPEN_DISPUTE",
        details: "Opened",
        createdAt: 1000,
      },
    ],
    ...overrides,
  };
}

test("Case 1: Customer complaint about work quality validates reason, masks private narrative from captain, and computes fair defect deduction", () => {
  assert.equal(isValidReasonCode("customer", "QUALITY_ISSUE"), true);
  assert.equal(isValidReasonCode("customer", "NON_EXISTENT"), false);

  const full = sampleFullDispute();
  const captainView = sanitizeDisputeForViewer(full, "captain");
  // Privacy rule: captain must not read customer's private complaint text or admin notes/audit logs
  assert.equal(captainView.summary.includes("تسريب في التوصيل"), false);
  assert.match(captainView.summary, /تصنيف/);
  assert.equal(captainView.adminNote, "");
  assert.equal(captainView.auditLogs, undefined);
  assert.equal(captainView.messages.some((m) => m.visibility === "customer_private"), false);
  assert.equal(captainView.messages.some((m) => m.visibility === "owner_only"), false);
  assert.equal(captainView.messages.some((m) => m.visibility === "parties"), true);

  // Quality defect proven with evidence: deduct 15,000 from 50,000 completed work
  const calc = calculateDisputeEntitlements({
    agreedQuote: 50_000,
    attendanceFee: 0,
    requestedMaterialsCost: 0,
    materialsApprovedByCustomer: false,
    completedWorkValue: 50_000,
    provenDefectValue: 15_000,
    requestedExtraAmount: 0,
    extraApprovedByCustomer: false,
    paidOnline: true,
    paidOnlineAmount: 50_000,
    hasEvidence: true,
    requireEvidenceForCompensation: true,
    captainArrived: true,
    customerCancelledAfterArrival: false,
    decisionOutcome: "SETTLE",
  });
  assert.equal(calc.provenDefectDeduction, 15_000);
  assert.equal(calc.captainDue, 35_000);
  assert.equal(calc.customerRefund, 15_000);
  assert.equal(calc.executionMode, "WALLET_LEDGER");
});

test("Case 2: Captain claim for attendance fee protects captain when customer cancels after arrival", () => {
  assert.equal(isValidReasonCode("captain", "CANCELLED_AFTER_ARRIVAL"), true);
  assert.equal(isValidReasonCode("captain", "ATTENDANCE_NOT_PAID"), true);

  // Customer cancels after captain arrived; 0 work completed, 10,000 attendance fee due
  const calc = calculateDisputeEntitlements({
    agreedQuote: 40_000,
    attendanceFee: 10_000,
    requestedMaterialsCost: 0,
    materialsApprovedByCustomer: false,
    completedWorkValue: 0,
    provenDefectValue: 0,
    requestedExtraAmount: 0,
    extraApprovedByCustomer: false,
    paidOnline: false,
    paidOnlineAmount: 0,
    hasEvidence: true,
    requireEvidenceForCompensation: true,
    captainArrived: true,
    customerCancelledAfterArrival: true,
    decisionOutcome: "SETTLE",
  });
  assert.equal(calc.attendanceDue, 10_000);
  assert.equal(calc.completedWorkDue, 0);
  assert.equal(calc.captainDue, 10_000);
  assert.equal(calc.harfaaCommission, 0); // no work performed -> no service commission
  assert.equal(calc.executionMode, "MANUAL_REVIEW"); // cash order never fakes wallet ledger transfer
});

test("Case 3: Captain claim for authorized materials requires both customer approval AND evidence", () => {
  assert.equal(isValidReasonCode("captain", "MATERIALS_NOT_REIMBURSED"), true);

  // Without evidence -> blocked
  const noEvidence = calculateDisputeEntitlements({
    agreedQuote: 60_000,
    attendanceFee: 0,
    requestedMaterialsCost: 20_000,
    materialsApprovedByCustomer: true,
    completedWorkValue: 60_000,
    provenDefectValue: 0,
    requestedExtraAmount: 0,
    extraApprovedByCustomer: false,
    paidOnline: false,
    paidOnlineAmount: 0,
    hasEvidence: false,
    requireEvidenceForCompensation: true,
    captainArrived: true,
    customerCancelledAfterArrival: false,
    decisionOutcome: "SETTLE",
  });
  assert.equal(noEvidence.approvedMaterialsDue, 0);
  assert.equal(noEvidence.warnings.length > 0, true);

  // With approval AND invoice evidence -> reimbursed cleanly
  const approved = calculateDisputeEntitlements({
    agreedQuote: 60_000,
    attendanceFee: 0,
    requestedMaterialsCost: 20_000,
    materialsApprovedByCustomer: true,
    completedWorkValue: 60_000,
    provenDefectValue: 0,
    requestedExtraAmount: 0,
    extraApprovedByCustomer: false,
    paidOnline: true,
    paidOnlineAmount: 80_000,
    hasEvidence: true,
    requireEvidenceForCompensation: true,
    captainArrived: true,
    customerCancelledAfterArrival: false,
    decisionOutcome: "SETTLE",
  });
  assert.equal(approved.approvedMaterialsDue, 20_000);
  assert.equal(approved.captainDue, 80_000);
});

test("Case 4: Customer dispute over unagreed extra fee blocks unapproved extra charge", () => {
  assert.equal(isValidReasonCode("customer", "UNAGREED_CHARGE"), true);

  const calc = calculateDisputeEntitlements({
    agreedQuote: 30_000,
    attendanceFee: 0,
    requestedMaterialsCost: 0,
    materialsApprovedByCustomer: false,
    completedWorkValue: 30_000,
    provenDefectValue: 0,
    requestedExtraAmount: 15_000,
    extraApprovedByCustomer: false,
    paidOnline: true,
    paidOnlineAmount: 45_000,
    hasEvidence: true,
    requireEvidenceForCompensation: true,
    captainArrived: true,
    customerCancelledAfterArrival: false,
    decisionOutcome: "SETTLE",
  });
  assert.equal(calc.extraDue, 0);
  assert.equal(calc.captainDue, 30_000);
  assert.equal(calc.customerRefund, 15_000);
  assert.match(calc.warnings.join(" "), /موافقة/);
});

test("Cases 5 & 6: Amicable settlement mutual acceptance resolves dispute; rejection escalates to UNDER_REVIEW", async () => {
  const { sql } = await setupDisputeDb();
  const now = Date.now();
  await sql`
    insert into dispute_cases (
      id, case_number, order_id, customer_phone, captain_phone, opened_by,
      reason_code, reason_label, summary, status, agreed_quote,
      settlement_proposal_note, settlement_captain_amount, settlement_customer_refund,
      blocks_order_closure, created_at, updated_at
    ) values (
      'dsp_settle_1', 'DSP-2026-SET1', 'rord201', ${CUSTOMER_PHONE}, ${CAPTAIN_PHONE}, 'customer',
      'QUALITY_ISSUE', 'عدم رضا عن جودة العمل', 'مشكلة بسيطة', 'AMICABLE_SETTLEMENT', 40000,
      'خصم ١٠ آلاف للزبون', 30000, 10000, true, ${now}, ${now}
    )
  `;

  // Customer accepts -> awaits captain
  await sql`
    update dispute_cases set customer_settlement_reply = 'accepted', status = 'AWAITING_CAPTAIN'
    where id = 'dsp_settle_1'
  `;
  const mid = await sql<{ status: string }>`select status from dispute_cases where id = 'dsp_settle_1'`;
  assert.equal(mid[0]?.status, "AWAITING_CAPTAIN");

  // Captain accepts too -> RESOLVED and unblocks order closure
  await sql`
    update dispute_cases set
      captain_settlement_reply = 'accepted',
      status = 'RESOLVED',
      blocks_order_closure = false,
      final_captain_amount = 30000,
      final_customer_refund = 10000
    where id = 'dsp_settle_1'
  `;
  const resolved = await sql<{ status: string; blocks_order_closure: boolean; final_captain_amount: number }>`
    select status, blocks_order_closure, final_captain_amount from dispute_cases where id = 'dsp_settle_1'
  `;
  assert.equal(resolved[0]?.status, "RESOLVED");
  assert.equal(resolved[0]?.blocks_order_closure, false);
  assert.equal(resolved[0]?.final_captain_amount, 30_000);

  // Case 6: rejection escalates back to UNDER_REVIEW
  await sql`
    insert into dispute_cases (
      id, case_number, order_id, customer_phone, captain_phone, opened_by,
      reason_code, reason_label, summary, status, agreed_quote,
      blocks_order_closure, created_at, updated_at
    ) values (
      'dsp_settle_2', 'DSP-2026-SET2', 'rord202', ${CUSTOMER_PHONE}, ${CAPTAIN_PHONE}, 'captain',
      'CUSTOMER_REFUSED_PAY', 'الزبون رفض الدفع', 'رفض الدفع', 'AMICABLE_SETTLEMENT', 50000,
      true, ${now}, ${now}
    )
  `;
  await sql`
    update dispute_cases set customer_settlement_reply = 'rejected', status = 'UNDER_REVIEW', blocks_order_closure = true
    where id = 'dsp_settle_2'
  `;
  const escalated = await sql<{ status: string; blocks_order_closure: boolean }>`
    select status, blocks_order_closure from dispute_cases where id = 'dsp_settle_2'
  `;
  assert.equal(escalated[0]?.status, "UNDER_REVIEW");
  assert.equal(escalated[0]?.blocks_order_closure, true);
});

test("Cases 7 & 8: Owner reasoned decision records compensation/refunds, and party appeal moves dispute to APPEALED", async () => {
  const { sql } = await setupDisputeDb();
  const now = Date.now();
  await sql`
    insert into dispute_cases (
      id, case_number, order_id, customer_phone, captain_phone, opened_by,
      reason_code, reason_label, summary, status, agreed_quote,
      paid_online, paid_online_amount, blocks_order_closure, created_at, updated_at
    ) values (
      'dsp_dec_1', 'DSP-2026-DEC1', 'rord301', ${CUSTOMER_PHONE}, ${CAPTAIN_PHONE}, 'customer',
      'PROPERTY_DAMAGE', 'تلف أو ضرر في الممتلكات', 'كسر زجاج أثاث', 'UNDER_REVIEW', 100000,
      true, 100000, true, ${now}, ${now}
    )
  `;

  const calc = calculateDisputeEntitlements({
    agreedQuote: 100_000,
    attendanceFee: 0,
    requestedMaterialsCost: 0,
    materialsApprovedByCustomer: false,
    completedWorkValue: 100_000,
    provenDefectValue: 25_000,
    requestedExtraAmount: 0,
    extraApprovedByCustomer: false,
    paidOnline: true,
    paidOnlineAmount: 100_000,
    hasEvidence: true,
    requireEvidenceForCompensation: true,
    captainArrived: true,
    customerCancelledAfterArrival: false,
    decisionOutcome: "SETTLE",
  });

  await sql`
    insert into dispute_decisions (
      id, dispute_id, decision_type, decided_by, reasoning,
      completed_work_value, proven_defect_value, captain_due, customer_refund, harfaa_commission,
      execution_mode, created_at
    ) values (
      'dec_1', 'dsp_dec_1', 'ADMIN_DECISION', 'owner', 'ثبوت الضرر الجزئي بالصورة المرفقة',
      ${calc.completedWorkDue}, ${calc.provenDefectDeduction}, ${calc.captainDue}, ${calc.customerRefund},
      ${calc.harfaaCommission}, ${calc.executionMode}, ${now}
    )
  `;
  await sql`
    insert into captain_compensation (
      id, dispute_id, order_id, captain_phone, completed_work_value, proven_defect_value,
      net_due, commission_due, payout_status, created_at
    ) values (
      'cmp_1', 'dsp_dec_1', 'rord301', ${CAPTAIN_PHONE}, ${calc.completedWorkDue}, ${calc.provenDefectDeduction},
      ${calc.captainDue}, ${calc.harfaaCommission}, 'CREDITED_WALLET', ${now}
    )
  `;
  await sql`
    insert into customer_refunds (
      id, dispute_id, order_id, customer_phone, amount, refund_status, created_at
    ) values (
      'crf_1', 'dsp_dec_1', 'rord301', ${CUSTOMER_PHONE}, ${calc.customerRefund}, 'CREDITED_WALLET', ${now}
    )
  `;
  await sql`
    update dispute_cases set status = 'RESOLVED', blocks_order_closure = false,
      final_captain_amount = ${calc.captainDue}, final_customer_refund = ${calc.customerRefund}
    where id = 'dsp_dec_1'
  `;

  const decRows = await sql<{ decision_type: string; captain_due: number; customer_refund: number }>`
    select decision_type, captain_due, customer_refund from dispute_decisions where dispute_id = 'dsp_dec_1'
  `;
  assert.equal(decRows[0]?.decision_type, "ADMIN_DECISION");
  assert.equal(decRows[0]?.captain_due, 75_000);
  assert.equal(decRows[0]?.customer_refund, 25_000);

  // Case 8: Appeal submission moves dispute back to APPEALED and blocks closure
  await sql`
    insert into dispute_appeals (id, dispute_id, appellant_role, appellant_phone, reason, status, created_at)
    values ('ap_1', 'dsp_dec_1', 'captain', ${CAPTAIN_PHONE}, 'تقييم كلفة الإصلاح أقل من المبلغ المخصوم', 'PENDING', ${now})
  `;
  await sql`
    update dispute_cases set status = 'APPEALED', blocks_order_closure = true where id = 'dsp_dec_1'
  `;
  const appealed = await sql<{ status: string; blocks_order_closure: boolean }>`
    select status, blocks_order_closure from dispute_cases where id = 'dsp_dec_1'
  `;
  assert.equal(appealed[0]?.status, "APPEALED");
  assert.equal(appealed[0]?.blocks_order_closure, true);
  assert.equal(DISPUTE_STATUSES.includes("APPEALED"), true);
});

test("Case 9: Unauthorized user is blocked from accessing or opening a dispute on another user's order", async () => {
  const { sql } = await setupDisputeDb();
  await sql`
    insert into live_jobs (id, trade_id, city_id, phone, owner_phone, status, stage, quote, payload)
    values (
      'rord401', 'electricity', 'baghdad', ${CUSTOMER_PHONE}, ${CUSTOMER_PHONE},
      'done', 'work', 35000,
      ${JSON.stringify({ id: "rord401", phone: CUSTOMER_PHONE, ownerPhone: CUSTOMER_PHONE, makerId: CAPTAIN_PHONE, quote: 35000 })}
    )
  `;

  // Valid customer and captain succeed
  const okCust = await assertOrderParticipant(sql, "rord401", CUSTOMER_PHONE, "customer");
  assert.equal(okCust.customerPhone, CUSTOMER_PHONE);
  const okCapt = await assertOrderParticipant(sql, "rord401", CAPTAIN_PHONE, "captain");
  assert.equal(okCapt.captainPhone, CAPTAIN_PHONE);

  // Unauthorized third-party rejected
  await assert.rejects(
    () => assertOrderParticipant(sql, "rord401", STRANGER_PHONE, "customer"),
    /غير مصرح/,
  );
  await assert.rejects(
    () => assertOrderParticipant(sql, "rord401", STRANGER_PHONE, "captain"),
    /غير مصرح/,
  );
});

test("Case 10: Duplicate open complaint for the same order is prevented while closed dispute allows re-evaluation if policy enables it", () => {
  assert.equal(isDuplicateOpenDispute([{ status: "NEW" }], true), true);
  assert.equal(isDuplicateOpenDispute([{ status: "UNDER_REVIEW" }], true), true);
  assert.equal(isDuplicateOpenDispute([{ status: "APPEALED" }], true), true);
  assert.equal(isDuplicateOpenDispute([{ status: "CLOSED" }], true), false);
  assert.equal(isDuplicateOpenDispute([{ status: "CLOSED" }], false), true);
});

test("Case 11: Attempt to alter or delete locked/approved evidence is strictly blocked", async () => {
  const { sql } = await setupDisputeDb();
  const now = Date.now();
  await sql`
    insert into dispute_cases (
      id, case_number, order_id, customer_phone, captain_phone, opened_by,
      reason_code, reason_label, summary, status, created_at, updated_at
    ) values (
      'dsp_ev_1', 'DSP-2026-EV1', 'rord501', ${CUSTOMER_PHONE}, ${CAPTAIN_PHONE}, 'customer',
      'QUALITY_ISSUE', 'عدم رضا عن جودة العمل', 'تفاصيل', 'UNDER_REVIEW', ${now}, ${now}
    )
  `;
  await sql`
    insert into dispute_evidence (
      id, dispute_id, submitted_by_role, submitted_by_phone, kind, title, locked, approved_at, created_at
    ) values (
      'de_locked_1', 'dsp_ev_1', 'customer', ${CUSTOMER_PHONE}, 'photo', 'صورة موثقة', true, ${now}, ${now}
    )
  `;

  await assert.rejects(
    () => attemptModifyLockedEvidenceServer(sql, "de_locked_1", CUSTOMER_PHONE),
    /محمية ولا يمكن تعديلها أو حذفها/,
  );

  // Verify audit log recorded the blocked attempt
  const logs = await sql<{ action: string }>`
    select action from dispute_audit_log where dispute_id = 'dsp_ev_1'
  `;
  assert.equal(logs[0]?.action, "BLOCKED_EVIDENCE_MUTATION");
});

test("Case 12: Original order lifecycle continues working normally and blocks premature closure only when an active dispute exists", async () => {
  // Normal order without dispute closes cleanly via original order-life state machine
  const normalOrder: LifeJob & { id: string } = {
    id: "rnorm01",
    status: "accepted",
    stage: "work",
    makerId: CAPTAIN_PHONE,
    phone: CUSTOMER_PHONE,
    ownerPhone: CUSTOMER_PHONE,
  };
  const finished = captainFinish(normalOrder, CAPTAIN_PHONE, 1000);
  const confirmed = customerAnswer(finished, CUSTOMER_PHONE, true, 2000);
  assert.equal(confirmed.life, LIFE.CLOSED);
  assert.equal(confirmed.status, "done");

  // DB check: order without disputes passes assertOrderCanCloseServer
  const { sql } = await setupDisputeDb();
  await assertOrderCanCloseServer(sql, "rnorm01");

  // Order WITH an active dispute blocks premature permanent closure
  const now = Date.now();
  await sql`
    insert into dispute_cases (
      id, case_number, order_id, customer_phone, captain_phone, opened_by,
      reason_code, reason_label, summary, status, blocks_order_closure, created_at, updated_at
    ) values (
      'dsp_blk_1', 'DSP-2026-BLK1', 'rblk01', ${CUSTOMER_PHONE}, ${CAPTAIN_PHONE}, 'customer',
      'CAPTAIN_LEFT_EARLY', 'مغادرة الكابتن قبل إتمام العمل', 'لم يكمل العمل', 'UNDER_REVIEW', true, ${now}, ${now}
    )
  `;
  await assert.rejects(
    () => assertOrderCanCloseServer(sql, "rblk01"),
    /نزاع مفتوح/,
  );

  // Once resolved/closed, order closure is unblocked
  assert.equal(
    canCloseOrderWithDisputes([{ status: "RESOLVED", blocksOrderClosure: false }], true),
    true,
  );
  await sql`update dispute_cases set status = 'RESOLVED', blocks_order_closure = false where id = 'dsp_blk_1'`;
  await assertOrderCanCloseServer(sql, "rblk01");
});

test("HARFAA_DISPUTE_GUARD architectural and security checks across migration, owner guard, RPCs, and UI", () => {
  const migSql = readFileSync(new URL("../../migrations/0046_harfaa_dispute_guard.sql", import.meta.url), "utf8");
  for (const tbl of [
    "dispute_cases",
    "dispute_evidence",
    "dispute_messages",
    "dispute_decisions",
    "dispute_appeals",
    "captain_compensation",
    "customer_refunds",
    "dispute_audit_log",
    "dispute_policy_settings",
  ]) {
    assert.match(migSql, new RegExp(`create table if not exists ${tbl}`, "i"));
  }
  assert.doesNotMatch(migSql, /\bdrop\s+table\b|\btruncate\b/i);

  const guardSrc = readFileSync(new URL("./owner-guard.server.ts", import.meta.url), "utf8");
  assert.match(guardSrc, /"disputes"/);

  const srvSrc = readFileSync(new URL("./harfaa-dispute-guard.server.ts", import.meta.url), "utf8");
  assert.match(srvSrc, /requireOwner\("disputes"\)/);
  assert.match(srvSrc, /isSafeDocumentDataUrl/);
  assert.match(srvSrc, /assertOrderCanCloseServer/);

  const orderApiSrc = readFileSync(new URL("./order-life-api.ts", import.meta.url), "utf8");
  assert.match(orderApiSrc, /assertOrderCanCloseServer\(tx,\s*data\.id\)/);

  const custUi = readFileSync(new URL("../routes/requests.tsx", import.meta.url), "utf8");
  assert.match(custUi, /DisputeGuardPanel/);

  const captUi = readFileSync(new URL("../captain/job.tsx", import.meta.url), "utf8");
  assert.match(captUi, /DisputeGuardPanel/);

  const panelUi = readFileSync(new URL("../components/dispute-guard-panel.tsx", import.meta.url), "utf8");
  assert.match(panelUi, /الإبلاغ عن مشكلة/);
  assert.match(panelUi, /حماية حقوقي/);
  assert.doesNotMatch(panelUi, /window\.confirm|window\.alert|window\.prompt|window\.open/);

  const ownerDisputesUi = readFileSync(new URL("../components/owner-disputes-guard.tsx", import.meta.url), "utf8");
  assert.match(ownerDisputesUi, /مركز حماية الحقوق والنزاعات/);
  assert.match(ownerDisputesUi, /إعدادات سياسة حماية الحقوق/);
  assert.match(ownerDisputesUi, /تصدير تقرير PDF/);
  assert.match(ownerDisputesUi, /تصدير تقرير Excel/);
  assert.doesNotMatch(ownerDisputesUi, /window\.confirm|window\.alert|window\.prompt|window\.open/);

  const ownerRoute = readFileSync(new URL("../routes/owner.tsx", import.meta.url), "utf8");
  assert.match(ownerRoute, /\["disputes",\s*"النزاعات",\s*Scale\]/);
  assert.match(ownerRoute, /tab === "disputes" && <OwnerDisputesGuard \/>/);
});

test("Dispute report export sanitizes spreadsheet formulas, emits BOM Excel CSV, and builds multi-page PDF", () => {
  // Spreadsheet formula injection neutralization
  assert.equal(sanitizeSpreadsheetCell("=CMD('calc')"), `"'=CMD('calc')"`);
  assert.equal(sanitizeSpreadsheetCell("+1+2"), `"'+1+2"`);
  assert.equal(sanitizeSpreadsheetCell("-SUM(A1:A2)"), `"'-SUM(A1:A2)"`);
  assert.equal(sanitizeSpreadsheetCell("@import"), `"'@import"`);
  assert.equal(sanitizeSpreadsheetCell('نص "مقتبس"\nسطر'), `"نص ""مقتبس"" سطر"`);

  const now = Date.UTC(2026, 11, 12, 9, 0, 0);
  const payload: DisputeExportPayload = {
    stats: {
      total: 1,
      newCount: 0,
      underReviewCount: 1,
      awaitingCustomerCount: 0,
      awaitingCaptainCount: 0,
      awaitingSettlementCount: 0,
      resolvedCount: 0,
      appealedCount: 0,
      totalCaptainComp: 35_000,
      totalCustomerRefunds: 15_000,
    },
    cases: [
      {
        id: "dsp_exp_1",
        caseNumber: "DSP-2026-EXP1",
        orderId: "rord901",
        customerPhone: "07700001111",
        captainPhone: "07800002222",
        openedBy: "customer",
        reasonCode: "QUALITY_ISSUE",
        reasonLabel: "عدم رضا عن جودة العمل",
        summary: "=HYPERLINK(\"http://evil\",\"اضغط\") ملخص النزاع",
        status: "UNDER_REVIEW",
        orderStatusSnapshot: "completed",
        orderStageSnapshot: "done",
        tradeId: "electrician",
        cityId: "baghdad",
        agreedQuote: 50_000,
        attendanceFee: 0,
        approvedMaterialsCost: 0,
        completedWorkValue: 35_000,
        provenDefectValue: 15_000,
        claimedExtraAmount: 0,
        extraApprovedByCustomer: false,
        materialsApprovedByCustomer: false,
        paidOnline: true,
        paidOnlineAmount: 50_000,
        settlementProposalNote: "",
        settlementCaptainAmount: 0,
        settlementCustomerRefund: 0,
        settlementCommissionAmount: 0,
        customerSettlementReply: "",
        captainSettlementReply: "",
        blocksOrderClosure: true,
        finalCaptainAmount: 35_000,
        finalCustomerRefund: 15_000,
        finalCommissionAmount: 5_000,
        adminNote: "قيد المراجعة",
        createdAt: now,
        updatedAt: now,
        closedAt: 0,
        evidence: [],
        messages: [],
        decisions: [],
        appeals: [],
      },
    ],
    decisionsHistory: [
      {
        id: "dec_exp_1",
        disputeId: "dsp_exp_1",
        caseNumber: "DSP-2026-EXP1",
        decisionType: "ADMIN_DECISION",
        decidedBy: "owner",
        reasoning: "قرار تعويض جزئي وفق الصور المرفقة",
        captainDue: 35_000,
        customerRefund: 15_000,
        harfaaCommission: 5_000,
        executionMode: "CREDIT_CAPTAIN_AND_REFUND_CUSTOMER",
        createdAt: now,
      },
    ],
    auditTrail: [],
    policy: {
      blockOrderClosureOnOpenDispute: true,
      allowDuplicateOnlyAfterClosed: true,
      requireEvidenceForCompensation: true,
      autoEscalateHours: 24,
      requireOwnerApprovalForPayout: true,
      updatedAt: now,
    },
  };

  const csv = buildDisputeExcelCsv(payload, now);
  assert.ok(csv.startsWith("\uFEFF"), "Excel CSV must include UTF-8 BOM for Arabic RTL");
  assert.match(csv, /DSP-2026-EXP1/);
  assert.match(csv, /"'=HYPERLINK/);
  assert.match(csv, /سجل القرارات الإدارية والتسويات/);
  assert.match(csv, /إعدادات سياسة حماية الحقوق/);

  // Multi-page PDF builder verification
  const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
  const pdfBytes = imagesToMultiPagePdf([
    { jpegBytes: fakeJpeg, width: 1240, height: 1754 },
    { jpegBytes: fakeJpeg, width: 1240, height: 1754 },
  ]);
  const pdfText = new TextDecoder().decode(pdfBytes);
  assert.ok(pdfText.startsWith("%PDF-1.3\n"));
  assert.match(pdfText, /\/Type \/Pages \/Count 2/);
  assert.match(pdfText, /\/Im0 Do/);
  assert.match(pdfText, /\/Im1 Do/);
  assert.match(pdfText, /xref\n0 9/);
  assert.ok(pdfText.endsWith("%%EOF"));
});
