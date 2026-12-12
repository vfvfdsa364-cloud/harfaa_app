import { Link } from "@tanstack/react-router";
import { Navigation } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CaptainJobCard } from "@/captain/job-card";
import { CaptainJumpCard } from "@/components/captain-jump-card";
import { CaptainMatch, CaptainReadiness } from "@/components/match-desk";
import { CaptainRegister } from "@/captain/register";
import { CardShop } from "@/captain/credit";
import { AppMark } from "@/lib/brand";
import { DayNote } from "@/components/day-note";
import { FormAlert } from "@/components/form-alert";
import { Shell } from "@/components/shell";
import { cityPoint, sameTrade, tradeById } from "@/data/catalog";
import { cn } from "@/lib/cn";
import { arNum, iqd, yearsLabel } from "@/lib/format";
import { droppedName, useApp, type CaptainProfile } from "@/lib/store";
import { shopVisit } from "@/lib/visit";
import { enableCaptainPush } from "@/lib/wake-push";
import { useBoardCopy } from "@/lib/board-copy";
import { wazeNav } from "@/lib/geo";
import { captainFormWarn } from "@/lib/form-warn";
import { OfficialIdWarningBanner, useOfficialIdStatus } from "@/components/official-id-notice";
import { captainDeviceKey, deviceKey } from "@/lib/device-key";
import { readMyHarfaaCode } from "@/lib/harfaa-code";

export function CaptainHome() {
  const captain = useApp((s) => s.captain);
  if (!captain) {
    return (
      <Shell>
        <AppMark captain className="!h-20 !w-20 max-w-20 rounded-[1.25rem] object-cover ring-2 ring-copper" />
        <h1 className="mt-4 text-2xl font-bold">تسجيل الكابتن</h1>
        <p className="mt-2 max-w-md text-sm text-stone">رقم الهاتف، والمهنة، وسنوات الخبرة، والعنوان. بعدها تُفتح لوحة الحرفي كاملة.</p>
        <CaptainInstall />
        <CaptainRegister />
      </Shell>
    );
  }
  return <Board captain={captain} />;
}

