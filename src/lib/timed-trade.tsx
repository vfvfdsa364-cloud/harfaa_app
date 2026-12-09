import { TRADES, tradeById } from "@/data/catalog";
import { cn } from "@/lib/cn";
import { timedBill } from "@/lib/format";
import { distanceFareTrade } from "@/lib/order-status";

export const TIMED_TRADE_PHRASE = "الحرفة تعمل بالوقت ضمن نظام الحِرف الوقتية في العراق";

export function isTimedTrade(tradeIdOrName?: string, byTime?: boolean | null): boolean {
  if (!tradeIdOrName) return byTime === true;
  const trade = tradeById(tradeIdOrName) || TRADES.find((item) => item.name === tradeIdOrName || item.id === tradeIdOrName);
  // مركبات الركاب وكيا حمل ممنوعة تماماً من نظام الوقت وتعمل بنظام الكروة الخوارزمية الثابتة حسب المسافة
  if (distanceFareTrade(trade?.id ?? tradeIdOrName)) return false;
  if (byTime === false) return false;
  if (byTime === true) return true;
  if (!trade) return false;
  return timedBill(trade.unit, byTime);
}

export function TimedTradeBadge({
  tradeIdOrName,
  byTime,
  className,
  compact = false,
}: {
  tradeIdOrName?: string;
  byTime?: boolean | null;
  className?: string;
  compact?: boolean;
}) {
  if (tradeIdOrName !== undefined && !isTimedTrade(tradeIdOrName, byTime)) {
    return null;
  }
  if (compact) {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-full bg-[#123a66] px-2.5 py-0.5 text-[11px] font-bold text-white shadow-xs",
          className,
        )}
      >
        <span className="size-1.5 rounded-full bg-[#f0c014] animate-pulse" />
        <span>{TIMED_TRADE_PHRASE}</span>
      </span>
    );
  }

  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-xl bg-[#123a66]/10 px-3 py-2 text-xs font-bold text-[#123a66] ring-1 ring-[#123a66]/20",
        className,
      )}
    >
      <span className="size-2 shrink-0 rounded-full bg-[#123a66] animate-pulse" />
      <span>{TIMED_TRADE_PHRASE}</span>
    </div>
  );
}
