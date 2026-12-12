export const OFFICIAL_ID_GRACE_MS = 3 * 24 * 60 * 60 * 1000; // 3 days (72 hours)

export type OfficialIdRecordStatus = "pending" | "submitted" | "approved" | "rejected";

export type OfficialIdPhase =
  | "COMPLETED"
  | "TEAM_ALLOWED"
  | "GRACE_PERIOD"
  | "CAPTAIN_ID_REQUIRED"
  | "BLOCKED_EXPIRED"
  | "CUSTOMER_EXEMPT"
  | "FOREIGN_EXEMPT";

export type OfficialIdStatusView = {
  phone: string;
  role: "customer" | "captain" | "owner";
  phase: OfficialIdPhase;
  status: OfficialIdRecordStatus;
  teamAllowed: boolean;
  teamAllowedNote: string;
  rejectionReason: string;
  registeredAt: number;
  deadlineAt: number;
  remainingMs: number;
  remainingDays: number;
  remainingHours: number;
  canUseOrders: boolean;
  blocked: boolean;
  showWarning: boolean;
  warningTitle: string;
  warningBody: string;
  maskedNationalId: string;
  hasImage: boolean;
  submittedAt: number;
  reviewedAt: number;
};

export type EvaluateOfficialIdInput = {
  phone: string;
  role: "customer" | "captain" | "owner";
  registeredAt: number;
  nowMs?: number;
  status?: OfficialIdRecordStatus;
  hasNationalIdNumber?: boolean;
  hasNationalIdImage?: boolean;
  maskedNationalId?: string;
  teamAllowed?: boolean;
  teamAllowedNote?: string;
  rejectionReason?: string;
  submittedAt?: number;
  reviewedAt?: number;
  isForeignResident?: boolean;
  legacyCaptainApproved?: boolean;
};

export function formatGraceRemainingArabic(remainingMs: number): string {
  const safe = Math.max(0, remainingMs);
  if (safe === 0) return "انتهت المهلة";
  const totalHours = Math.max(1, Math.ceil(safe / (60 * 60 * 1000)));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days >= 2 && hours > 0) return `${days} أيام و ${hours} ساعة`;
  if (days >= 2) return `${days} أيام`;
  if (days === 1 && hours > 0) return `يوم واحد و ${hours} ساعة`;
  if (days === 1) return "يوم واحد";
  if (hours === 1) return "ساعة واحدة";
  if (hours === 2) return "ساعتان";
  if (hours <= 10) return `${hours} ساعات`;
  return `${hours} ساعة`;
}

/**
 * Pure policy evaluator:
 * - National ID enforcement applies strictly to Captains (`captain`).
 * - Customers (`customer`), Owners (`owner`), and approved foreign residents are never blocked by Iraqi National ID checks.
 * - Completed National ID upload (or approved legacy captain identity form) unlocks Captain immediately.
 * - Explicit Harfaa team permission / ignored approval (`teamAllowed === true`) unlocks Captain immediately.
 * - Captains without National ID remain blocked (`CAPTAIN_ID_REQUIRED`) unless Harfaa team allows/ignores approval.
 */
