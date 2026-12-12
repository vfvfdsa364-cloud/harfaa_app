export const USER_PAYOUT_METHODS = ["zain", "asia", "qi"] as const;
export type UserPayoutMethod = (typeof USER_PAYOUT_METHODS)[number];
export const MIN_USER_WITHDRAW = 1000;

export const USER_PAYOUT_LABEL: Record<UserPayoutMethod, string> = {
  zain: "زين كاش",
  asia: "آسيا حوالة",
  qi: "سوبر كي",
};

export function isUserPayoutMethod(value: string): value is UserPayoutMethod {
  return value === "zain" || value === "asia" || value === "qi";
}

export function spendableBalance(balance: number, pending = 0) {
  const held = Math.max(0, Math.round(Number(balance) || 0));
  const locked = Math.max(0, Math.round(Number(pending) || 0));
  return Math.max(0, held - locked);
}

export function userWithdrawDecision(spendable: number, amount: number) {
  const value = Math.round(Number(amount) || 0);
  if (value < MIN_USER_WITHDRAW) return { ok: false as const, reason: "min" as const, amount: value };
  if (value > Math.max(0, Math.round(spendable) || 0)) return { ok: false as const, reason: "over" as const, amount: value };
  return { ok: true as const, reason: "" as const, amount: value };
}

export function userWithdrawNote(method: UserPayoutMethod) {
  return `سحب إلى ${USER_PAYOUT_LABEL[method]}`;
}