function openCaptainBrowser(url: string) {
  const android = /Android/i.test(navigator.userAgent);
  if (android) {
    const bare = url.replace(/^https?:\/\//, "");
    window.location.href = `intent://${bare}#Intent;scheme=https;action=android.intent.action.VIEW;end`;
    return;
  }
  window.open(url, "_blank", "noopener");
}

function CaptainInstall() {
  const link = "https://harfaa.com/captain?edition=captain";
  const [hint, setHint] = useState("");
  const prompt = useRef<InstallPrompt | null>(null);

  useEffect(() => {
    const keep = (event: Event) => {
      event.preventDefault();
      const next = event as InstallPrompt;
      prompt.current = next;
      (window as Window & { __harfaInstall?: InstallPrompt }).__harfaInstall = next;
    };
    const saved = (window as Window & { __harfaInstall?: InstallPrompt }).__harfaInstall;
    if (saved) prompt.current = saved;
    window.addEventListener("beforeinstallprompt", keep);
    return () => window.removeEventListener("beforeinstallprompt", keep);
  }, []);

  async function install() {
    const event = prompt.current ?? (window as Window & { __harfaInstall?: InstallPrompt }).__harfaInstall ?? null;
    if (event) {
      prompt.current = null;
      await event.prompt();
      const choice = await event.userChoice;
      if (choice.outcome === "accepted") {
        setHint("بدأ تثبيت كابتن حرفة.");
        return;
      }
    }
    openCaptainBrowser(link);
    setHint("فُتح الرابط في المتصفح. من هناك اضغط تثبيت التطبيق.");
  }

  return (
    <section className="mt-3 rounded-[1.4rem] bg-white p-4 text-[#10233d] ring-1 ring-[#10233d]/10">
      <h2 className="text-base font-bold">تثبيت نسخة الكابتن</h2>
      <p className="mt-1 text-sm leading-6 text-[#4d6074]">الزر يثبت التطبيق إن ظهرت نافذة التثبيت. الرابط يفتح المتصفح ليكمل التنزيل هناك.</p>
      <a
        href={link}
        rel="nofollow"
        className="mt-3 block truncate text-sm font-bold text-[#123a66]"
        dir="ltr"
        onClick={(event) => {
          event.preventDefault();
          openCaptainBrowser(link);
          setHint("فُتح الرابط في المتصفح لإكمال التنزيل.");
        }}
      >
        {link}
      </a>
      <button type="button" onClick={() => void install()} className="mt-3 h-11 w-full rounded-2xl bg-[#123a66] text-sm font-bold text-white">
        تثبيت الكابتن
      </button>
      {hint && <p className="mt-2 text-sm leading-6">{hint}</p>}
    </section>
  );
}

type InstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function WakeSwitch({ captain }: { captain: CaptainProfile }) {
  const smartNotify = useApp((s) => s.smartNotify);
  const [wake, setWake] = useState("");
  const [waking, setWaking] = useState(false);
  const armed = wake === "on" || (smartNotify && typeof Notification !== "undefined" && Notification.permission === "granted");
  const copy = useBoardCopy();

  useEffect(() => {
    if (!armed) return;
    void enableCaptainPush(captain, true).then((result) => {
      if (result === "on") setWake("on");
    });
  }, [armed, captain]);

  return (
    <div>
      <button
        type="button"
        disabled={waking || armed}
        onClick={() => {
          setWaking(true);
          void enableCaptainPush(captain).then((result) => {
            setWake(result);
            setWaking(false);
          });
        }}
        className={cn(
          "flex h-8 w-full items-center justify-between rounded-xl px-2.5 text-xs font-semibold text-white transition-colors",
          armed ? "bg-[#146c36]/90" : "bg-white/10 hover:bg-white/15"
        )}
      >
        <span className="flex items-center gap-1.5 truncate">
          <span className={cn("size-2 rounded-full shrink-0", armed ? "bg-white" : "bg-white/40")} />
          <span className="truncate">{waking ? copy.waking : armed ? copy.wakeOn : copy.wakeOff}</span>
        </span>
        <span className="shrink-0 text-[11px] text-white/70">{armed ? "شغال" : "تفعيل"}</span>
      </button>
      {wake && wake !== "on" && <p className="mt-1 text-xs font-semibold text-[#9f1d1d]">{wake}</p>}
    </div>
  );
}

function Board({ captain }: { captain: CaptainProfile }) {
  const jobs = useApp((s) => s.captainJobs).filter((job) => job.status !== "new" && sameTrade(job.tradeId, captain.tradeId));
  const hidden = useApp((s) => s.hidden);
  const setAvailable = useApp((s) => s.setAvailable);
  const { status: officialIdStatus } = useOfficialIdStatus(captain.phone, "captain");
  const [harfaaCode, setHarfaaCode] = useState("");
  useEffect(() => {
    let stop = false;
    void captainDeviceKey(captain.phone)
      .catch(() => deviceKey("captain"))
      .then((key) =>
        readMyHarfaaCode({ data: { phone: captain.phone, role: "captain", deviceKey: key } }),
      )
      .then((res) => {
        if (!stop && res.code) setHarfaaCode(res.code);
      })
      .catch(() => undefined);
    return () => {
      stop = true;
    };
  }, [captain.phone]);
  const trade = tradeById(captain.tradeId);
  const copy = useBoardCopy();
  const visible = jobs.filter((job) => job.status !== "done" && !hidden.includes(job.id) && !droppedName(job.customerName));
  const accepted = visible.filter((job) => job.status === "accepted");
  const trip = accepted.find((job) => (job.stage ?? "confirm") === "go");
  const tripShop = trip ? shopVisit(trip.tradeId, trip.meet) : false;
  const tripPlace = trip ? (trip.lat != null && trip.lng != null ? { lat: trip.lat, lng: trip.lng } : cityPoint(trip.cityId)) : null;

  return (
    <Shell>
      <DayNote role="captain" />
      <FormAlert text={captainFormWarn(captain)} />
      {officialIdStatus?.showWarning && (
        <div className="mb-3">
          <OfficialIdWarningBanner status={officialIdStatus} compact />
        </div>
      )}
      <CaptainReadiness />
      <section className="overflow-hidden rounded-2xl bg-[#1c1712] text-[#fff8f4] shadow-sm">
        <div className="flex items-center justify-between gap-3 p-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {captain.photo?.startsWith("data:image/") ? (
              <img src={captain.photo} alt="" className="size-11 shrink-0 rounded-xl object-cover" />
            ) : (
              <AppMark captain className="size-11 shrink-0 rounded-xl object-cover" />
            )}
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold leading-tight">{captain.name}</h1>
              <p className="truncate text-xs text-white/70">
                {trade?.name ?? copy.trade}
                {harfaaCode ? (
                  <span dir="ltr" className="ms-1.5 font-mono font-bold text-[#f0c014]">
                    · {harfaaCode}
                  </span>
                ) : null}
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={captain.available}
            onClick={() => setAvailable(!captain.available)}
            className={cn(
              "flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-colors",
              captain.available ? "bg-[#146c36] text-white" : "bg-white/10 text-white/60"
            )}
          >
            <span className={cn("size-2 rounded-full", captain.available ? "bg-white animate-pulse" : "bg-white/40")} />
            <span>{captain.available ? copy.visible : copy.stopped}</span>
          </button>
        </div>
        <div className="border-t border-white/10 bg-black/25 px-3 py-1.5">
          <WakeSwitch captain={captain} />
        </div>
      </section>
      <CaptainJumpCard captain={captain} />
      <CaptainMatch />
      {accepted.map((job) => (
        <div key={job.id} className="mt-3">
          <CaptainJobCard job={job} />
        </div>
      ))}
      <WalletClosedNote />
      {trip && tripPlace && !tripShop && (
        <a href={wazeNav(tripPlace)} target="_blank" rel="noreferrer" className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-[#146c36] px-4 py-3 text-white">
          <span>
            <span className="block text-sm font-bold">{copy.agreed}</span>
            <span className="block text-xs text-white/80">{copy.waze}</span>
          </span>
          <Navigation className="size-5 shrink-0" />
        </a>
      )}
      {trip && tripShop && <p className="mt-3 rounded-2xl bg-[#146c36] px-4 py-3 text-sm font-bold text-white">{copy.shop}</p>}
    </Shell>
  );
}