export function evaluateOfficialIdPolicy(input: EvaluateOfficialIdInput): OfficialIdStatusView {
  const nowMs = Number.isFinite(input.nowMs) ? Number(input.nowMs) : Date.now();
  const registeredAt = Number(input.registeredAt) > 0 ? Number(input.registeredAt) : nowMs;
  const deadlineAt = registeredAt + OFFICIAL_ID_GRACE_MS;
  const remainingMs = Math.max(0, deadlineAt - nowMs);
  const totalHours = Math.ceil(remainingMs / (60 * 60 * 1000));
  const remainingDays = Math.floor(totalHours / 24);
  const remainingHours = totalHours % 24;

  const status: OfficialIdRecordStatus =
    input.status === "approved" ||
    input.status === "submitted" ||
    input.status === "rejected"
      ? input.status
      : "pending";

  const teamAllowed = input.teamAllowed === true;
  const teamAllowedNote = String(input.teamAllowedNote ?? "").trim();
  const rejectionReason = String(input.rejectionReason ?? "").trim();
  const maskedNationalId = String(input.maskedNationalId ?? "").trim();
  const hasImage = Boolean(input.hasNationalIdImage);
  const hasCompleteUpload =
    (Boolean(input.hasNationalIdNumber) && hasImage && (status === "submitted" || status === "approved")) ||
    Boolean(input.legacyCaptainApproved && status !== "rejected");

  if (input.role === "owner" || input.role === "customer" || input.isForeignResident) {
    const phase: OfficialIdPhase = input.isForeignResident
      ? "FOREIGN_EXEMPT"
      : input.role === "customer"
        ? "CUSTOMER_EXEMPT"
        : "COMPLETED";
    return {
      phone: input.phone,
      role: input.role,
      phase,
      status: input.isForeignResident || input.role === "customer" ? "approved" : status,
      teamAllowed,
      teamAllowedNote,
      rejectionReason,
      registeredAt,
      deadlineAt,
      remainingMs: 0,
      remainingDays: 0,
      remainingHours: 0,
      canUseOrders: true,
      blocked: false,
      showWarning: false,
      warningTitle: "",
      warningBody: "",
      maskedNationalId,
      hasImage,
      submittedAt: Number(input.submittedAt ?? 0),
      reviewedAt: Number(input.reviewedAt ?? 0),
    };
  }

  if (hasCompleteUpload) {
    return {
      phone: input.phone,
      role: input.role,
      phase: "COMPLETED",
      status: status === "approved" || input.legacyCaptainApproved ? "approved" : "submitted",
      teamAllowed,
      teamAllowedNote,
      rejectionReason,
      registeredAt,
      deadlineAt,
      remainingMs: 0,
      remainingDays: 0,
      remainingHours: 0,
      canUseOrders: true,
      blocked: false,
      showWarning: false,
      warningTitle: "تم إكمال التسجيل الرسمي ورفع الرقم الوطني ✓",
      warningBody: "ملفك الشخصي مكتمل وموثّق لدى فريق حرفة.",
      maskedNationalId,
      hasImage,
      submittedAt: Number(input.submittedAt ?? 0),
      reviewedAt: Number(input.reviewedAt ?? 0),
    };
  }

  if (teamAllowed) {
    return {
      phone: input.phone,
      role: input.role,
      phase: "TEAM_ALLOWED",
      status,
      teamAllowed: true,
      teamAllowedNote,
      rejectionReason,
      registeredAt,
      deadlineAt,
      remainingMs,
      remainingDays,
      remainingHours,
      canUseOrders: true,
      blocked: false,
      showWarning: false,
      warningTitle: "مسموح من فريق حرفة",
      warningBody: teamAllowedNote
        ? `سمح فريق حرفة لحسابك بالعمل (${teamAllowedNote}). يُفضّل رفع الرقم الوطني عند التفرغ.`
        : "سمح فريق حرفة لحسابك بمتابعة الطلبات وتجاوز شرط الرقم الوطني.",
      maskedNationalId,
      hasImage,
      submittedAt: Number(input.submittedAt ?? 0),
      reviewedAt: Number(input.reviewedAt ?? 0),
    };
  }

  const rejectedExtra =
    status === "rejected" && rejectionReason
      ? ` سبب الرفض السابق: ${rejectionReason}.`
      : "";

  if (input.role === "captain") {
    return {
      phone: input.phone,
      role: "captain",
      phase: "CAPTAIN_ID_REQUIRED",
      status,
      teamAllowed: false,
      teamAllowedNote,
      rejectionReason,
      registeredAt,
      deadlineAt,
      remainingMs: 0,
      remainingDays: 0,
      remainingHours: 0,
      canUseOrders: false,
      blocked: true,
      showWarning: true,
      warningTitle: "مطلوب إرفاق الرقم الوطني لفتح حساب الكابتن فوراً",
      warningBody: `يجب على الكابتن إرفاق الرقم الوطني وصورة البطاقة الوطنية لكي يفتح الحساب فوراً، إلا إذا سمح فريق حرفة بذلك أو تجاهل الموافقة.${rejectedExtra}`,
      maskedNationalId,
      hasImage,
      submittedAt: Number(input.submittedAt ?? 0),
      reviewedAt: Number(input.reviewedAt ?? 0),
    };
  }

  const withinGrace = nowMs <= deadlineAt;
  if (withinGrace) {
    const leftText = formatGraceRemainingArabic(remainingMs);
    return {
      phone: input.phone,
      role: input.role,
      phase: "GRACE_PERIOD",
      status,
      teamAllowed: false,
      teamAllowedNote,
      rejectionReason,
      registeredAt,
      deadlineAt,
      remainingMs,
      remainingDays,
      remainingHours,
      canUseOrders: true,
      blocked: false,
      showWarning: true,
      warningTitle: "ملفك ناقص — سيتوقف حسابك إن لم تكمل التسجيل الرسمي",
      warningBody: `يجب على المستخدم رفع الرقم الوطني خلال ثلاثة أيام من التسجيل (المتبقي: ${leftText})، وإلا سيرفضه النظام تلقائياً ما لم يسمح فريق حرفة بذلك.${rejectedExtra}`,
      maskedNationalId,
      hasImage,
      submittedAt: Number(input.submittedAt ?? 0),
      reviewedAt: Number(input.reviewedAt ?? 0),
    };
  }

  return {
    phone: input.phone,
    role: input.role,
    phase: "BLOCKED_EXPIRED",
    status,
    teamAllowed: false,
    teamAllowedNote,
    rejectionReason,
    registeredAt,
    deadlineAt,
    remainingMs: 0,
    remainingDays: 0,
    remainingHours: 0,
    canUseOrders: false,
    blocked: true,
    showWarning: true,
    warningTitle: "ملفك ناقص — سيتوقف حسابك إن لم تكمل التسجيل الرسمي",
    warningBody: `انتهت مهلة الثلاثة أيام من التسجيل دون رفع الرقم الوطني. يرفض النظام الطلبات الآن إلا إذا سمح فريق حرفة بذلك أو أتممت رفع الرقم الوطني في الإعدادات.${rejectedExtra}`,
    maskedNationalId,
    hasImage,
    submittedAt: Number(input.submittedAt ?? 0),
    reviewedAt: Number(input.reviewedAt ?? 0),
  };
}
