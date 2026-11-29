import { tradeById } from "@/data/catalog";

export const WELCOME_CREDIT = 50000;
export const WALLET_FLOOR = -5000;
export const MIN_JOB_WALLET = WALLET_FLOOR;
export const LOW_WALLET_MESSAGE = "رسالة من الإدارة: رصيدك صفر. الحساب مقفل حتى تشحن الرصيد.";

export function requestsClosed(balance: number, trialOpen = true) {
  if (trialOpen) return false;
  return balance <= 0;
}
export const VOUCHER_AMOUNTS = [5000, 10000, 15000, 20000, 25000] as const;

const GROUP_RATE: Record<string, number> = {
  "معدات ثقيلة": 10,
  "سائقو شاحنات": 10,
  "بناء وتشطيب": 10,
  "حديد ولحام": 10,
  "سيارات ومكائن": 10,
  "سائقو حافلات وسيارات": 10,
  "كهرباء وماء": 10,
  "البيت والخدمات": 10,
  "أناقة وطعام": 10,
  "رعاية وتعليم": 10,
  "تقنية": 10,
  "أكل وتموين": 10,
};

export function hardshipRate(tradeId: string) {
  const group = tradeById(tradeId)?.group ?? "";
  return GROUP_RATE[group] ?? 10;
}

export const CASH_COMMISSION_RATE = 0.1;

export function cashCommission(amount: number) {
  return Math.round(Math.max(0, Math.round(amount)) * CASH_COMMISSION_RATE);
}

export function creditFee(quote: number, tradeId: string) {
  const rate = hardshipRate(tradeId);
  const amount = Math.max(0, Math.round(Number(quote) || 0));
  return { rate, fee: Math.round((amount * rate) / 100) };
}