export function CaptainDesk() {
  const captain = useApp((s) => s.captain);
  const hidden = useApp((s) => s.hidden);
  const setOffer = useApp((s) => s.setOffer);
  const jobRows = useApp((s) => s.captainJobs);
  const [offerOpen, setOfferOpen] = useState(false);
  const [harfaaCode, setHarfaaCode] = useState("");
  const [maskedNid, setMaskedNid] = useState("");
  useEffect(() => {
    if (!captain?.phone) return;
    let stop = false;
    void captainDeviceKey(captain.phone)
      .catch(() => deviceKey("captain"))
      .then((key) =>
        readMyHarfaaCode({ data: { phone: captain.phone, role: "captain", deviceKey: key } }),
      )
      .then((res) => {
        if (stop) return;
        if (res.code) setHarfaaCode(res.code);
        if (res.maskedNationalId) setMaskedNid(res.maskedNationalId);
      })
      .catch(() => undefined);
    return () => {
      stop = true;
    };
  }, [captain?.phone]);
  if (!captain) return null;
  const jobs = jobRows.filter((job) => job.status !== "new" && sameTrade(job.tradeId, captain.tradeId));
  const visible = jobs.filter((job) => job.status !== "done" && !hidden.includes(job.id) && !droppedName(job.customerName));
  const fresh = visible.filter((job) => job.status === "new");
  const accepted = visible.filter((job) => job.status === "accepted");
  const earned = jobs.filter((job) => job.status === "done" && !hidden.includes(job.id)).length * captain.price;
  const rank = { new: 0, accepted: 1, done: 2, declined: 3, cancelled: 4 } as const;
  const ordered = [...visible].sort((a, b) => rank[a.status] - rank[b.status] || b.createdAt - a.createdAt).slice(0, 6);
  const offer = captain.offer ?? 0;
  const offered = Math.round((captain.price * (100 - offer)) / 100);
  return (
    <div className="grid gap-3">
      <details className="rounded-2xl bg-[#1c1712] text-[#fff8f4]">
        <summary className="cursor-pointer list-none px-4 py-3 text-sm font-bold [&::-webkit-details-marker]:hidden">بياناتي</summary>
        <div className="border-t border-white/10 px-4 py-3 text-sm">
          <p className="text-white/70">{yearsLabel(captain.years)} · من {iqd(captain.price)} · مستوى {arNum(captain.level ?? 1)}</p>
          {(harfaaCode || maskedNid) && (
            <div className="mt-2 flex flex-wrap gap-2 text-xs">
              {harfaaCode && (
                <span className="rounded-lg bg-white/10 px-2 py-1 font-bold text-[#f0c014]">
                  رمز التعريف: <span dir="ltr" className="font-mono">{harfaaCode}</span>
                </span>
              )}
              {maskedNid && (
                <span className="rounded-lg bg-white/10 px-2 py-1 text-white/85">
                  الرقم الوطني: <span dir="ltr" className="font-mono">{maskedNid}</span>
                </span>
              )}
            </div>
          )}
          <p className="mt-1 text-xs text-white/60">رقمك مخفي بعد التسجيل. الاتصال من داخل الطلب فقط.</p>
          <div className="mt-3 grid grid-cols-3 border-t border-white/10">
            <HeroStat label="جديدة" value={String(fresh.length)} />
            <HeroStat label="مقبولة" value={String(accepted.length)} />
            <HeroStat label="مكتملة" value={iqd(earned)} />
          </div>
        </div>
      </details>
      <CardShop phone={captain.phone} />
      <FursaCards />
      {offerOpen ? (
        <section className="rounded-2xl bg-paper px-4 py-3 ring-1 ring-line">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-bold">خصم للزبون</p>
            <button type="button" onClick={() => setOfferOpen(false)} className="text-xs font-bold text-stone">إخفاء</button>
          </div>
          <input type="range" min={0} max={50} value={offer} onChange={(e) => setOffer(Number(e.target.value))} className="mt-2 w-full accent-[#146c36]" aria-label="نسبة الخصم" />
          <p className="mt-2 text-sm font-bold">{offer > 0 ? iqd(offered) : iqd(captain.price)} · {offer}٪</p>
        </section>
      ) : (
        <button type="button" onClick={() => setOfferOpen(true)} className="flex w-full items-center justify-between rounded-2xl bg-paper px-4 py-3 text-sm font-bold ring-1 ring-line">
          <span>خصم للزبون</span>
          <span className="text-[#146c36]">{offer}٪</span>
        </button>
      )}
      <details className="rounded-2xl bg-paper ring-1 ring-line">
        <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 [&::-webkit-details-marker]:hidden">
          <span className="text-sm font-bold">الطلبات</span>
          <Link to="/captain/jobs" className="text-sm font-semibold text-copper" onClick={(event) => event.stopPropagation()}>الكل</Link>
        </summary>
        <div className="grid gap-3 border-t border-line px-3 py-3">
          {ordered.map((job) => (
            <CaptainJobCard key={job.id} job={job} />
          ))}
          {ordered.length === 0 && <p className="text-sm text-stone">لا طلبات ظاهرة الآن.</p>}
        </div>
      </details>
    </div>
  );
}

