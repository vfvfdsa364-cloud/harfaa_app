import { createServerFn } from "@tanstack/react-start";

export type { ShieldDashboardData, ShieldProposal, ShieldServiceState, ShieldSeverity } from "@/lib/shield.server";

export const readShieldDashboard = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { force?: boolean };
    return { force: row.force === true };
  })
  .handler(async ({ data }) => {
    const { readShieldDashboardImpl } = await import("@/lib/shield.server");
    return readShieldDashboardImpl(data.force);
  });

export const decideShieldProposal = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as {
      proposalId?: string;
      approvalToken?: string;
      decision?: string;
      pin?: string;
      note?: string;
    };
    const proposalId = String(row.proposalId ?? "").trim().slice(0, 80);
    const approvalToken = String(row.approvalToken ?? "").trim().slice(0, 80);
    const decision = row.decision === "approve" ? "approve" : row.decision === "reject" ? "reject" : null;
    if (!proposalId || !approvalToken || !decision) throw new Error("بيانات الموافقة غير مكتملة.");
    const pin = String(row.pin ?? "").replace(/\s/g, "");
    const note = String(row.note ?? "").slice(0, 180);
    return { proposalId, approvalToken, decision: decision as "approve" | "reject", pin, note };
  })
  .handler(async ({ data }) => {
    const { decideShieldProposalImpl } = await import("@/lib/shield.server");
    return decideShieldProposalImpl(data);
  });

export const rollbackShieldProposal = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { proposalId?: string; pin?: string };
    const proposalId = String(row.proposalId ?? "").trim().slice(0, 80);
    const pin = String(row.pin ?? "").replace(/\s/g, "");
    if (!proposalId || !/^\d{6}$/.test(pin)) throw new Error("اكتب رمز المالك للتراجع.");
    return { proposalId, pin };
  })
  .handler(async ({ data }) => {
    const { rollbackShieldProposalImpl } = await import("@/lib/shield.server");
    return rollbackShieldProposalImpl(data);
  });

export const createShieldBackup = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const pin = String((input as { pin?: string } | null)?.pin ?? "").replace(/\s/g, "");
    if (!/^\d{6}$/.test(pin)) throw new Error("اكتب رمز المالك المكون من 6 أرقام.");
    return { pin };
  })
  .handler(async ({ data }) => {
    const { createShieldBackupImpl } = await import("@/lib/shield.server");
    return createShieldBackupImpl(data.pin);
  });

export const verifyShieldBackup = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const snapshotId = String((input as { snapshotId?: string } | null)?.snapshotId ?? "").trim().slice(0, 80);
    if (!snapshotId) throw new Error("معرف اللقطة غير صالح.");
    return { snapshotId };
  })
  .handler(async ({ data }) => {
    const { verifyShieldBackupImpl } = await import("@/lib/shield.server");
    return verifyShieldBackupImpl(data.snapshotId);
  });

export const toggleShieldChainItem = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { itemId?: string; verified?: boolean };
    const itemId = String(row.itemId ?? "").trim().slice(0, 60);
    if (!itemId) throw new Error("معرف البند غير صالح.");
    return { itemId, verified: row.verified === true };
  })
  .handler(async ({ data }) => {
    const { toggleShieldChainItemImpl } = await import("@/lib/shield.server");
    return toggleShieldChainItemImpl(data.itemId, data.verified);
  });

export const acknowledgeShieldAlert = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const alertId = String((input as { alertId?: string } | null)?.alertId ?? "").trim().slice(0, 80);
    if (!alertId) throw new Error("معرف التنبيه غير صالح.");
    return { alertId };
  })
  .handler(async ({ data }) => {
    const { acknowledgeShieldAlertImpl } = await import("@/lib/shield.server");
    return acknowledgeShieldAlertImpl(data.alertId);
  });

export const syncShieldOutageReports = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const raw = (input as { items?: unknown } | null)?.items;
    const list = Array.isArray(raw) ? raw.slice(0, 30) : [];
    const items = list
      .map((item) => {
        const obj = (item ?? {}) as { message?: unknown; path?: unknown; kind?: unknown };
        return {
          message: String(obj.message ?? "").trim().slice(0, 200),
          path: String(obj.path ?? "/owner").trim().slice(0, 80),
          kind: String(obj.kind ?? "offline_buffered").trim().slice(0, 40),
        };
      })
      .filter((item) => item.message.length >= 3);
    return { items };
  })
  .handler(async ({ data }) => {
    const { syncShieldOutageReportsImpl } = await import("@/lib/shield.server");
    return syncShieldOutageReportsImpl(data.items);
  });

export const runTieredProbeNow = createServerFn({ method: "POST" })
  .validator(() => ({}))
  .handler(async () => {
    const { runTieredProbeNowImpl } = await import("@/lib/shield.server");
    return runTieredProbeNowImpl();
  });

