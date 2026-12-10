import { Link, createFileRoute } from "@tanstack/react-router";
import { BadgeCheck, MapPin, Search, ShieldCheck, Sparkles, Star, Wrench } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import { ExitMark } from "@/components/exit-mark";
import { MakerCard } from "@/components/maker-card";
import { Shell } from "@/components/shell";
import { TradePicture } from "@/components/trade-picture";
import {
  CITIES,
  TRADES,
  inCity,
  makerCount,
  searchMakers,
  searchTrades,
  tradeById,
  tradeGroups,
  type Trade,
} from "@/data/catalog";
import { arNum, captainsLabel, iqd } from "@/lib/format";
import { isBookingTrade } from "@/lib/visit";
import { isTimedTrade } from "@/lib/timed-trade";
import { cn } from "@/lib/cn";
import { AppMark } from "@/lib/brand";
import { useApp } from "@/lib/store";
import { useRegistered } from "@/components/register-dialog";
import { DayNote } from "@/components/day-note";
import { HuntBar } from "@/components/match-desk";
import { orderStatusLabel } from "@/lib/order-status";
import { isIraqiPhone, rememberedCaptainPhone } from "@/lib/phone";
import { searchStale } from "@/lib/match";
import { rosterPulse } from "@/lib/match-api";

type PulseRow = { n: number; ready: number };
let livePulse: Record<string, PulseRow> = {};
const pulseWatch = new Set<() => void>();

function publishPulse(next: Record<string, PulseRow>) {
  livePulse = next;
  pulseWatch.forEach((fn) => fn());
}

function useLivePulse(tradeId: string) {
  const rows = useSyncExternalStore(
    (fn) => {
      pulseWatch.add(fn);
      return () => pulseWatch.delete(fn);
    },
    () => livePulse,
    () => livePulse,
  );
  return rows[tradeId];
}

export const Route = createFileRoute("/")({
  component: Home,
});

function installCaptain() {
  const url = "https://harfaa.com/captain?edition=captain";
  if (/Android/i.test(navigator.userAgent)) {
    const fallback = encodeURIComponent(url);
    window.location.href = `intent://harfaa.com/captain?edition=captain#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${fallback};end`;
    return;
  }
  const opened = window.open(url, "_blank", "noopener");
  if (!opened) window.location.assign(url);
}

