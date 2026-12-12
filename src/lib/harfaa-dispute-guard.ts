import { cashCommission } from "@/lib/credit";

export const DISPUTE_STATUSES = [
  "NEW",
  "EVIDENCE_PENDING",
  "UNDER_REVIEW",
  "AMICABLE_SETTLEMENT",
  "AWAITING_CUSTOMER",
  "AWAITING_CAPTAIN",
  "ADMIN_DECISION",
  "RESOLVED",
  "REJECTED",
  "APPEALED",
  "CLOSED",
] as const;

export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

export const DISPUTE_STATUS_META: Record<
  DisputeStatus,
  { label: string; tone: string }
> = {
  NEW: { label: "جديد", tone: "bg-[#f0c014] text-[#1c1712]" },
  EVIDENCE_PENDING: { label: "بانتظار الأدلة", tone: "bg-[#123a66] text-white" },
  UNDER_REVIEW: { label: "قيد المراجعة", tone: "bg-[#123a66] text-white" },
  AMICABLE_SETTLEMENT: { label: "تسوية ودية مقترحة", tone: "bg-[#8a5a00] text-white" },
  AWAITING_CUSTOMER: { label: "بانتظار رد الزبون", tone: "bg-[#b45309] text-white" },
  AWAITING_CAPTAIN: { label: "بانتظار رد الكابتن", tone: "bg-[#b45309] text-white" },
  ADMIN_DECISION: { label: "قرار إداري", tone: "bg-[#10233d] text-white" },
  RESOLVED: { label: "تم الحل", tone: "bg-[#146c36] text-white" },
  REJECTED: { label: "مرفوض", tone: "bg-[#9f1d1d] text-white" },
  APPEALED: { label: "قيد الاعتراض", tone: "bg-[#7f1515] text-white" },
  CLOSED: { label: "مغلق", tone: "bg-[#4b5563] text-white" },
};

export const CUSTOMER_DISPUTE_REASONS = [
  { code: "QUALITY_ISSUE", label: "عدم رضا عن جودة العمل" },
  { code: "AGREEMENT_BREACH", label: "عدم الالتزام بالاتفاق" },
  { code: "UNAGREED_CHARGE", label: "مطالبة مالية غير متفق عليها" },
  { code: "PROPERTY_DAMAGE", label: "تلف أو ضرر في الممتلكات" },
  { code: "CAPTAIN_LEFT_EARLY", label: "مغادرة الكابتن قبل إتمام العمل" },
  { code: "SERVICE_CONFLICT", label: "خلاف أثناء تنفيذ الخدمة" },
  { code: "OTHER", label: "سبب آخر" },
] as const;

export const CAPTAIN_DISPUTE_REASONS = [
  { code: "CUSTOMER_REFUSED_PAY", label: "الزبون رفض الدفع" },
  { code: "CANCELLED_AFTER_ARRIVAL", label: "الزبون ألغى العمل بعد وصولي" },
  { code: "ATTENDANCE_NOT_PAID", label: "لم يتم تعويضي عن الحضور وفق الاتفاق" },
  { code: "MATERIALS_NOT_REIMBURSED", label: "لم تُسترد تكلفة المواد المصرح بها" },
  { code: "CUSTOMER_CHANGED_AGREEMENT", label: "الزبون غيّر الاتفاق بعد بدء العمل" },
  { code: "ABUSE_OR_THREAT", label: "تعرضت للإساءة أو التهديد" },
  { code: "QUALITY_DISAGREEMENT", label: "خلاف حول جودة العمل" },
  { code: "OTHER", label: "سبب آخر" },
] as const;

export const TERMINAL_DISPUTE_STATUSES = new Set<DisputeStatus>([
  "RESOLVED",
  "REJECTED",
  "CLOSED",
]);

export const ACTIVE_BLOCKING_STATUSES = new Set<DisputeStatus>([
  "NEW",
  "EVIDENCE_PENDING",
  "UNDER_REVIEW",
  "AMICABLE_SETTLEMENT",
  "AWAITING_CUSTOMER",
  "AWAITING_CAPTAIN",
  "ADMIN_DECISION",
  "APPEALED",
]);

