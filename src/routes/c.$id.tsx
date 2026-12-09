import { Link, useNavigate, createFileRoute } from "@tanstack/react-router";
import { ChevronRight, Send } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { MakerCard } from "@/components/maker-card";
import { RequestDialog } from "@/components/request-dialog";
import { Shell } from "@/components/shell";
import { ExitMark } from "@/components/exit-mark";
import { RegisterCard, useRegistered } from "@/components/register-dialog";
import { TradePicture } from "@/components/trade-picture";
import { cityById, makersOf, tradeById, type Maker } from "@/data/catalog";
import { captainsLabel } from "@/lib/format";
import { bookingTitle, isBookingTrade, type MeetWay } from "@/lib/visit";
import { isTimedTrade, TimedTradeBadge } from "@/lib/timed-trade";
import { cn } from "@/lib/cn";
import { useApp } from "@/lib/store";
import { rosterPulse } from "@/lib/match-api";

export const Route = createFileRoute("/c/$id")({
  component: TradePage,
});

type SortId = "rating" | "price" | "years" | "jobs";

const SORTS: { id: SortId; label: string }[] = [
  { id: "rating", label: "الأعلى تقييماً" },
  { id: "price", label: "الأقل سعراً" },
  { id: "years", label: "الأكثر خبرة" },
  { id: "jobs", label: "الأكثر شغلاً" },
];

