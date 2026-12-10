/** حجز الحلاق والخياط وكشف الأعطال وورش السيارات: أحد الطرفين يحدد من يذهب لمن. */
const BOOKING = new Set(["barber", "tailor", "mechanic", "autobody", "autoelec", "diag"]);

export const FREE_GUEST_VISITS = 0;

export type MeetWay = "captain" | "shop";

export function isBookingTrade(tradeId: string) {
  return BOOKING.has(tradeId);
}

export function customerVisits(tradeId: string) {
  return isBookingTrade(tradeId);
}

export function meetOf(value: unknown): MeetWay | undefined {
  return value === "captain" || value === "shop" ? value : undefined;
}

/** المحل فقط للمهن الست المخصصة للحجز إذا اختار أحد الطرفين مجيء الزبون. مجيء الكابتن يعني الذهاب إلى بيت الزبون. */
export function shopVisit(tradeId: string, meet?: string | null) {
  if (!isBookingTrade(tradeId)) return false;
  return meet !== "captain";
}

export function bookingTitle(tradeId: string) {
  if (tradeId === "barber") return "حجز عند الحلاق";
  if (tradeId === "tailor") return "حجز عند الخياط";
  if (tradeId === "diag") return "حجز كشف الأعطال";
  if (BOOKING.has(tradeId)) return "حجز في ورشة السيارات";
  return "";
}

export function meetLabel(meet?: string | null) {
  if (meet === "captain") return "مجيء الكابتن إلى الزبون";
  if (meet === "shop") return "مجيء الزبون إلى المحل";
  return "لم يُحدد بعد من يذهب";
}
