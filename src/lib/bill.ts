import { distanceFareTrade } from "@/lib/order-status";

/** كشفية المعاينة مشمولة في السعر المتفق، وليست مبلغاً يُضاف فوقه. */
export const INSPECTION_IQD = 5000;

export function inspectionBill(tradeId: string | undefined, quote: number | null | undefined) {
  const amount = Math.max(0, Math.round(Number(quote) || 0));
  if (amount < 1000 || distanceFareTrade(tradeId)) return { amount, visit: false as const };
  return { amount, visit: true as const, off: Math.min(INSPECTION_IQD, amount) };
}
