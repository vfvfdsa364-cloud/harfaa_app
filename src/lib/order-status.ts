import { tradeById } from "@/data/catalog";
import { canFinishStage } from "@/lib/finish-stage";

export { canFinishStage };

export const ORDER_STATUS = {
  IDLE: "IDLE",
  SEARCHING: "SEARCHING",
  CAPTAIN_FOUND: "CAPTAIN_FOUND",
  CAPTAIN_ON_WAY: "CAPTAIN_ON_WAY",
  ARRIVED: "ARRIVED",
  IN_PROGRESS: "IN_PROGRESS",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
} as const;

export type OrderStatus = (typeof ORDER_STATUS)[keyof typeof ORDER_STATUS];

const PASSENGER = "سائقو حافلات وسيارات";
const DELIVERY = new Set(["delivery", "amanah", "gas", "kerosene", "car-airport"]);

const RIDE: Record<OrderStatus, string> = {
  IDLE: "اختر السيارة",
  SEARCHING: "جارٍ البحث عن السائق",
  CAPTAIN_FOUND: "تم العثور على السائق",
  CAPTAIN_ON_WAY: "السائق في الطريق إليك",
  ARRIVED: "وصل السائق",
  IN_PROGRESS: "جار توصيل الزبون",
  COMPLETED: "انتهت الرحلة",
  CANCELLED: "أُلغيت الرحلة",
};

const DELIVER: Record<OrderStatus, string> = {
  IDLE: "اختر خدمة التوصيل",
  SEARCHING: "جارٍ البحث عن موصّل",
  CAPTAIN_FOUND: "تم العثور على الموصّل",
  CAPTAIN_ON_WAY: "الموصّل في الطريق",
  ARRIVED: "وصل الموصّل",
  IN_PROGRESS: "جارٍ التوصيل",
  COMPLETED: "تم التسليم",
  CANCELLED: "أُلغي التوصيل",
};

const CRAFT: Record<OrderStatus, string> = {
  IDLE: "اختر الحرفة التي تحتاجها",
  SEARCHING: "جارٍ إرسال الطلب إلى الحرفي",
  CAPTAIN_FOUND: "تم الاتفاق مع الحرفي",
  CAPTAIN_ON_WAY: "الحرفي في الطريق إليك",
  ARRIVED: "وصل الحرفي",
  IN_PROGRESS: "العمل جارٍ",
  COMPLETED: "تم العمل",
  CANCELLED: "تم إلغاء الطلب",
};

const TONE: Record<OrderStatus, string> = {
  IDLE: "bg-sand text-stone",
  SEARCHING: "bg-[#f0c014] text-[#1c1712]",
  CAPTAIN_FOUND: "bg-[#123a66] text-white",
  CAPTAIN_ON_WAY: "bg-[#123a66] text-white",
  ARRIVED: "bg-[#146c36] text-white",
  IN_PROGRESS: "work-flash bg-[#146c36] text-white",
  COMPLETED: "bg-[#146c36]/15 text-[#146c36]",
  CANCELLED: "bg-[#9f1d1d] text-white",
};

import { shopVisit } from "@/lib/visit";

type StatusRow = { status?: string; stage?: string; tradeId?: string; meet?: string | null; role?: "customer" | "captain" };

const DISTANCE_FARE_EXTRA = new Set(["kia-cargo"]);

export function passengerTrade(tradeId?: string) {
  return tradeById(tradeId ?? "")?.group === PASSENGER;
}

/** مركبات الركاب وكيا حمل: تعمل بنظام الكروة الخوارزمية حسب المسافة وتُمنع من الحساب بالوقت. */
export function distanceFareTrade(tradeId?: string) {
  return passengerTrade(tradeId) || DISTANCE_FARE_EXTRA.has(tradeId ?? "");
}

/** حالات الطلب التي يفهمها باقي التطبيق. البحث والمطابقة لا تُخزَّن هنا. */
export function normalizeLiveStatus(status?: string | null): "new" | "accepted" | "declined" | "done" | "cancelled" {
  if (status === "declined") return "declined";
  if (status === "cancelled") return "cancelled";
  if (status === "done") return "done";
  if (status === "accepted" || status === "matched" || status === "working" || status === "arrived") return "accepted";
  return "new";
}

export function orderStatusOf(row: StatusRow): OrderStatus {
  const status = row.status ?? "";
  const stage = row.stage ?? "";
  if (status === "cancelled" || status === "declined") return ORDER_STATUS.CANCELLED;
  if (status === "done") return ORDER_STATUS.COMPLETED;
  if (status === "working" || stage === "work" || stage === "pay") return ORDER_STATUS.IN_PROGRESS;
  if (status === "arrived" || stage === "arrived") return ORDER_STATUS.ARRIVED;
  if (stage === "go") return ORDER_STATUS.CAPTAIN_ON_WAY;
  if (status === "accepted" || status === "matched" || stage === "offer" || stage === "ask" || stage === "fee") return ORDER_STATUS.CAPTAIN_FOUND;
  if (status === "sent" || status === "new" || status === "searching" || status === "offered" || status === "") return ORDER_STATUS.SEARCHING;
  return ORDER_STATUS.IDLE;
}

export function deliveryTrade(tradeId?: string) {
  return DELIVERY.has(tradeId ?? "");
}

export function orderStatusLabel(row?: StatusRow | null) {
  if (!row) return CRAFT.IDLE;
  const status = orderStatusOf(row);
  if (row.tradeId && shopVisit(row.tradeId, row.meet)) {
    if (status === ORDER_STATUS.CAPTAIN_ON_WAY) {
      return row.role === "captain" ? "الزبون في الطريق إلى المحل" : "أنت في الطريق إلى المحل";
    }
    if (status === ORDER_STATUS.ARRIVED) {
      return row.role === "captain" ? "وصل الزبون إلى المحل" : "وصلت إلى المحل";
    }
  }
  const words = deliveryTrade(row.tradeId) ? DELIVER : passengerTrade(row.tradeId) ? RIDE : CRAFT;
  return words[status];
}

export function orderStatusTone(row?: StatusRow | null) {
  if (!row) return TONE.IDLE;
  return TONE[orderStatusOf(row)];
}