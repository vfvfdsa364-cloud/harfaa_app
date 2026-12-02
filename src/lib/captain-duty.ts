export type AccountState = "PENDING_APPROVAL" | "APPROVED" | "REJECTED" | "SUSPENDED";

/** حالة الحساب من أعمدة الاستمارة والحظر. من دون استمارة قديمة يُعامل الكابتن كموافَق عليه حتى لا يُقفل حساب يعمل. */
export function deskAccountState(input: { banned: boolean; hasDesk: boolean; approvedAt: number; rejectedAt: number }): AccountState {
  if (input.banned) return "SUSPENDED";
  if (!input.hasDesk) return "APPROVED";
  if (input.rejectedAt > 0 && !(input.approvedAt > input.rejectedAt)) return "REJECTED";
  if (!(input.approvedAt > 0)) return "PENDING_APPROVAL";
  return "APPROVED";
}
