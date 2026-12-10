import type { OrderSoundPhase } from "./chime.ts";

export type OrderFxKind = "new_order" | "new_sub_order" | "sub_status" | "order_status";
export type OrderFxTone = "gold" | "emerald" | "teal" | "crimson";

export type OrderFxEvent = {
  id: string;
  orderId?: string;
  kind: OrderFxKind;
  phase: OrderSoundPhase;
  tone: OrderFxTone;
  kicker: string;
  title: string;
  subtitle: string;
  tradeName?: string;
  isSubOrder: boolean;
  targetRoute?: "/requests" | "/captain/jobs" | "/sub";
  at: number;
};

export type SubOrderStep = {
  id: OrderSoundPhase;
  label: string;
};

export const SUB_ORDER_STEPS: SubOrderStep[] = [
  { id: "sent", label: "تم الإرسال" },
  { id: "accepted", label: "موافقة الكابتن" },
  { id: "go", label: "بالطريق" },
  { id: "arrived", label: "وصل" },
  { id: "working", label: "قيد العمل" },
  { id: "done", label: "مكتمل" },
];

export function resolveOrderPhase(status?: string, stage?: string, workAt?: number): OrderSoundPhase {
  if (status === "cancelled" || status === "declined") return "cancelled";
  if (status === "done") return "done";
  if (status === "working" || stage === "work" || (workAt ?? 0) > 0) return "working";
  if (status === "arrived" || stage === "arrived") return "arrived";
  if (stage === "go") return "go";
  if (stage === "offer" || stage === "ask") return "offer";
  if (status === "accepted") return "accepted";
  if (status === "new") return "new";
  return "sent";
}

export function subOrderStepIndex(phase: OrderSoundPhase): number {
  switch (phase) {
    case "sent":
    case "new":
      return 0;
    case "offer":
    case "accepted":
      return 1;
    case "go":
      return 2;
    case "arrived":
      return 3;
    case "working":
      return 4;
    case "done":
      return 5;
    case "cancelled":
      return -1;
  }
}

export function buildNewOrderFx(input: {
  orderId?: string;
  tradeName?: string;
  customerName?: string;
  isSubOrder?: boolean;
  role: "captain" | "customer";
  quote?: number | null;
}): OrderFxEvent {
  const isSub = Boolean(input.isSubOrder);
  const trade = input.tradeName?.trim() || "طلب حرفة";
  const who = input.customerName?.trim();

  if (input.role === "captain") {
    return {
      id: `fx-new-${input.orderId || Date.now()}`,
      orderId: input.orderId,
      kind: isSub ? "new_sub_order" : "new_order",
      phase: "new",
      tone: isSub ? "teal" : "gold",
      kicker: isSub ? "طلب فرعي جديد على الخريطة" : "استلام طلب جديد",
      title: isSub ? `طلب فرعي جديد · ${trade}` : `طلب جديد · ${trade}`,
      subtitle: who ? `${who} بانتظار ردك الآن` : "زبون قريب بانتظار موافقتك الآن",
      tradeName: trade,
      isSubOrder: isSub,
      targetRoute: "/captain/jobs",
      at: Date.now(),
    };
  }

  return {
    id: `fx-sent-${input.orderId || Date.now()}`,
    orderId: input.orderId,
    kind: isSub ? "new_sub_order" : "new_order",
    phase: "sent",
    tone: isSub ? "teal" : "emerald",
    kicker: isSub ? "تم إرسال الطلب الفرعي" : "تم إرسال طلبك",
    title: isSub ? `طلب فرعي · ${trade}` : `طلب ${trade} قيد البحث`,
    subtitle: isSub ? "جاري إشعار أقرب كابتن لموقع الدبوس المحدد" : "جاري البحث عن أقرب كابتن متاح الآن",
    tradeName: trade,
    isSubOrder: isSub,
    targetRoute: "/requests",
    at: Date.now(),
  };
}

