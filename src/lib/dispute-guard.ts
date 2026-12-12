import { createServerFn } from "@tanstack/react-start";
import { DISPUTE_STATUSES, type DisputeEvidenceKind, type DisputeStatus } from "@/lib/harfaa-dispute-guard";

const ORDER_ID_RE = /^r[a-z0-9]{4,32}$/i;
const DISPUTE_ID_RE = /^dsp_[a-z0-9_]{6,64}$/i;
const DEVICE_KEY_RE = /^[A-Za-z0-9_-]{43,128}$/;

function roleOf(raw: unknown): "customer" | "captain" {
  return raw === "captain" ? "captain" : "customer";
}

function phoneOf(raw: unknown): string {
  return String(raw ?? "").replace(/\s/g, "").slice(0, 20);
}

function deviceKeyOf(raw: unknown): string {
  const key = String(raw ?? "").trim();
  if (!DEVICE_KEY_RE.test(key)) throw new Error("تعذر التحقق من الجهاز.");
  return key;
}

export const openDisputeCase = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as Record<string, unknown>;
    const orderId = String(row.orderId ?? "").trim();
    if (!ORDER_ID_RE.test(orderId)) throw new Error("معرّف الطلب غير صالح.");
    const role = roleOf(row.role);
    const phone = phoneOf(row.phone);
    const deviceKey = deviceKeyOf(row.deviceKey);
    const reasonCode = String(row.reasonCode ?? "").trim().slice(0, 64);
    const details = String(row.details ?? "").trim().slice(0, 1500);
    const rawAtt = (row.attachment ?? null) as Record<string, unknown> | null;
    const attachment = rawAtt && rawAtt.dataUrl
      ? {
          title: String(rawAtt.title ?? "").slice(0, 100),
          kind: (["photo", "invoice", "agreement", "document", "note"].includes(String(rawAtt.kind ?? ""))
            ? String(rawAtt.kind)
            : "photo") as DisputeEvidenceKind,
          fileName: String(rawAtt.fileName ?? "").slice(0, 120),
          mimeType: String(rawAtt.mimeType ?? "").slice(0, 60),
          dataUrl: String(rawAtt.dataUrl ?? ""),
        }
      : undefined;

    return {
      orderId,
      role,
      phone,
      deviceKey,
      reasonCode,
      details,
      attendanceFee: Number(row.attendanceFee ?? 0) || 0,
      materialsCost: Number(row.materialsCost ?? 0) || 0,
      materialsApproved: row.materialsApproved === true,
      extraAmount: Number(row.extraAmount ?? 0) || 0,
      extraApproved: row.extraApproved === true,
      attachment,
    };
  })
  .handler(async ({ data }) => {
    const { openDisputeCaseServer } = await import("@/lib/harfaa-dispute-guard.server");
    return openDisputeCaseServer(data);
  });

export const getOrderDisputes = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as Record<string, unknown>;
    const orderId = String(row.orderId ?? "").trim();
    const disputeId = String(row.disputeId ?? "").trim();
    if (orderId && !ORDER_ID_RE.test(orderId)) throw new Error("معرّف الطلب غير صالح.");
    if (disputeId && !DISPUTE_ID_RE.test(disputeId)) throw new Error("معرّف القضية غير صالح.");
    if (!orderId && !disputeId) throw new Error("حدد رقم الطلب أو القضية.");
    return {
      orderId: orderId || undefined,
      disputeId: disputeId || undefined,
      role: roleOf(row.role),
      phone: phoneOf(row.phone),
      deviceKey: deviceKeyOf(row.deviceKey),
    };
  })
  .handler(async ({ data }) => {
    const { getDisputeForPartyServer } = await import("@/lib/harfaa-dispute-guard.server");
    return getDisputeForPartyServer(data);
  });

export const appendDisputeEvidence = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as Record<string, unknown>;
    const disputeId = String(row.disputeId ?? "").trim();
    if (!DISPUTE_ID_RE.test(disputeId)) throw new Error("معرّف القضية غير صالح.");
    const kind = (["photo", "invoice", "agreement", "document", "note"].includes(String(row.kind ?? ""))
      ? String(row.kind)
      : "document") as DisputeEvidenceKind;
    return {
      disputeId,
      role: roleOf(row.role),
      phone: phoneOf(row.phone),
      deviceKey: deviceKeyOf(row.deviceKey),
      kind,
      title: String(row.title ?? "").trim().slice(0, 100),
      description: String(row.description ?? "").trim().slice(0, 600),
      fileName: String(row.fileName ?? "").slice(0, 120),
      mimeType: String(row.mimeType ?? "").slice(0, 60),
      dataUrl: String(row.dataUrl ?? ""),
    };
  })
  .handler(async ({ data }) => {
    const { appendDisputeEvidenceServer } = await import("@/lib/harfaa-dispute-guard.server");
    return appendDisputeEvidenceServer(data);
  });

export const postDisputeMessage = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as Record<string, unknown>;
    const disputeId = String(row.disputeId ?? "").trim();
    if (!DISPUTE_ID_RE.test(disputeId)) throw new Error("معرّف القضية غير صالح.");
    return {
      disputeId,
      role: roleOf(row.role),
      phone: phoneOf(row.phone),
      deviceKey: deviceKeyOf(row.deviceKey),
      body: String(row.body ?? "").trim().slice(0, 1000),
    };
  })
  .handler(async ({ data }) => {
    const { postDisputeMessageServer } = await import("@/lib/harfaa-dispute-guard.server");
    return postDisputeMessageServer(data);
  });

