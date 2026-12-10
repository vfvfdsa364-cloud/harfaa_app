import { CloudRain } from "lucide-react";
import { CaptainActivePanel } from "@/captain/job";
import { WazeGo } from "@/captain/waze-go";
import { ExitMark } from "@/components/exit-mark";
import { CompactNote } from "@/components/match-desk";
import { useHighlightedOrders } from "@/components/order-fx-overlay";
import { cityById, cityPoint, tradeById } from "@/data/catalog";
import { cn } from "@/lib/cn";
import { timeAgo } from "@/lib/format";
import { wazeNav } from "@/lib/geo";
import { orderStatusLabel, orderStatusTone } from "@/lib/order-status";
import { WHEN_OPTIONS, droppedName, useApp, type CaptainJob } from "@/lib/store";
import { isTimedTrade, TimedTradeBadge } from "@/lib/timed-trade";
import { customerVisits, meetLabel, shopVisit } from "@/lib/visit";

export function CaptainJobCard({ job }: { job: CaptainJob }) {
  const city = cityById(job.cityId);
  const trade = tradeById(job.tradeId);
  const hideCard = useApp((s) => s.hideCard);
  const hidden = useApp((s) => s.hidden);
  const highlightedIds = useHighlightedOrders();
  const when = WHEN_OPTIONS.find((item) => item.id === job.when)?.label ?? "";
  const going = job.status === "accepted" && (job.stage ?? "confirm") === "go";
  const place = job.lat != null && job.lng != null ? { lat: job.lat, lng: job.lng } : cityPoint(job.cityId);
  const fxPop = highlightedIds.has(job.id) || (job.requestId ? highlightedIds.has(job.requestId) : false);
  if (hidden.includes(job.id) || droppedName(job.customerName)) return null;

  return (
    <article className={cn("overflow-hidden rounded-2xl bg-paper", fxPop ? "harfaa-fx-card-pop ring-2 ring-[#f0c014]" : "ring-1 ring-line")}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn("rounded-full px-2.5 py-1 text-xs font-bold", orderStatusTone(job))}>{orderStatusLabel({ ...job, role: "captain" })}</span>
          {job.pinned && <span className="truncate text-xs font-bold text-[#0a524c]">· طلب فرعي</span>}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-stone">{timeAgo(job.createdAt)}</span>
          <ExitMark label="إغلاق البطاقة" onClick={() => hideCard(job.id)} className="size-8" />
        </div>
      </div>
      <div className="px-4 py-3">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-base font-bold">{trade?.name ?? "حرفة"}</h3>
          {job.urgent && <span className="text-xs font-bold text-[#c2410c]">مستعجل</span>}
          {job.hardship && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#f0c014] px-2 py-1 text-[11px] font-bold text-[#1c1712]">
              <CloudRain className="size-3.5" />
              +٢٥٪
            </span>
          )}
        </div>
        <p className="mt-0.5 text-sm font-medium">{job.customerName}</p>
        <p className="mt-1 text-sm text-stone">
          {job.status !== "new" && job.phone ? <span dir="ltr">{job.phone}</span> : "موقع الهاتف"}
          {city ? ` · ${city.name}` : ""}
          {when ? ` · ${when}` : ""}
        </p>
        {job.note && (
          <div className="mt-2.5">
            <CompactNote note={job.note} />
          </div>
        )}
        {isTimedTrade(job.tradeId, job.byTime) && (
          <div className="mt-2">
            <TimedTradeBadge />
          </div>
        )}
        {customerVisits(job.tradeId) && <p className="mt-2 text-sm font-bold text-[#123a66]">{meetLabel(job.meet)}</p>}
      </div>

      {job.status === "new" ? (
        <div className="flex items-center justify-end border-t border-line px-3 py-2.5">
          <p className="text-xs font-bold text-stone">القبول من العرض المنبثق فقط</p>
        </div>
      ) : (
        <div className="grid gap-3 border-t border-line px-3 py-3">
          <div className="flex flex-wrap items-center justify-end gap-2">
            {going && !shopVisit(job.tradeId, job.meet) && <WazeGo compact href={wazeNav(place)} />}
            {going && shopVisit(job.tradeId, job.meet) && (
              <span className="rounded-xl bg-[#123a66]/10 px-3 py-1.5 text-xs font-bold text-[#123a66]">
                الزبون قادم إلى موقعك
              </span>
            )}
            {job.status === "accepted" && job.stage === "arrived" && shopVisit(job.tradeId, job.meet) && (
              <span className="arrive-pulse inline-flex items-center gap-1.5 rounded-xl bg-[#146c36] px-3 py-1.5 text-xs font-bold text-white">
                <span className="size-2 rounded-full bg-[#f0c014] animate-ping" />
                الزبون وصل للموقع!
              </span>
            )}
          </div>
          <CaptainActivePanel job={job} embedded />
        </div>
      )}
    </article>
  );
}