export function buildStatusUpdateFx(input: {
  orderId: string;
  status?: string;
  stage?: string;
  workAt?: number;
  tradeName?: string;
  actorName?: string;
  isSubOrder: boolean;
  role: "captain" | "customer";
  shopVisit?: boolean;
}): OrderFxEvent | null {
  const phase = resolveOrderPhase(input.status, input.stage, input.workAt);
  if (phase === "sent" || phase === "new") return null;

  const isSub = input.isSubOrder;
  const trade = input.tradeName?.trim() || "الطلب";
  const actor = input.actorName?.trim();
  const kind: OrderFxKind = isSub ? "sub_status" : "order_status";
  const kicker = isSub ? "تحديث حالة الطلب الفرعي" : "تحديث حالة الطلب";
  const targetRoute = input.role === "captain" ? "/captain/jobs" : "/requests";

  if (phase === "cancelled") {
    return {
      id: `fx-st-${input.orderId}-${phase}`,
      orderId: input.orderId,
      kind,
      phase,
      tone: "crimson",
      kicker,
      title: input.status === "declined" ? `تم رفض ${isSub ? "الطلب الفرعي" : "الطلب"} · ${trade}` : `تم إلغاء ${isSub ? "الطلب الفرعي" : "الطلب"} · ${trade}`,
      subtitle: input.role === "captain" ? "يمكنك استقبال طلبات جديدة فوراً" : "يمكنك إرسال طلب جديد في أي وقت",
      tradeName: trade,
      isSubOrder: isSub,
      targetRoute,
      at: Date.now(),
    };
  }

  if (phase === "done") {
    return {
      id: `fx-st-${input.orderId}-${phase}`,
      orderId: input.orderId,
      kind,
      phase,
      tone: "emerald",
      kicker,
      title: isSub ? `اكتمل الطلب الفرعي · ${trade}` : `تم إنجاز الخدمة · ${trade}`,
      subtitle: input.role === "customer" ? "شكراً لاستخدامك حرفة · يمكنك تقييم الكابتن الآن" : "تم إغلاق المهمة وتسجيل المستحقات بنجاح",
      tradeName: trade,
      isSubOrder: isSub,
      targetRoute,
      at: Date.now(),
    };
  }

  if (phase === "working") {
    return {
      id: `fx-st-${input.orderId}-${phase}`,
      orderId: input.orderId,
      kind,
      phase,
      tone: "emerald",
      kicker,
      title: `بدأ التنفيذ · ${trade}`,
      subtitle: isSub ? "الكابتن باشر العمل في موقع الطلب الفرعي" : "العمل قيد التنفيذ الآن",
      tradeName: trade,
      isSubOrder: isSub,
      targetRoute,
      at: Date.now(),
    };
  }

  if (phase === "arrived") {
    return {
      id: `fx-st-${input.orderId}-${phase}`,
      orderId: input.orderId,
      kind,
      phase,
      tone: "emerald",
      kicker,
      title: input.shopVisit
        ? input.role === "captain"
          ? `وصل الزبون إلى المحل · ${trade}`
          : `وصلت إلى المحل · ${trade}`
        : `وصل الكابتن إلى الموقع · ${trade}`,
      subtitle: isSub ? "الكابتن وصل لدبوس الطلب الفرعي الآن" : actor ? `${actor} جاهز لبدء الخدمة` : "جاهز لبدء الخدمة الآن",
      tradeName: trade,
      isSubOrder: isSub,
      targetRoute,
      at: Date.now(),
    };
  }

  if (phase === "go") {
    return {
      id: `fx-st-${input.orderId}-${phase}`,
      orderId: input.orderId,
      kind,
      phase,
      tone: isSub ? "teal" : "emerald",
      kicker,
      title: input.shopVisit
        ? input.role === "captain"
          ? `الزبون بالطريق للمحل · ${trade}`
          : `التوجه إلى المحل · ${trade}`
        : `الكابتن في الطريق · ${trade}`,
      subtitle: isSub ? "يتجه الآن إلى موقع دبوس الطلب الفرعي" : actor ? `${actor} في طريقه الآن` : "تم تثبيت الاتفاق والانطلاق للموقع",
      tradeName: trade,
      isSubOrder: isSub,
      targetRoute,
      at: Date.now(),
    };
  }

  // offer or accepted
  return {
    id: `fx-st-${input.orderId}-${phase}`,
    orderId: input.orderId,
    kind,
    phase,
    tone: "gold",
    kicker,
    title:
      input.role === "captain"
        ? input.stage === "ask"
          ? `الزبون وافق على السعر · ${trade}`
          : `تحديث العرض · ${trade}`
        : input.stage === "offer"
          ? `وصل عرض سعر من الكابتن · ${trade}`
          : `وافق الكابتن على الطلب · ${trade}`,
    subtitle:
      input.role === "captain"
        ? "أكّد الاتفاق للانتقال فوراً إلى المسار"
        : isSub
          ? "افتح الطلب الفرعي لتأكيد السعر والانطلاق"
          : "افتح الطلب لمراجعة السعر والتأكيد",
    tradeName: trade,
    isSubOrder: isSub,
    targetRoute,
    at: Date.now(),
  };
}

type FxListener = (event: OrderFxEvent) => void;
type HighlightListener = (ids: Set<string>) => void;

const fxListeners = new Set<FxListener>();
const highlightListeners = new Set<HighlightListener>();
const recentKeys = new Map<string, number>();
const highlightedIds = new Map<string, number>();

export function onOrderFx(fn: FxListener) {
  fxListeners.add(fn);
  return () => {
    fxListeners.delete(fn);
  };
}

export function markOrderHighlighted(orderId?: string, durationMs = 4500) {
  if (!orderId) return;
  const now = Date.now();
  highlightedIds.set(orderId, now + durationMs);
  notifyHighlights();
  if (typeof window !== "undefined") {
    window.setTimeout(() => {
      const exp = highlightedIds.get(orderId);
      if (exp && exp <= Date.now() + 20) {
        highlightedIds.delete(orderId);
        notifyHighlights();
      }
    }, durationMs + 50);
  }
}

function notifyHighlights() {
  const now = Date.now();
  const active = new Set<string>();
  for (const [id, exp] of highlightedIds.entries()) {
    if (exp > now) active.add(id);
    else highlightedIds.delete(id);
  }
  for (const fn of highlightListeners) fn(active);
}

export function onHighlightedOrders(fn: HighlightListener) {
  highlightListeners.add(fn);
  notifyHighlights();
  return () => {
    highlightListeners.delete(fn);
  };
}

export function emitOrderFx(event: OrderFxEvent) {
  const now = Date.now();
  const dedupeKey = `${event.kind}:${event.orderId || event.title}:${event.phase}`;
  const prev = recentKeys.get(dedupeKey) ?? 0;
  if (now - prev < 1800) return false;
  recentKeys.set(dedupeKey, now);
  if (event.orderId) markOrderHighlighted(event.orderId);
  for (const fn of fxListeners) fn(event);
  return true;
}

export function resetOrderFxDedupe() {
  recentKeys.clear();
  highlightedIds.clear();
}
