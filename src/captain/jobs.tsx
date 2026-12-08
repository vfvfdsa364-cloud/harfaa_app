import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { CaptainJobCard } from "@/captain/job-card";
import { JobRadar } from "@/captain/radar";
import { CaptainOpenOffers } from "@/components/match-desk";
import { Shell } from "@/components/shell";
import { sameTrade, tradeById } from "@/data/catalog";
import { cn } from "@/lib/cn";
import { RADAR_KM } from "@/lib/match";
import { droppedName, useApp, type CaptainJob } from "@/lib/store";

const FILTERS: { id: "all" | CaptainJob["status"]; label: string }[] = [
  { id: "all", label: "الكل" },
  { id: "accepted", label: "مقبولة" },
];

export function CaptainJobs() {
  const captain = useApp((s) => s.captain);
  const hidden = useApp((s) => s.hidden);
  const jobs = useApp((s) => s.captainJobs).filter((job) => {
    if (job.status === "new" || hidden.includes(job.id) || droppedName(job.customerName) || job.status === "done") return false;
    if (!captain?.tradeId || !sameTrade(job.tradeId, captain.tradeId)) return false;
    return true;
  });
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");
  const list = filter === "all" ? jobs : jobs.filter((job) => job.status === filter);

  if (!captain) {
    return (
      <Shell>
        <p className="text-stone">سجّل حرفتك أولاً حتى تستقبل الطلبات.</p>
        <Link to="/captain" className="mt-3 inline-flex font-semibold text-copper">
          تسجيل الكابتن
        </Link>
      </Shell>
    );
  }

  return (
    <Shell>
      <h1 className="text-2xl font-bold">طلبات الشغل</h1>
      <p className="mt-1 text-sm text-[#4e5d6e]">تنتظر هنا وتختار الطلب المناسب لحرفتك. طلبات الحِرف الثانية ما تظهر.</p>
      <div className="no-scrollbar mt-4 flex gap-2 overflow-x-auto">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setFilter(item.id)}
            className={cn(
              "h-10 shrink-0 rounded-full px-3 text-sm font-semibold ring-1",
              filter === item.id ? "bg-[#1c1712] text-on-copper ring-[#1c1712]" : "bg-paper ring-line",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="mt-4 grid gap-3">
        <CaptainOpenOffers />
        {list.length === 0 && (
          <JobRadar
            found={false}
            km={RADAR_KM}
            caption={`يبحث عن زبائن ${tradeById(captain.tradeId)?.name ?? "حرفتك"} ضمن ${RADAR_KM} كم`}
          />
        )}
        {list.map((job) => (
          <CaptainJobCard key={job.id} job={job} />
        ))}
      </div>
    </Shell>
  );
}
