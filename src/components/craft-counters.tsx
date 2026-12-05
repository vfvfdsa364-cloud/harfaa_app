import { useEffect, useState } from "react";
import { iqd, meterDue } from "@/lib/format";

/** عداد العمل. الساعة واليوم تُحسبان بعد بدء العمل. الوصول وحده لا يبدأ العد. */
export function CraftCounters({
  quote,
  unit,
  running,
  startedAt = 0,
  pausedMs = 0,
  pausedAt = 0,
  cityId = "",
}: {
  quote: number;
  unit: string;
  running: boolean;
  startedAt?: number;
  pausedMs?: number;
  pausedAt?: number;
  cityId?: string;
}) {
  const craft = unit.trim() || "زيارة";
  const timed = /ساعة|يوم/.test(craft);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running || !timed || !startedAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running, timed, startedAt]);
  const due = running && timed && startedAt ? meterDue(quote, craft, startedAt, now, pausedMs, pausedAt, cityId) : null;
  return (
    <div className="grid grid-cols-2 gap-2">
      <div className="rounded-2xl bg-[#10233d] px-3 py-3 text-white">
        <p className="text-xs text-white/70">{due ? "الوقت" : "عداد الاتفاق"}</p>
        <p className="mt-1 text-xl font-bold">{due ? due.clock : iqd(quote)}</p>
        <p className="mt-1 text-xs text-white/75">{running ? "يعمل" : "بانتظار التأكيد"}</p>
      </div>
      <div className="rounded-2xl bg-[#146c36] px-3 py-3 text-white">
        <p className="text-xs text-white/75">{due ? "الكروة" : "عداد الحرفة"}</p>
        <p className="mt-1 text-xl font-bold">{due ? iqd(due.money) : craft}</p>
        <p className="mt-1 text-xs text-white/80">{running ? (due ? `حسب ${due.per}` : "جارٍ التنفيذ") : "لم يبدأ"}</p>
      </div>
      <p className="col-span-2 text-center text-xs font-bold text-[#146c36]">
        {timed ? "يبدأ الحساب بعد تأكيد بدء العمل، لا عند وصول الكابتن." : "هذه الحرفة ليست بالساعة أو اليوم. المبلغ المتفق عليه ثابت."}
      </p>
    </div>
  );
}