function Welcome({ onEnter }: { onEnter: (query: string) => void }) {
  const cityId = useApp((s) => s.cityId);
  const setCity = useApp((s) => s.setCity);
  const openGate = useApp((s) => s.openGate);
  const [q, setQ] = useState("");
  const [read, setRead] = useState("");
  const sheet = read === "cities"
    ? { title: "المحافظات", body: CITIES.map((city) => city.name).join(" · ") }
    : read === "trades"
      ? { title: "الحرف", body: TRADES.map((trade) => trade.name).join(" · ") }
      : read === "check"
        ? { title: "تحقق يدوي", body: "فريق حرفة يراجع اسم الكابتن ورقم هاتفه ومهنته ومستمسكاته قبل أن يظهر للزبائن. لا يُعرض كابتن بلا موافقة." }
        : read === "price"
          ? { title: "اتفاق واضح", body: "الزبون يقترح السعر، والكابتن يوافق أو يقترح سعراً آخر. لا تبدأ الخدمة قبل الاتفاق، ولا توجد عمولة خفية على الزبون." }
          : read === "value"
            ? { title: "قيمة واضحة في كل طلب", body: "البحث بالحرفة والمحافظة، والموعد والسعر يظهران قبل أن يصل الحرفي. بعد الاتفاق تفتح المحادثة والاتجاه إلى موقع التنفيذ." }
            : null;
  return (
    <Shell>
      <section className="harfaa-fade-up overflow-hidden rounded-[2rem] bg-white text-[#10233d] shadow-[0_18px_50px_rgba(16,35,61,0.08)] ring-1 ring-[#10233d]/8">
        <div className="group relative overflow-hidden">
          <img src="/trades/electric.jpg?v=6" alt="فني كهرباء معتمد" className="harfaa-img-zoom h-56 w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#10233d] via-[#10233d]/25 to-transparent" />
          <p className="absolute bottom-4 start-4 end-4 text-sm font-medium tracking-wide text-white/90">{arNum(CITIES.length)} محافظة · {arNum(TRADES.length)} حرفة معتمدة</p>
        </div>
        <div className="px-5 py-6">
          <p className="text-[11px] font-bold tracking-[0.22em] text-[#7a5c0a]">حرفة</p>
          <h1 className="mt-2 text-balance text-[1.85rem] font-bold leading-[1.35]">حرفيّك الموثوق يصل إلى باب بيتك بسهولة</h1>
          <p className="mt-3 text-sm leading-7 text-[#4d6074]">أقرب فني معتمد في منطقتك. السعر مبدئي وواضح، والتواصل مباشر، بلا وسطاء.</p>
          <form
            className="mt-6 grid gap-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              onEnter(q.trim());
            }}
          >
            <label className="relative block">
              <Search className="pointer-events-none absolute start-3.5 top-1/2 size-[18px] -translate-y-1/2 text-[#7d91a6]" strokeWidth={1.6} />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="كهرباء، سباكة، تكييف..." className="h-[3.25rem] w-full rounded-2xl bg-[#f7f5f0] ps-11 pe-3 text-base outline-none ring-1 ring-[#10233d]/10" />
            </label>
            <label className="relative block">
              <MapPin className="pointer-events-none absolute start-3.5 top-1/2 size-[18px] -translate-y-1/2 text-[#7d91a6]" strokeWidth={1.6} />
              <select value={cityId} onChange={(e) => setCity(e.target.value)} className="h-[3.25rem] w-full appearance-none rounded-2xl bg-[#f7f5f0] ps-11 pe-3 text-base outline-none ring-1 ring-[#10233d]/10">
                {CITIES.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}
              </select>
            </label>
            <button type="submit" className="harfaa-tap mt-1 h-[3.25rem] rounded-2xl bg-[#146c36] text-base font-bold text-white shadow-[0_8px_20px_rgba(20,108,54,0.22)]">ابحث الآن</button>
          </form>
          <div className="mt-5 grid grid-cols-2 gap-2 text-center text-sm font-bold text-[#10233d]">
            <button type="button" onClick={() => openGate()} className="harfaa-tap rounded-2xl bg-[#146c36] px-2 py-3 text-white">أنا زبون</button>
            <button type="button" onClick={installCaptain} className="harfaa-tap rounded-2xl bg-[#10233d] px-2 py-3 text-white">أنا كابتن</button>
          </div>
          <p className="mt-2 text-center text-[12px] leading-5 text-[#4d6074]">يفتح المتصفح ويثبّت أيقونة «كابتن حرفة» وحدها، بعيداً عن نسخة الزبون.</p>
          <p className="mt-3 text-center text-[13px]">
            <a href="/sub" className="font-bold text-[#4d6074] transition-colors hover:text-[#146c36]">أو اطلب عبر الخريطة</a>
          </p>
        </div>
      </section>
      <section className="mt-4 grid grid-cols-2 gap-2.5 text-[#10233d]">
        <button type="button" onClick={() => setRead("cities")} className="harfaa-card rounded-[1.4rem] bg-white p-3.5 text-start ring-1 ring-[#10233d]/8">
          <MapPin className="size-[18px] text-[#7a5c0a]" strokeWidth={1.6} />
          <h2 className="mt-2 text-base font-bold">{arNum(CITIES.length)} محافظة</h2>
          <p className="mt-1 text-[13px] leading-6 text-[#4d6074]">من بغداد إلى أربيل وكل الأقضية.</p>
        </button>
        <button type="button" onClick={() => setRead("trades")} className="harfaa-card rounded-[1.4rem] bg-white p-3.5 text-start ring-1 ring-[#10233d]/8">
          <Wrench className="size-[18px] text-[#7a5c0a]" strokeWidth={1.6} />
          <h2 className="mt-2 text-base font-bold">{arNum(TRADES.length)} حرفة</h2>
          <p className="mt-1 text-[13px] leading-6 text-[#4d6074]">كهرباء، سباكة، تكييف، وحدادة.</p>
        </button>
        <button type="button" onClick={() => setRead("check")} className="harfaa-card rounded-[1.4rem] bg-white p-3.5 text-start ring-1 ring-[#10233d]/8">
          <ShieldCheck className="size-[18px] text-[#7a5c0a]" strokeWidth={1.6} />
          <h2 className="mt-2 text-base font-bold">تحقق يدوي</h2>
          <p className="mt-1 text-[13px] leading-6 text-[#4d6074]">كل كابتن يُراجع قبل الظهور.</p>
        </button>
        <button type="button" onClick={() => setRead("price")} className="harfaa-card rounded-[1.4rem] bg-white p-3.5 text-start ring-1 ring-[#10233d]/8">
          <BadgeCheck className="size-[18px] text-[#7a5c0a]" strokeWidth={1.6} />
          <h2 className="mt-2 text-base font-bold">اتفاق واضح</h2>
          <p className="mt-1 text-[13px] leading-6 text-[#4d6074]">أجر مبدئي، بلا عمولة خفية.</p>
        </button>
      </section>
      <button type="button" onClick={() => setRead("value")} className="harfaa-card mt-3 flex w-full items-start gap-3 rounded-[1.6rem] bg-white p-4 text-start text-[#10233d] ring-1 ring-[#10233d]/8">
        <Sparkles className="mt-0.5 size-[18px] shrink-0 text-[#7a5c0a]" strokeWidth={1.6} />
        <div>
          <h2 className="text-base font-bold">قيمة واضحة في كل طلب</h2>
          <p className="mt-1 text-[13px] leading-6 text-[#4d6074]">بحث أقصر، موعد أوضح، وسعر تعرفه قبل أن يصل الحرفي.</p>
        </div>
      </button>
      {sheet && (
        <section className="harfaa-fade-up mt-3 rounded-[1.4rem] bg-white p-4 text-[#10233d] ring-1 ring-[#10233d]/8">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-bold">{sheet.title}</h2>
            <button type="button" onClick={() => setRead("")} className="harfaa-tap h-9 rounded-full bg-[#f7f5f0] px-3 text-sm font-bold">إغلاق</button>
          </div>
          <p className="mt-2 max-h-64 overflow-y-auto text-sm leading-7 text-[#4d6074]">{sheet.body}</p>
        </section>
      )}
    </Shell>
  );
}