function WalletClosedNote() {
  const trialOpen = useApp((s) => s.trialOpen);
  const wallet = useApp((s) => s.captain?.wallet ?? 0);
  const closed = trialOpen === false && wallet <= 0;
  const [toast, setToast] = useState(closed);
  useEffect(() => {
    if (!closed) {
      setToast(false);
      return;
    }
    setToast(true);
    const timer = window.setTimeout(() => setToast(false), 3000);
    return () => window.clearTimeout(timer);
  }, [closed]);
  if (!closed) return null;
  return (
    <>
      {toast && (
        <div role="status" className="mt-3 rounded-2xl bg-[#9f1d1d] px-4 py-3 text-white">
          <p className="text-[11px] text-white/75">رسائل الإدارة</p>
          <p className="mt-0.5 font-bold">الحساب مقفل</p>
          <p className="mt-1 text-sm leading-6">رصيدك صفر. الحساب مقفل حتى تشحن الرصيد.</p>
        </div>
      )}
    </>
  );
}

function HeroStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="px-2 py-3 text-center">
      <p className="text-[11px] text-white/55">{label}</p>
      <p className="mt-0.5 text-sm font-bold">{value}</p>
    </div>
  );
}

const CARDS = [
  { name: "بداية", amount: 10000 },
  { name: "فضة", amount: 20000 },
  { name: "ذهب", amount: 35000 },
  { name: "ماسة", amount: 50000 },
];
const LEVEL_NAME = ["", "مبتدئ", "نحاسي", "فضي", "ذهبي", "ماسي"];
const LEVEL_COST = [10000, 20000, 35000, 50000];

