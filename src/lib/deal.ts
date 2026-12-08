export type DealCode =
  | "CREATED"
  | "PENDING_CAPTAIN"
  | "PRICE_NEGOTIATION"
  | "PRICE_ACCEPTED"
  | "CAPTAIN_ON_THE_WAY"
  | "ARRIVED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED";

export type PriceBid = {
  amount: number;
  by: "customer" | "captain";
  at: number;
  kind: "ask" | "agree" | "counter" | "reject";
};

export const DEAL_LABEL: Record<DealCode, string> = {
  CREATED: "أُنشئ الطلب",
  PENDING_CAPTAIN: "بانتظار كابتن التخصص",
  PRICE_NEGOTIATION: "تفاوض على السعر",
  PRICE_ACCEPTED: "تم الاتفاق على السعر",
  CAPTAIN_ON_THE_WAY: "الكابتن في الطريق",
  ARRIVED: "وصل الكابتن",
  IN_PROGRESS: "الخدمة قيد التنفيذ",
  COMPLETED: "اكتملت الخدمة",
  CANCELLED: "أُلغي الطلب",
};

export function dealStatusOf(row: { status?: string | null; stage?: string | null }): DealCode {
  const status = row.status ?? "";
  const stage = row.stage ?? "";
  if (status === "cancelled" || status === "declined") return "CANCELLED";
  if (status === "done") return "COMPLETED";
  if (status === "working" || stage === "work" || stage === "pay") return "IN_PROGRESS";
  if (status === "arrived" || stage === "arrived") return "ARRIVED";
  if (stage === "go") return "CAPTAIN_ON_THE_WAY";
  if (stage === "ask") return "PRICE_ACCEPTED";
  if (stage === "offer" || stage === "fee" || status === "accepted" || status === "matched") return "PRICE_NEGOTIATION";
  if (status === "new" || status === "sent" || status === "searching" || status === "offered") return "PENDING_CAPTAIN";
  return "CREATED";
}

import { shopVisit } from "@/lib/visit";

export function dealLabel(row: { status?: string | null; stage?: string | null; tradeId?: string | null; meet?: string | null; role?: "customer" | "captain" }) {
  const code = dealStatusOf(row);
  if (row.tradeId && shopVisit(row.tradeId, row.meet)) {
    if (code === "CAPTAIN_ON_THE_WAY") {
      return row.role === "captain" ? "الزبون في الطريق إلى المحل" : "في الطريق إلى المحل";
    }
    if (code === "ARRIVED") {
      return row.role === "captain" ? "وصل الزبون إلى المحل" : "وصلت إلى المحل";
    }
  }
  return DEAL_LABEL[code];
}

export function cleanBids(value: unknown): PriceBid[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, 20)
    .map((item) => {
      const row = item as Partial<PriceBid>;
      const amount = Math.round(Number(row.amount) || 0);
      const by = row.by === "captain" ? "captain" : row.by === "customer" ? "customer" : "";
      const kind = row.kind === "agree" || row.kind === "counter" || row.kind === "reject" || row.kind === "ask" ? row.kind : "";
      const at = Number(row.at);
      if (!by || !kind || amount < 0 || amount > 50_000_000 || !Number.isFinite(at)) return null;
      return { amount, by, kind, at } satisfies PriceBid;
    })
    .filter((item): item is PriceBid => Boolean(item));
}