function Home() {
  const cityId = useApp((s) => s.cityId);
  const registered = useRegistered();
  const openGate = useApp((s) => s.openGate);
  const cityMakers = useMemo(() => inCity(cityId), [cityId]);
  const phone = useApp((s) => s.phone);
  const captainPhone = useApp((s) => s.captain?.phone ?? "");
  const [ready, setReady] = useState(false);
  const [q, setQ] = useState("");
  const query = q.trim();
  const trades = query.length >= 2 ? searchTrades(query) : [];
  const makerHitsAll = query.length >= 2 ? searchMakers(query) : [];
  const makers = makerHitsAll.slice(0, 24);
  const nearby = cityMakers.slice(0, 6);
  const [hidden, setHidden] = useState<string[]>([]);
  const hide = (id: string) => setHidden((ids) => (ids.includes(id) ? ids : [...ids, id]));
  const preferred = useApp((s) => s.preferred) ?? [];
  const setPreferred = useApp((s) => s.setPreferred);
  const openRequests = useApp((s) => s.requests).filter((req) => req.status !== "done" && req.status !== "cancelled" && req.status !== "declined");
  const [tradesOn, setTradesOn] = useState(true);
  useEffect(() => {
    if (useApp.persist.hasHydrated()) setReady(true);
    return useApp.persist.onFinishHydration(() => setReady(true));
  }, []);
  const [pulse, setPulse] = useState<Record<string, { n: number; ready: number }>>({});
  const [cityPulse, setCityPulse] = useState<Record<string, { n: number; ready: number }>>({});
  useEffect(() => {
    let stop = false;
    const load = () => {
      void rosterPulse()
        .then((row) => {
          if (stop) return;
          const next: Record<string, { n: number; ready: number }> = {};
          for (const trade of row.trades) {
            const known = tradeById(trade.id) ?? TRADES.find((item) => item.name === trade.id);
            const id = known?.id ?? trade.id;
            const prev = next[id] ?? { n: 0, ready: 0 };
            next[id] = { n: prev.n + trade.n, ready: prev.ready + trade.ready };
          }
          const cities: Record<string, { n: number; ready: number }> = {};
          for (const city of row.cities ?? []) cities[city.id] = { n: city.n, ready: city.ready };
          setPulse(next);
          setCityPulse(cities);
          publishPulse(next);
        })
        .catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, 30000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, []);
  const cleanPhone = phone.replace(/\s/g, "");
  const captainLocked = rememberedCaptainPhone();
  const known = isIraqiPhone(cleanPhone) && cleanPhone !== captainPhone.replace(/\s/g, "") && cleanPhone !== captainLocked;
  if (!ready) return <Shell>{null}</Shell>;
  if (!known) {
    return <Welcome onEnter={(query) => { setQ(query); openGate(); }} />;
  }
  const hunt = openRequests.find((req) => (!req.status || req.status === "sent") && !searchStale(req.status, req.createdAt));
  const picks = preferred.filter((item) => tradeById(item)).slice(0, 5);
  function starTrade(id: string) {
    const current = preferred.filter((item) => tradeById(item)).slice(0, 5);
    if (current.includes(id)) {
      setPreferred(current.filter((item) => item !== id));
      return;
    }
    if (current.length >= 5) return;
    setPreferred([...current, id]);
    window.setTimeout(() => document.getElementById("home-favs")?.scrollIntoView({ behavior: "smooth", block: "start" }), 40);
  }

  return (
    <Shell>
      <DayNote role="customer" />
      <section className="harfaa-fade-up overflow-hidden rounded-[1.75rem] bg-[#10233d] ring-1 ring-white/10">
        <div className="px-4 pt-4">
          <p className="text-[11px] font-bold tracking-[0.14em] text-[#f0c014]">حرفة</p>
          <h1 className="text-2xl font-bold leading-tight text-white">ابحث عن حرفي</h1>
          {openRequests.length === 0 && <p className="mt-1 text-sm font-bold text-white/80">{orderStatusLabel()}</p>}
        </div>
        <div className="relative mx-3 mt-3 mb-4 h-12 overflow-hidden">
          <Search className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-[#5d738c]" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="حدادة، سباكة، كهرباء…"
            className="h-12 w-full rounded-2xl bg-white ps-12 pe-10 text-base text-[#10233d] outline-none"
          />
          {q && (
            <button
              type="button"
              aria-label="مسح البحث"
              onClick={() => setQ("")}
              className="harfaa-tap absolute end-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-lg leading-none text-[#5d738c]"
            >
              ×
            </button>
          )}
        </div>
      </section>

      <Link to="/sub" className="harfaa-tap mt-3 flex h-11 items-center justify-center rounded-2xl bg-white/10 text-sm font-bold text-white ring-1 ring-white/20">
        الطلب لموقع آخر على الخريطة
      </Link>

      <section id="home-favs" className="mt-3">
        {picks.some((id) => tradeById(id)) ? (
          <div className="grid grid-cols-5 gap-1 max-[359px]:gap-0.5">
            {picks.map((id) => {
              const trade = tradeById(id);
              if (!trade) return null;
              return (
                <div key={trade.id} className="relative h-[6.25rem] min-[380px]:h-[7.5rem]">
                  <Star className="absolute end-1 top-1 z-10 size-3.5 fill-[#f0c014] text-[#f0c014]" />
                  <TradeLink trade={trade} equal className="h-full overflow-hidden rounded-2xl bg-paper px-1 py-1 ring-1 ring-line" />
                </div>
              );
            })}
          </div>
        ) : (
          <p className="px-1 py-2 text-sm text-[#d5e4f2]">لم تختر حرفة مفضلة بعد. النجمة تحفظها هنا.</p>
        )}
      </section>

      {hunt && (
        <HuntBar orderId={hunt.id} status={hunt.status} createdAt={hunt.createdAt} tradeId={hunt.tradeId} pulse={pulse[hunt.tradeId]} />
      )}

      {query.length < 2 && !registered && !hidden.includes("lock") && (
        <div className="mt-4 flex w-full items-start justify-between gap-3 rounded-2xl bg-paper px-4 py-3 text-start ring-1 ring-line">
          <button type="button" onClick={() => openGate()} className="min-w-0 text-start">
            <span className="block font-bold">الأيقونات مقفلة</span>
            <span className="mt-1 block text-sm text-stone">سجّل رقم هاتفك حتى يصل إليك الحرفيون وتُفتح المهن.</span>
          </button>
          <ExitMark label="إخفاء التنبيه" onClick={() => hide("lock")} />
        </div>
      )}

      {query.length >= 2 ? (
        <SearchResults trades={trades} makers={makers} totalMakers={makerHitsAll.length} />
      ) : (
        <>
          {tradesOn && !hidden.includes("trades") && (
          <section id="trades" className="mt-4">
            <TradeDesk hidden={hidden} starred={picks} onStar={starTrade} />
          </section>
          )}

          {!hidden.includes("nearby") && (
          <details className="mt-4 rounded-2xl bg-paper ring-1 ring-line">
            <summary className="cursor-pointer list-none px-4 py-3 text-lg font-bold [&::-webkit-details-marker]:hidden">كباتن قريبون</summary>
            <div className="border-t border-line px-4 py-3">
            <CaptainOffer cityId={cityId} />
            <p className="text-sm text-stone">
              {(cityPulse[cityId]?.n ?? 0) > 0
                ? `${captainsLabel(cityPulse[cityId]?.n ?? 0)} مسجّلون في محافظتك بعد موافقة فريق حرفة.`
                : nearby.length > 0
                ? `${captainsLabel(cityMakers.length)} في محافظتك. غيّر المحافظة من الأعلى.`
                : "لا أسماء وهمية. يظهر الحرفي هنا فقط بعد تسجيله وموافقة فريق حرفة على استمارته."}
            </p>
            <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {nearby.map((maker) => (
                <MakerCard key={maker.id} maker={maker} />
              ))}
            </div>
            </div>
          </details>
          )}
        </>
      )}
    </Shell>
  );
}

function CaptainOffer({ cityId }: { cityId: string }) {
  const captain = useApp((s) => s.captain);
  const offer = captain?.offer ?? 0;
  if (!captain || !captain.available || offer < 1 || captain.cityId !== cityId) return null;
  const trade = tradeById(captain.tradeId);
  const price = Math.round((captain.price * (100 - offer)) / 100);
  return (
    <div className="mb-4 flex items-center gap-3 rounded-3xl bg-[#f0c014] p-4 text-[#1c1712]">
      <AppMark captain className="size-14 shrink-0 rounded-2xl object-cover ring-2 ring-[#1c1712]" />
      <div>
        <p className="text-sm font-bold">الكابتن الذهبي · خصم {offer}٪</p>
        <p className="mt-1 font-bold">
          {captain.name}
          {trade ? ` · ${trade.name}` : ""}
        </p>
        <p className="mt-1 text-sm">
          <span className="line-through opacity-60">{iqd(captain.price)}</span> <span className="font-bold">{iqd(price)}</span>
          <span> · {captain.area}</span>
        </p>
      </div>
    </div>
  );
}

function TradeDesk({ hidden, starred, onStar }: { hidden: string[]; starred: string[]; onStar: (id: string) => void }) {
  const [openAll, setOpenAll] = useState(true);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpenAll((value) => !value)}
        className="mb-4 flex w-full items-center gap-3 rounded-2xl bg-[#146c36] px-4 py-3 text-start text-white"
      >
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white text-xl font-black text-[#146c36]">ح</span>
        <span className="min-w-0 flex-1">
          <span className="block text-lg font-bold">كل الحِرف</span>
          <span className="block text-xs text-white/80">{openAll ? "اضغط ثانية على الحرفة. النجمة تنقلها للخمسة في الرئيسية" : "اضغط لتفتح الشبكة، ثم اضغط باستمرار"}</span>
        </span>
        <span className="text-xs font-bold text-white/80">{captainsLabel(countAll())}</span>
      </button>
      {openAll && (
      <div className="grid gap-5">
        {tradeGroups().map((group) =>
          hidden.includes(group.name) ? null : (
            <div key={group.name} id={`group-${group.name}`}>
              <h3 className="mb-2 text-sm font-bold">{group.name}</h3>
              <div className="fluid-grid">
                {group.trades.map((trade) => (
                  <TradeTile key={trade.id} trade={trade} starred={starred.includes(trade.id)} onStar={() => onStar(trade.id)} />
                ))}
              </div>
            </div>
          ),
        )}
      </div>
      )}
    </>
  );
}

function countAll() {
  const live = Object.values(livePulse).reduce((sum, row) => sum + row.n, 0);
  const local = TRADES.reduce((sum, trade) => sum + makerCount(trade.id), 0);
  return Math.max(live, local);
}

function TradeTile({ trade, starred = false, onStar }: { trade: Trade; starred?: boolean; onStar?: () => void }) {
  const live = useLivePulse(trade.id);
  const shown = Math.max(makerCount(trade.id), live?.n ?? 0);
  const timer = useRef<number | null>(null);
  const origin = useRef({ x: 0, y: 0 });
  const skip = useRef(false);
  function clear() {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
  }
  function down(event: ReactPointerEvent) {
    origin.current = { x: event.clientX, y: event.clientY };
    clear();
    timer.current = window.setTimeout(() => {
      skip.current = true;
      onStar?.();
    }, 1000);
  }
  function move(event: ReactPointerEvent) {
    const dx = event.clientX - origin.current.x;
    const dy = event.clientY - origin.current.y;
    if (dx * dx + dy * dy > 400) clear();
  }
  return (
    <div
      id={`trade-${trade.id}`}
      className="relative select-none [-webkit-touch-callout:none] [-webkit-user-select:none]"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={clear}
      onPointerCancel={clear}
      onContextMenu={(event) => event.preventDefault()}
      onClickCapture={(event) => {
        if (!skip.current) return;
        skip.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {starred && <Star className="harfaa-star-pop absolute end-1 top-1 z-10 size-4 fill-[#f0c014] text-[#f0c014]" />}
      <TradeLink
        trade={trade}
        className="harfaa-card h-full rounded-2xl bg-paper px-2 py-3 ring-1 ring-line transition-colors hover:ring-ink/25"
        caption={captainsLabel(shown)}
        count={shown}
      />
    </div>
  );
}

function TradeLink({
  trade,
  label,
  caption,
  count,
  large,
  equal,
  className,
}: {
  trade: Trade;
  label?: string;
  caption?: string;
  count?: number;
  large?: boolean;
  equal?: boolean;
  className?: string;
}) {
  const registered = useRegistered();
  const openGate = useApp((s) => s.openGate);
  const live = useLivePulse(trade.id);
  const classNames = cn(
    "group flex select-none flex-col items-center gap-2 text-center [-webkit-touch-callout:none] [-webkit-user-select:none]",
    className,
  );
  const body = (
    <>
      <span className="relative w-full overflow-hidden rounded-2xl">
        <TradePicture id={trade.id} className={cn("harfaa-img-zoom", equal ? "h-16" : large ? "h-24" : "h-20")} />
        {count != null && count > 0 && (
          <span className={cn("absolute top-1 start-1 z-10 flex min-w-9 items-center justify-center rounded-full px-1.5 py-0.5 text-xl font-black leading-none ring-2 ring-white", live && live.n > 0 ? "bg-[#146c36] text-white" : "bg-[#f0c014] text-[#1c1712]")}>
            {arNum(live && live.n > 0 ? live.n : count)}
          </span>
        )}
        {isBookingTrade(trade.id) && (
          <span className="absolute bottom-1 end-1 rounded-full bg-[#123a66] px-2 py-0.5 text-[11px] font-bold text-white ring-2 ring-white">حجز</span>
        )}
        {isTimedTrade(trade.id) && (
          <span className="absolute bottom-1 start-1 rounded-full bg-[#123a66] px-2 py-0.5 text-[10px] font-bold text-white ring-2 ring-white" title="الحرفة تعمل بالوقت ضمن نظام الحِرف الوقتية في العراق">وقتية</span>
        )}
      </span>
      <span className={cn("w-full font-semibold text-ink", equal ? "line-clamp-2 h-8 text-[11px] leading-4" : large ? "text-xs font-bold leading-4" : "line-clamp-2 text-sm")}>
        {label ?? trade.name}
      </span>
      {caption && <span className="text-sm font-bold text-[#123a66]">{caption}</span>}
    </>
  );
  if (!registered) {
    return (
      <button type="button" draggable={false} onContextMenu={(event) => event.preventDefault()} onClick={() => openGate(trade.id)} className={classNames}>
        {body}
      </button>
    );
  }
  return (
    <Link to="/c/$id" params={{ id: trade.id }} draggable={false} onContextMenu={(event) => event.preventDefault()} className={classNames}>
      {body}
    </Link>
  );
}

function SearchResults({
  trades,
  makers,
  totalMakers,
}: {
  trades: Trade[];
  makers: ReturnType<typeof searchMakers>;
  totalMakers: number;
}) {
  const [hidden, setHidden] = useState<string[]>([]);
  if (trades.length === 0 && makers.length === 0) {
    return <p className="mt-8 text-center text-stone">لم نجد هذه المهنة. جرّب «حدادة» أو «مولد» أو اسم محافظة.</p>;
  }
  return (
    <div className="mt-6 grid gap-8">
      {trades.length > 0 && !hidden.includes("trades") && (
        <section>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold">حِرف</h2>
            <ExitMark label="إغلاق الحِرف" onClick={() => setHidden((ids) => [...ids, "trades"])} />
          </div>
          <div className="fluid-grid">
            {trades.map((trade) => (
              <TradeTile key={trade.id} trade={trade} />
            ))}
          </div>
        </section>
      )}
      {makers.length > 0 && !hidden.includes("makers") && (
        <section>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold">كباتن</h2>
            <ExitMark label="إغلاق الكباتن" onClick={() => setHidden((ids) => [...ids, "makers"])} />
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {makers.map((maker) => (
              <MakerCard key={maker.id} maker={maker} />
            ))}
          </div>
          {totalMakers > makers.length && (
            <p className="mt-3 text-sm text-stone">عرض {makers.length} من {totalMakers}. ضيّق الكلمة.</p>
          )}
        </section>
      )}
    </div>
  );
}
