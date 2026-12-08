import { useEffect, useState } from "react";
import { iqd, meterDue } from "@/lib/format";

export function WorkMeter({
  startedAt,
  quote,
  unit,
  pausedMs = 0,
  pausedAt = 0,
  cityId = "",
  banner,
}: {
  startedAt: number;
  quote: number;
  unit: string;
  pausedMs?: number;
  pausedAt?: number;
  cityId?: string;
  banner?: string;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const due = meterDue(quote, unit, startedAt, now, pausedMs, pausedAt, cityId);
  return (
    <div className="rounded-2xl bg-[#10233d] px-4 py-3 text-white">
      {banner ? <p className="work-flash mb-2 rounded-xl px-3 py-1.5 text-center text-sm font-bold">{banner}</p> : null}
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-xs text-white/70">الوقت</p>
          <p className="text-3xl font-bold tabular-nums">{due.clock}</p>
        </div>
        <div className="text-end">
          <p className="text-xs text-white/70">الكروة</p>
          <p className="due-flash mt-1 inline-block rounded-xl px-2.5 py-1 text-2xl font-bold tabular-nums">{iqd(due.money)}</p>
        </div>
      </div>
      <p className="mt-2 text-sm text-white/80">
        {due.timed
          ? `${iqd(due.rate)} لكل ${due.per}${cityId === "baghdad" && due.factor > 1 ? ` · زحام بغداد: ${due.rush ? "ذروة" : "خفيف"}` : ""}`
          : "سعر الاتفاق ثابت، لا يتغير مع الوقت."}
      </p>
      {due.timed && (
        <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1 text-xs font-bold text-[#f0c014]">
          <span className="size-1.5 rounded-full bg-[#f0c014] animate-pulse" />
          <span>الحرفة تعمل بالوقت ضمن نظام الحِرف الوقتية في العراق</span>
        </div>
      )}
    </div>
  );
}