export type DisputeEvidenceKind = "photo" | "invoice" | "agreement" | "document" | "note";

export type DisputeEntitlementInput = {
  agreedQuote: number;
  attendanceFee: number;
  requestedMaterialsCost: number;
  materialsApprovedByCustomer: boolean;
  completedWorkValue: number;
  provenDefectValue: number;
  requestedExtraAmount: number;
  extraApprovedByCustomer: boolean;
  paidOnline: boolean;
  paidOnlineAmount: number;
  hasEvidence: boolean;
  requireEvidenceForCompensation: boolean;
  captainArrived: boolean;
  customerCancelledAfterArrival: boolean;
  decisionOutcome: "SETTLE" | "REJECT";
};

export type DisputeEntitlementBreakdown = {
  attendanceDue: number;
  approvedMaterialsDue: number;
  completedWorkDue: number;
  extraDue: number;
  provenDefectDeduction: number;
  captainDue: number;
  customerRefund: number;
  harfaaCommission: number;
  executionMode: "NO_TRANSFER" | "WALLET_LEDGER" | "MANUAL_REVIEW";
  warnings: string[];
};

export function clampMoney(value: unknown, max = 50_000_000): number {
  const num = Math.round(Number(value) || 0);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(max, num);
}

/**
 * Pure financial entitlement engine strictly enforcing HARFAA_DISPUTE_GUARD Section 7 rules:
 * - Captain is never automatically deprived of agreed attendance fee if customer cancels after arrival.
 * - Captain never gets paid for unperformed work.
 * - Customer never bears unapproved material costs or unapproved extra charges.
 * - Compensation / defect deductions require evidence when policy mandates it.
 * - Commission applies only when eligible captain work entitlement exists.
 * - Refunds cannot exceed real verified online payments; cash cases record MANUAL_REVIEW instead of fake transfers.
 */
export function calculateDisputeEntitlements(
  input: DisputeEntitlementInput,
): DisputeEntitlementBreakdown {
  const warnings: string[] = [];

  if (input.decisionOutcome === "REJECT") {
    return {
      attendanceDue: 0,
      approvedMaterialsDue: 0,
      completedWorkDue: 0,
      extraDue: 0,
      provenDefectDeduction: 0,
      captainDue: 0,
      customerRefund: 0,
      harfaaCommission: 0,
      executionMode: "NO_TRANSFER",
      warnings,
    };
  }

  const agreedQuote = clampMoney(input.agreedQuote);
  const rawAttendance = clampMoney(input.attendanceFee);
  const attendanceEligible = input.captainArrived || input.customerCancelledAfterArrival || rawAttendance > 0;
  const attendanceDue = attendanceEligible ? rawAttendance : 0;

  let approvedMaterialsDue = 0;
  const reqMaterials = clampMoney(input.requestedMaterialsCost);
  if (reqMaterials > 0) {
    if (!input.materialsApprovedByCustomer) {
      warnings.push("لا يتحمل الزبون تكلفة مواد لم يوافق عليها.");
    } else if (input.requireEvidenceForCompensation && !input.hasEvidence) {
      warnings.push("تعويض المواد يتطلب إرفاق دليل أو فاتورة موثقة.");
    } else {
      approvedMaterialsDue = reqMaterials;
    }
  }

  let extraDue = 0;
  const reqExtra = clampMoney(input.requestedExtraAmount);
  if (reqExtra > 0) {
    if (!input.extraApprovedByCustomer) {
      warnings.push("لا تُفرض أجور إضافية دون موافقة موثقة من الزبون.");
    } else {
      extraDue = reqExtra;
    }
  }

  const rawCompleted = clampMoney(input.completedWorkValue);
  const completedWorkDue = agreedQuote > 0 ? Math.min(rawCompleted, agreedQuote) : rawCompleted;

  let provenDefectDeduction = 0;
  const reqDefect = clampMoney(input.provenDefectValue);
  if (reqDefect > 0) {
    if (input.requireEvidenceForCompensation && !input.hasEvidence) {
      warnings.push("لا يُخصم أو يُفرض تعويض عن جزء معيب دون دليل مثبت.");
    } else {
      provenDefectDeduction = reqDefect;
    }
  }

  const grossCaptain = attendanceDue + approvedMaterialsDue + completedWorkDue + extraDue;
  const captainDue = Math.max(0, grossCaptain - provenDefectDeduction);

  // Harfaa commission applies only on earned service work (completedWork + extra), never on rejected/zero work
  const commissionBasis = Math.max(0, completedWorkDue + extraDue - provenDefectDeduction);
  const harfaaCommission = commissionBasis > 0 ? cashCommission(Math.min(commissionBasis, 250_000)) : 0;

  // Customer refund entitlement derived from paid amount minus fair captain due
  const paidOnlineAmount = input.paidOnline ? clampMoney(input.paidOnlineAmount) : 0;
  let customerRefund = 0;
  if (input.paidOnline && paidOnlineAmount > 0) {
    customerRefund = Math.max(0, Math.min(paidOnlineAmount, paidOnlineAmount - captainDue));
  } else if (provenDefectDeduction > 0 || completedWorkDue < agreedQuote) {
    // Cash job or partial defect claim without verified online escrow
    customerRefund = Math.max(0, Math.min(agreedQuote || provenDefectDeduction, provenDefectDeduction));
  }

  const hasMoneyOutcome = captainDue > 0 || customerRefund > 0;
  const executionMode: DisputeEntitlementBreakdown["executionMode"] = !hasMoneyOutcome
    ? "NO_TRANSFER"
    : input.paidOnline && paidOnlineAmount > 0
      ? "WALLET_LEDGER"
      : "MANUAL_REVIEW";

  if (executionMode === "MANUAL_REVIEW") {
    warnings.push("الطلب غير مدفوع عبر المحفظة الإلكترونية؛ تُسجّل التسوية للمراجعة والتنفيذ اليدوي دون حركة مالية وهمية.");
  }

  return {
    attendanceDue,
    approvedMaterialsDue,
    completedWorkDue,
    extraDue,
    provenDefectDeduction,
    captainDue,
    customerRefund,
    harfaaCommission,
    executionMode,
    warnings,
  };
}