function TradePage() {
  const { id } = Route.useParams();
  const trade = tradeById(id);
  const cityId = useApp((s) => s.cityId);
  const city = cityById(cityId);
  const [scope, setScope] = useState<"city" | "all">("city");
  const [sort, setSort] = useState<SortId>("rating");
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [open, setOpen] = useState(false);
  const [meet, setMeet] = useState<MeetWay | null>(null);
  const registered = useRegistered();
  const navigate = useNavigate();
  const [liveCount, setLiveCount] = useState(0);
  const [liveNames, setLiveNames] = useState<string[]>([]);

  useEffect(() => {
    if (!trade) return;
    let stop = false;
    const load = () => {
      void rosterPulse()
        .then((row) => {
          if (stop) return;
          const hit = row.trades.find((item) => item.id === trade.id || item.id === trade.name);
          setLiveCount(hit?.n ?? 0);
          setLiveNames(hit?.names ?? []);
        })
        .catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, 30000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [trade]);

  const list = useMemo(() => {
    if (!trade) return [];
    let rows = makersOf(trade.id);
    if (scope === "city") rows = rows.filter((m) => m.cityId === cityId);
    if (onlyOpen) rows = rows.filter((m) => m.available);
    return sortMakers(rows, sort);
  }, [trade, scope, cityId, onlyOpen, sort]);
  const booking = Boolean(trade && isBookingTrade(trade.id));
  const specialists = useMemo(() => (trade ? makersOf(trade.id).filter((maker) => maker.available && maker.cityId === cityId) : []), [trade, cityId]);

  if (!trade) {
    return (
      <Shell>
        <p className="text-stone">هذه المهنة غير موجودة.</p>
        <Link to="/" className="mt-3 inline-flex font-semibold text-copper">
          رجوع للرئيسية
        </Link>
      </Shell>
    );
  }

  if (!registered) {
    return (
      <Shell>
        <RegisterCard />
      </Shell>
    );
  }

  return (
    <Shell>
      <Link to="/" className="inline-flex items-center gap-1 text-sm font-medium text-stone">
        <ChevronRight className="size-4" />
        كل الحِرف
      </Link>
      <div className="mt-3 flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
        <TradePicture id={trade.id} label={trade.name} className="h-28 w-40 shrink-0" />
        <div>
          <h1 className="text-2xl font-bold">{trade.name}</h1>
          <p className="text-sm text-stone">{trade.hint}</p>
          <p className="mt-1 text-sm text-stone">{captainsLabel(Math.max(makersOf(trade.id).length, liveCount))} بكل العراق</p>
        </div>
        </div>
        <ExitMark label="خروج" onClick={() => void navigate({ to: "/" })} />
      </div>

      {isTimedTrade(trade.id) && (
        <div className="mt-3">
          <TimedTradeBadge />
        </div>
      )}

      {booking && (
        <section className="mt-4 rounded-3xl bg-[#123a66] p-4 text-white">
          <p className="text-xs font-bold tracking-wide text-[#f0c014]">نظام الحجز</p>
          <h2 className="mt-1 text-xl font-bold">{bookingTitle(trade.id)}</h2>
          <p className="mt-1 text-sm leading-6 text-white/80">أحدكما يحدد: يأتي الكابتن إليك، أو تذهب أنت إلى المحل. العمولة واحدة.</p>
          {specialists.length > 0 && (
            <ul className="mt-3 grid gap-2">
              {specialists.slice(0, 3).map((maker) => (
                <li key={maker.id} className="flex items-center justify-between rounded-2xl bg-white/10 px-3 py-2 text-sm">
                  <span className="font-bold">{maker.name}</span>
                  <span className="text-[#f0c014]">متاح للحجز</span>
                </li>
              ))}
            </ul>
          )}
          {liveCount > 0 && specialists.length === 0 && (
            <div className="mt-3">
              <p className="text-sm leading-6 text-white/80">حرفي هذه المهنة مسجّل. أرسل الحجز ليصله.</p>
              {liveNames.length > 0 && (
                <ul className="mt-2 grid gap-2">
                  {liveNames.slice(0, 3).map((name) => (
                    <li key={name} className="flex items-center justify-between rounded-2xl bg-white/10 px-3 py-2 text-sm">
                      <span className="font-bold">{name}</span>
                      <span className="text-[#f0c014]">متاح للحجز</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div className="mt-3 grid gap-2">
            <button type="button" onClick={() => { setMeet("captain"); setOpen(true); }} className="h-12 w-full rounded-2xl bg-[#f0c014] text-base font-bold text-[#1c1712]">
              مجيء الكابتن
            </button>
            <button type="button" onClick={() => { setMeet("shop"); setOpen(true); }} className="h-12 w-full rounded-2xl bg-white text-base font-bold text-[#123a66]">
              مجيء الزبون إلى المحل
            </button>
          </div>
        </section>
      )}

      {!booking && (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="need-pulse mt-5 flex w-full items-center justify-between gap-3 rounded-3xl px-4 py-4 text-start"
      >
        <span>
          <span className="block text-base font-bold">اطلب كابتن الآن — إرسال سريع</span>
        </span>
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-copper text-on-copper">
          <Send className="size-5" />
        </span>
      </button>
      )}

      <div className="mt-5 flex flex-wrap gap-2">
        <FilterButton active={scope === "city"} onClick={() => setScope("city")}>
          في {city?.name ?? "محافظتي"}
        </FilterButton>
        <FilterButton active={scope === "all"} onClick={() => setScope("all")}>
          كل العراق
        </FilterButton>
        <FilterButton active={onlyOpen} onClick={() => setOnlyOpen((v) => !v)}>
          المتاحون فقط
        </FilterButton>
      </div>
      <div className="mt-3 flex gap-2 overflow-x-auto no-scrollbar">
        {SORTS.map((item) => (
          <FilterButton key={item.id} active={sort === item.id} onClick={() => setSort(item.id)}>
            {item.label}
          </FilterButton>
        ))}
      </div>

      {list.length === 0 && liveCount === 0 ? (
        <div className="mt-8 rounded-3xl bg-paper px-4 py-8 text-center ring-1 ring-line">
          <p className="font-bold">لا يوجد حرفي مسجّل</p>
          <p className="mt-1 text-sm text-stone">الأسماء غير الحقيقية محذوفة. بعد موافقة فريق حرفة على استمارة الحرفي يظهر اسمه هنا، أو أرسل طلباً مفتوحاً.</p>
          {scope === "city" && (
            <button type="button" onClick={() => setScope("all")} className="mt-4 font-semibold text-copper">
              اعرض كل العراق
            </button>
          )}
        </div>
      ) : list.length === 0 ? (
        <div className="mt-4 grid gap-3">
          {liveNames.map((name) => (
            <div key={name} className="flex items-center justify-between rounded-3xl bg-paper px-4 py-3 ring-1 ring-line">
              <span className="font-bold">{name}</span>
              <span className="text-sm font-semibold text-[#146c36]">مسجّل</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {list.map((maker) => (
            <MakerCard key={maker.id} maker={maker} />
          ))}
        </div>
      )}

      <RequestDialog
        open={open}
        onOpenChange={setOpen}
        tradeId={trade.id}
        meet={meet}
        makerId={meet === "shop" && specialists[0] ? specialists[0].id : null}
        makerName={meet === "shop" && specialists[0] ? specialists[0].name : null}
      />
    </Shell>
  );
}

function FilterButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "h-10 shrink-0 rounded-full px-3 text-sm font-medium ring-1",
        active ? "bg-[#1c1712] text-on-copper ring-[#1c1712]" : "bg-paper ring-line",
      )}
    >
      {children}
    </button>
  );
}

function sortMakers(rows: Maker[], sort: SortId) {
  return [...rows].sort((a, b) => {
    if (sort === "price") return a.price - b.price;
    if (sort === "years") return b.years - a.years;
    if (sort === "jobs") return b.jobs - a.jobs;
    return b.rating - a.rating || b.reviews - a.reviews;
  });
}
