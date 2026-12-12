export const CUSTOMER_TOPUP_AMOUNTS = [5000, 10000, 15000, 20000, 25000, 50000, 100000] as const;
export const MIN_ONLINE_PAY_IQD = 1000;
export const MAX_ONLINE_PAY_IQD = 5_000_000;
export const DEFAULT_COMMISSION_RATE = 10;

export type OnlinePaymentSplit = {
  grossAmount: number;
  commission: number;
  captainNet: number;
  releaseHeldAmount: number;
};

/**
 * Computes the exact online service payment split from a customer's digital wallet to a captain.
 * Prevents double-charging commission when a captain already has a held fee on the same job.
 */
export function computeOnlinePaymentSplit(input: {
  amount: number;
  feeRate?: number;
  existingHeldFee?: number;
  trialFree?: boolean;
}): OnlinePaymentSplit {
  const grossAmount = Math.round(Number(input.amount) || 0);
  if (!Number.isFinite(grossAmount) || grossAmount < MIN_ONLINE_PAY_IQD || grossAmount > MAX_ONLINE_PAY_IQD) {
    throw new Error("المبلغ يجب أن يكون بين 1,000 و 5,000,000 دينار.");
  }
  const rate = Math.max(0, Math.min(30, Number(input.feeRate ?? DEFAULT_COMMISSION_RATE) || 0));
  const commission = input.trialFree ? 0 : Math.round((grossAmount * rate) / 100);
  const captainNet = Math.max(0, grossAmount - commission);
  const releaseHeldAmount = Math.max(0, Math.round(Number(input.existingHeldFee) || 0));
  return {
    grossAmount,
    commission,
    captainNet,
    releaseHeldAmount,
  };
}

export type OwnerZainCashSource = "CAPTAIN_TOPUP" | "CUSTOMER_TOPUP" | "COMMISSION" | "WITHDRAWAL";

export type OwnerZainCashRow = {
  source: OwnerZainCashSource | string;
  amount: number;
};

export type OwnerZainCashSummary = {
  captainWalletInflow: number;
  customerWalletInflow: number;
  commissionsInflow: number;
  grossZainCashTotal: number;
  totalWithdrawn: number;
  /** أرباح العمولة فقط. أرصدة المستخدمين لا تدخل. */
  availableToWithdraw: number;
  /** ما سُحب سابقاً فوق العمولات، من أرصدة المستخدمين. */
  overdrawn: number;
};

/**
 * الرصيد القابل للسحب = استقطاعات العمولة − سحوبات المالك.
 * شحن الكباتن والزبائن يبقى ظاهراً ولا يدخل في السحب.
 */
export function summarizeOwnerZainCash(rows: OwnerZainCashRow[]): OwnerZainCashSummary {
  let captainWalletInflow = 0;
  let customerWalletInflow = 0;
  let commissionsInflow = 0;
  let totalWithdrawn = 0;

  for (const row of rows) {
    const value = Math.max(0, Math.round(Number(row.amount) || 0));
    if (value <= 0) continue;
    if (row.source === "CAPTAIN_TOPUP") captainWalletInflow += value;
    else if (row.source === "CUSTOMER_TOPUP") customerWalletInflow += value;
    else if (row.source === "COMMISSION") commissionsInflow += value;
    else if (row.source === "WITHDRAWAL") totalWithdrawn += value;
  }

  const grossZainCashTotal = captainWalletInflow + customerWalletInflow + commissionsInflow;
  const commissionProfit = commissionsInflow - totalWithdrawn;
  const availableToWithdraw = Math.max(0, commissionProfit);

  return {
    captainWalletInflow,
    customerWalletInflow,
    commissionsInflow,
    grossZainCashTotal,
    totalWithdrawn,
    availableToWithdraw,
    overdrawn: commissionProfit < 0 ? -commissionProfit : 0,
  };
}

export const OWNER_COMMISSION_WITHDRAW_LABEL = "سحب من أرباح العمولة إلى زين كاش";
export const OWNER_COMMISSION_WITHDRAW_NOTE = "سحب أرباح العمولة إلى محفظة زين كاش";

export function validateOwnerWithdrawal(input: {
  amount: number;
  availableToWithdraw: number;
  destinationPhone: string;
}) {
  const amount = Math.round(Number(input.amount) || 0);
  const available = Math.max(0, Math.round(Number(input.availableToWithdraw) || 0));
  const phone = String(input.destinationPhone ?? "").replace(/\s/g, "");
  if (!/^07\d{9}$/.test(phone)) {
    throw new Error("رقم محفظة زين كاش المستلمة غير صالح.");
  }
  if (!Number.isFinite(amount) || amount < MIN_ONLINE_PAY_IQD) {
    throw new Error("أقل مبلغ للسحب هو 1,000 دينار.");
  }
  if (amount > available) {
    throw new Error("المبلغ أكبر من أرباح العمولة المتاحة. أرصدة المستخدمين غير قابلة للسحب.");
  }
  return { amount, destinationPhone: phone };
}