export function canCloseOrderWithDisputes(
  disputes: { status: string; blocksOrderClosure: boolean }[],
  policyBlocksClosure: boolean,
): boolean {
  if (!policyBlocksClosure) return true;
  return !disputes.some(
    (item) => item.blocksOrderClosure && !TERMINAL_DISPUTE_STATUSES.has(item.status as DisputeStatus),
  );
}

export function isDuplicateOpenDispute(
  existingStatuses: { status: string }[],
  allowAfterClosed = true,
): boolean {
  if (existingStatuses.some((item) => ACTIVE_BLOCKING_STATUSES.has(item.status as DisputeStatus))) {
    return true;
  }
  if (!allowAfterClosed && existingStatuses.length > 0) {
    return true;
  }
  return false;
}

export function reasonLabelFor(role: "customer" | "captain", code: string): string {
  const list = role === "captain" ? CAPTAIN_DISPUTE_REASONS : CUSTOMER_DISPUTE_REASONS;
  return list.find((item) => item.code === code)?.label ?? "سبب آخر";
}

export function isValidReasonCode(role: "customer" | "captain", code: string): boolean {
  const list = role === "captain" ? CAPTAIN_DISPUTE_REASONS : CUSTOMER_DISPUTE_REASONS;
  return list.some((item) => item.code === code);
}

export type DisputeMessageView = {
  id: string;
  senderRole: "customer" | "captain" | "owner";
  visibility: "parties" | "customer_private" | "captain_private" | "owner_only";
  body: string;
  createdAt: number;
};