export const initShieldSecret = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { kind?: string; secret?: string };
    const allowed = ["master_code", "special_code", "recovery_key", "totp_secret"] as const;
    const kind = allowed.find((k) => k === row.kind);
    if (!kind) throw new Error("نوع الرمز غير صالح.");
    const secret = String(row.secret ?? "").trim().slice(0, 128);
    if (kind !== "totp_secret" && secret.length < 8) {
      throw new Error("يجب أن لا يقل الرمز عن 8 أحرف أو أرقام.");
    }
    return { kind, secret };
  })
  .handler(async ({ data }) => {
    const { initShieldSecretActionImpl } = await import("@/lib/shield.server");
    return initShieldSecretActionImpl(data);
  });

export const rotateShieldSecret = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as {
      kind?: string;
      currentOrRecoverySecret?: string;
      viaRecovery?: boolean;
      totpCode?: string;
      nextSecret?: string;
    };
    const kind = row.kind === "special_code" ? "special_code" : row.kind === "master_code" ? "master_code" : null;
    if (!kind) throw new Error("نوع التدوير غير صالح.");
    const currentOrRecoverySecret = String(row.currentOrRecoverySecret ?? "").trim().slice(0, 128);
    const totpCode = String(row.totpCode ?? "").replace(/\s+/g, "").slice(0, 12);
    const nextSecret = String(row.nextSecret ?? "").trim().slice(0, 128);
    if (!currentOrRecoverySecret) throw new Error("أدخل الرمز الحالي أو مفتاح الاسترجاع.");
    if (!/^\d{6}$/.test(totpCode)) throw new Error("أدخل رمز التحقق الثنائي (6 أرقام).");
    if (nextSecret.length < 8) throw new Error("الرمز الجديد يجب أن يكون 8 أحرف/أرقام على الأقل.");
    return {
      kind: kind as "master_code" | "special_code",
      currentOrRecoverySecret,
      viaRecovery: row.viaRecovery === true,
      totpCode,
      nextSecret,
    };
  })
  .handler(async ({ data }) => {
    const { rotateShieldSecretActionImpl } = await import("@/lib/shield.server");
    return rotateShieldSecretActionImpl(data);
  });

export const unlockSafeModeWithMaster = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const masterCode = String((input as { masterCode?: string } | null)?.masterCode ?? "").trim().slice(0, 128);
    if (!masterCode) throw new Error("أدخل رمز الدرع الرئيسي.");
    return { masterCode };
  })
  .handler(async ({ data }) => {
    const { unlockSafeModeWithMasterImpl } = await import("@/lib/shield.server");
    return unlockSafeModeWithMasterImpl(data.masterCode);
  });

export const specialPowerStart = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const specialCode = String((input as { specialCode?: string } | null)?.specialCode ?? "").trim().slice(0, 128);
    if (!specialCode) throw new Error("أدخل الرمز الخاص.");
    return { specialCode };
  })
  .handler(async ({ data }) => {
    const { specialPowerStartImpl } = await import("@/lib/shield.server");
    return specialPowerStartImpl(data.specialCode);
  });

export const specialPowerPause = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { specialCode?: string; reason?: string };
    const specialCode = String(row.specialCode ?? "").trim().slice(0, 128);
    const reason = String(row.reason ?? "").trim().slice(0, 160);
    if (!specialCode) throw new Error("أدخل الرمز الخاص.");
    return { specialCode, reason };
  })
  .handler(async ({ data }) => {
    const { specialPowerPauseImpl } = await import("@/lib/shield.server");
    return specialPowerPauseImpl(data.specialCode, data.reason);
  });

export const specialPowerScheduleShutdown = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { specialCode?: string; totpCode?: string };
    const specialCode = String(row.specialCode ?? "").trim().slice(0, 128);
    const totpCode = String(row.totpCode ?? "").replace(/\s+/g, "").slice(0, 12);
    if (!specialCode) throw new Error("أدخل الرمز الخاص.");
    if (!/^\d{6}$/.test(totpCode)) throw new Error("أدخل رمز التحقق الثنائي (6 أرقام).");
    return { specialCode, totpCode };
  })
  .handler(async ({ data }) => {
    const { specialPowerScheduleShutdownImpl } = await import("@/lib/shield.server");
    return specialPowerScheduleShutdownImpl(data.specialCode, data.totpCode);
  });

export const specialPowerCancelShutdown = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const specialCode = String((input as { specialCode?: string } | null)?.specialCode ?? "").trim().slice(0, 128);
    if (!specialCode) throw new Error("أدخل الرمز الخاص لإلغاء الإطفاء المجدول.");
    return { specialCode };
  })
  .handler(async ({ data }) => {
    const { specialPowerCancelShutdownImpl } = await import("@/lib/shield.server");
    return specialPowerCancelShutdownImpl(data.specialCode);
  });