function FursaCards() {
  const captain = useApp((s) => s.captain);
  const buyCard = useApp((s) => s.buyCard);
  const chargeLevel = useApp((s) => s.chargeLevel);
  const [note, setNote] = useState("");
  if (!captain) return null;
  const level = captain.level ?? 1;
  const wallet = captain.wallet ?? 0;
  const cost = LEVEL_COST[level - 1];
  const short = Boolean(cost) && wallet < (cost ?? 0);
  return (
    <details className="mt-3 rounded-2xl bg-paper ring-1 ring-line">
      <summary className="cursor-pointer list-none px-4 py-4 [&::-webkit-details-marker]:hidden">
        <span className="block text-sm font-bold">رصيد المستوى</span>
        <span className="mt-1 block text-xs font-normal leading-5 text-stone">نقاط داخل التطبيق لرفع ترتيبك. ليست مالاً في البنك.</span>
      </summary>
      <div className="border-t border-line px-4 py-4">
        <p className="text-base font-bold">
          المستوى {arNum(level)} · {LEVEL_NAME[level]}
        </p>
        <p className="mt-1 text-sm leading-6 text-stone">
          رصيدك الآن {iqd(wallet)}.
          {cost ? ` رفع المستوى يحتاج ${iqd(cost)}.` : " أنت في أعلى مستوى، وطلباتك تتقدّم على غيرك."}
          {(captain.ratingCount ?? 0) >= 3 && (captain.rating ?? 0) >= 4.5 ? " مكافأة الممتاز: ١٠٬٠٠٠ نقطة." : ""}
        </p>
        <p className="mt-2 text-xs leading-5 text-stone">هذه بطاقات مستوى فقط. رصيد الدينار يزيد بعد تأكيد زين كاش.</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {CARDS.map((card) => (
            <button
              key={card.amount}
              type="button"
              onClick={() => {
                setNote("الرصيد لا يزيد من هنا. الشحن من صفحة الأجور عبر زين كاش.");
              }}
              className="rounded-2xl bg-[#123a66] px-3 py-4 text-center text-white"
            >
              <span className="block text-sm font-bold">بطاقة {card.name}</span>
              <span className="mt-1 block text-xs text-white/80">{iqd(card.amount)}</span>
            </button>
          ))}
        </div>
        {cost ? (
          <button
            type="button"
            disabled={short}
            onClick={() => {
              const result = chargeLevel();
              setNote(result === "ok" ? "ارتفع مستواك." : result === "max" ? "وصلت أعلى مستوى." : `رصيدك لا يكفي. المطلوب ${iqd(cost)}.`);
            }}
            className="mt-3 h-12 w-full rounded-2xl bg-[#f0c014] text-sm font-bold text-[#1c1712] disabled:opacity-45"
          >
            {short ? `ينقصك ${iqd(cost - wallet)}` : `ارفع المستوى · ${iqd(cost)}`}
          </button>
        ) : null}
        {note && <p className="mt-2 text-sm font-bold text-ink">{note}</p>}
      </div>
    </details>
  );
}