export type DisputeCaseView = {
  id: string;
  caseNumber: string;
  orderId: string;
  customerPhone: string;
  captainPhone: string;
  openedBy: "customer" | "captain";
  reasonCode: string;
  reasonLabel: string;
  summary: string;
  status: DisputeStatus;
  orderStatusSnapshot: string;
  orderStageSnapshot: string;
  tradeId: string;
  cityId: string;
  agreedQuote: number;
  attendanceFee: number;
  approvedMaterialsCost: number;
  completedWorkValue: number;
  provenDefectValue: number;
  claimedExtraAmount: number;
  extraApprovedByCustomer: boolean;
  materialsApprovedByCustomer: boolean;
  paidOnline: boolean;
  paidOnlineAmount: number;
  settlementProposalNote: string;
  settlementCaptainAmount: number;
  settlementCustomerRefund: number;
  settlementCommissionAmount: number;
  customerSettlementReply: "" | "accepted" | "rejected";
  captainSettlementReply: "" | "accepted" | "rejected";
  blocksOrderClosure: boolean;
  finalCaptainAmount: number;
  finalCustomerRefund: number;
  finalCommissionAmount: number;
  adminNote: string;
  createdAt: number;
  updatedAt: number;
  closedAt: number;
  evidence: {
    id: string;
    submittedByRole: "customer" | "captain" | "owner";
    kind: DisputeEvidenceKind;
    title: string;
    description: string;
    fileName: string;
    mimeType: string;
    fileSize: number;
    dataUrl: string;
    locked: boolean;
    approvedAt: number;
    createdAt: number;
  }[];
  messages: DisputeMessageView[];
  decisions: {
    id: string;
    decisionType: string;
    decidedBy: string;
    reasoning: string;
    attendanceFee: number;
    approvedMaterialsCost: number;
    completedWorkValue: number;
    provenDefectValue: number;
    captainDue: number;
    customerRefund: number;
    harfaaCommission: number;
    executionMode: string;
    createdAt: number;
  }[];
  appeals: {
    id: string;
    appellantRole: "customer" | "captain";
    reason: string;
    status: string;
    ownerResponse: string;
    createdAt: number;
    reviewedAt: number;
  }[];
  auditLogs?: {
    id: string;
    actorRole: string;
    action: string;
    details: string;
    createdAt: number;
  }[];
};

function maskPhone(phone: string): string {
  const clean = phone.replace(/\s/g, "");
  if (!/^07\d{9}$/.test(clean)) return "غير متاح";
  return `${clean.slice(0, 4)}***${clean.slice(-3)}`;
}

/**
 * Enforces Section 9 & 12 visibility & privacy boundaries per viewer role:
 * - Captain cannot read customer's private complaint text (`customer_private`) or private customer notes.
 * - Customer cannot read captain's private records (`captain_private`) or private admin notes.
 * - Neither customer nor captain sees `owner_only` messages, raw `adminNote`, or `auditLogs`.
 */
export function sanitizeDisputeForViewer(
  full: DisputeCaseView,
  viewerRole: "customer" | "captain" | "owner",
): DisputeCaseView {
  if (viewerRole === "owner") return full;

  const visibleMessages = full.messages.filter((msg) => {
    if (msg.visibility === "parties") return true;
    if (viewerRole === "customer" && msg.visibility === "customer_private") return true;
    if (viewerRole === "captain" && msg.visibility === "captain_private") return true;
    return false;
  });

  const visibleAppeals = full.appeals.filter(
    (appeal) => appeal.appellantRole === viewerRole || appeal.status !== "PENDING",
  );

  // When customer opened dispute, captain sees neutral reason category without private complainant narrative
  const maskedSummary =
    viewerRole === "captain" && full.openedBy === "customer"
      ? `بلاغ من الزبون ضمن تصنيف: ${full.reasonLabel}`
      : viewerRole === "customer" && full.openedBy === "captain"
        ? `طلب حماية حقوق من الكابتن ضمن تصنيف: ${full.reasonLabel}`
        : full.summary;

  return {
    ...full,
    customerPhone: viewerRole === "customer" ? full.customerPhone : maskPhone(full.customerPhone),
    captainPhone: viewerRole === "captain" ? full.captainPhone : maskPhone(full.captainPhone),
    summary: maskedSummary,
    adminNote: "", // Never expose internal admin notes to customer or captain
    messages: visibleMessages,
    appeals: visibleAppeals,
    auditLogs: undefined,
  };
}