export const respondDisputeSettlement = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as Record<string, unknown>;
    const disputeId = String(row.disputeId ?? "").trim();
    if (!DISPUTE_ID_RE.test(disputeId)) throw new Error("معرّف القضية غير صالح.");
    return {
      disputeId,
      role: roleOf(row.role),
      phone: phoneOf(row.phone),
      deviceKey: deviceKeyOf(row.deviceKey),
      accept: row.accept === true,
      note: String(row.note ?? "").trim().slice(0, 500),
    };
  })
  .handler(async ({ data }) => {
    const { respondAmicableSettlementServer } = await import("@/lib/harfaa-dispute-guard.server");
    return respondAmicableSettlementServer(data);
  });

export const submitDisputeAppeal = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as Record<string, unknown>;
    const disputeId = String(row.disputeId ?? "").trim();
    if (!DISPUTE_ID_RE.test(disputeId)) throw new Error("معرّف القضية غير صالح.");
    return {
      disputeId,
      role: roleOf(row.role),
      phone: phoneOf(row.phone),
      deviceKey: deviceKeyOf(row.deviceKey),
      reason: String(row.reason ?? "").trim().slice(0, 1000),
    };
  })
  .handler(async ({ data }) => {
    const { submitDisputeAppealServer } = await import("@/lib/harfaa-dispute-guard.server");
    return submitDisputeAppealServer(data);
  });

export const readOwnerDisputeCenter = createServerFn({ method: "POST" })
  .validator(() => ({}))
  .handler(async () => {
    const { readOwnerDisputeCenterServer } = await import("@/lib/harfaa-dispute-guard.server");
    return readOwnerDisputeCenterServer();
  });

export const ownerUpdateDisputeStage = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as Record<string, unknown>;
    const disputeId = String(row.disputeId ?? "").trim();
    const status = String(row.status ?? "").trim() as DisputeStatus;
    if (!DISPUTE_ID_RE.test(disputeId)) throw new Error("معرّف القضية غير صالح.");
    if (!(DISPUTE_STATUSES as readonly string[]).includes(status)) throw new Error("حالة القضية غير صالحة.");
    return {
      disputeId,
      status,
      note: String(row.note ?? "").trim().slice(0, 800),
      settlementProposalNote: String(row.settlementProposalNote ?? "").trim().slice(0, 800),
      settlementCaptainAmount:
        row.settlementCaptainAmount != null ? Number(row.settlementCaptainAmount) || 0 : undefined,
      settlementCustomerRefund:
        row.settlementCustomerRefund != null ? Number(row.settlementCustomerRefund) || 0 : undefined,
      settlementCommissionAmount:
        row.settlementCommissionAmount != null ? Number(row.settlementCommissionAmount) || 0 : undefined,
    };
  })
  .handler(async ({ data }) => {
    const { ownerUpdateDisputeStageServer } = await import("@/lib/harfaa-dispute-guard.server");
    return ownerUpdateDisputeStageServer(data);
  });

export const ownerIssueDisputeDecision = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as Record<string, unknown>;
    const disputeId = String(row.disputeId ?? "").trim();
    if (!DISPUTE_ID_RE.test(disputeId)) throw new Error("معرّف القضية غير صالح.");
    const outcome = row.outcome === "REJECTED" ? ("REJECTED" as const) : ("RESOLVED" as const);
    return {
      disputeId,
      outcome,
      reasoning: String(row.reasoning ?? "").trim().slice(0, 1200),
      attendanceFee: Number(row.attendanceFee ?? 0) || 0,
      approvedMaterialsCost: Number(row.approvedMaterialsCost ?? 0) || 0,
      materialsApprovedByCustomer: row.materialsApprovedByCustomer === true,
      completedWorkValue: Number(row.completedWorkValue ?? 0) || 0,
      provenDefectValue: Number(row.provenDefectValue ?? 0) || 0,
      extraAmount: Number(row.extraAmount ?? 0) || 0,
      extraApprovedByCustomer: row.extraApprovedByCustomer === true,
      adminNote: String(row.adminNote ?? "").trim().slice(0, 600),
    };
  })
  .handler(async ({ data }) => {
    const { ownerIssueDisputeDecisionServer } = await import("@/lib/harfaa-dispute-guard.server");
    return ownerIssueDisputeDecisionServer(data);
  });

export const ownerSaveDisputePolicy = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as Record<string, unknown>;
    return {
      blockOrderClosureOnOpenDispute: row.blockOrderClosureOnOpenDispute !== false,
      allowDuplicateOnlyAfterClosed: row.allowDuplicateOnlyAfterClosed !== false,
      requireEvidenceForCompensation: row.requireEvidenceForCompensation !== false,
      autoEscalateHours: Math.max(1, Math.min(168, Number(row.autoEscalateHours ?? 24) || 24)),
      requireOwnerApprovalForPayout: row.requireOwnerApprovalForPayout !== false,
    };
  })
  .handler(async ({ data }) => {
    const { ownerSaveDisputePolicyServer } = await import("@/lib/harfaa-dispute-guard.server");
    return ownerSaveDisputePolicyServer(data);
  });
