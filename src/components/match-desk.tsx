import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { JobRadar } from "@/captain/radar";
import { captainWatch, customerRespond, customerWatch, engageOpenOrder, heartbeat, holdSearch, releaseSearch, respondOffer, searchRunning, setRadar, settlePrice, startSearch } from "@/lib/match-api";
import type { CaptainMatchView, CustomerMatchView } from "@/lib/match-types";
import { captainDeviceKey, deviceKey } from "@/lib/device-key";
import { deviceLinkStatus } from "@/lib/device-bind";
import { distanceLabel } from "@/lib/geo";
import { playMatchSound } from "@/lib/match-sound";
import { watchMatch } from "@/lib/match-live";
import { saveOrderNotice } from "@/lib/notices";
import { reportFault } from "@/lib/faults";
import { formWarn } from "@/lib/form-warn";
import { useBoardCopy } from "@/lib/board-copy";
import { requestsClosed } from "@/lib/credit";
import { duePull } from "@/lib/delivery-rules";
import { RADAR_KM, searchStale } from "@/lib/match";
import { orderStatusLabel } from "@/lib/order-status";
import { pullLiveJobs } from "@/lib/live-jobs";
import { replayCustomerRequest, useApp, type CaptainJob } from "@/lib/store";
import { iqd, yearsLabel } from "@/lib/format";
import { showJobNotice } from "@/lib/wake-push";
import { cn } from "@/lib/cn";
import { TimedTradeBadge } from "@/lib/timed-trade";
import type { MatchOfferCard } from "@/lib/match-types";
import { parseOrderDetails } from "@/lib/service-pricing";

async function syncCaptainJobsNow(key: string) {
  const cap = useApp.getState().captain;
  if (!cap) return;
  const rows = await pullLiveJobs({
    data: { tradeId: cap.tradeId, cityId: cap.cityId, wide: true, captainPhone: cap.phone, since: 0, deviceKey: key },
  }).catch(() => []);
  if (rows.length) useApp.getState().ingestLive(rows);
}

function left(expiresAt: number, now: number) {
  return Math.max(0, Math.ceil((expiresAt - now) / 1000));
}

function leftLabel(expiresAt: number, now: number) {
  const seconds = left(expiresAt, now);
  if (seconds >= 60) return `${Math.ceil(seconds / 60)} د`;
  return `${seconds} ث`;
}

function useMatchPulse(pull: () => void, orderId?: string) {
  const pullRef = useRef(pull);
  pullRef.current = pull;
  useEffect(() => {
    let last = 0;
    let timer = 0;
    let stopped = false;
    const run = () => {
      const now = Date.now();
      if (!duePull(now, last, 800)) return;
      last = now;
      pullRef.current();
    };
    const schedule = () => {
      if (stopped) return;
      window.clearTimeout(timer);
      const wait = document.visibilityState === "hidden" ? 12_000 : 2000;
      timer = window.setTimeout(() => {
        run();
        schedule();
      }, wait);
    };
    const stop = watchMatch({
      orderId,
      onPing: run,
      onOpen: () => undefined,
      onDown: () => undefined,
    });
    const wake = () => {
      if (document.visibilityState === "hidden") {
        schedule();
        return;
      }
      run();
      schedule();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    const onPush = (event: MessageEvent) => {
      const kind = event.data?.type;
      if (kind === "harfaa-pull" || kind === "harfaa-open") run();
    };
    navigator.serviceWorker?.addEventListener("message", onPush);
    run();
    schedule();
    return () => {
      stopped = true;
      stop();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      navigator.serviceWorker?.removeEventListener("message", onPush);
    };
  }, [orderId]);
}

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

function customerPhone() {
  return useApp.getState().phone.replace(/\s/g, "");
}

function blame(reason: unknown, path: string) {
  const raw = reason instanceof Error && reason.message ? reason.message : "تعذر إكمال البحث.";
  const offline = raw === "Failed to fetch" || raw === "Load failed" || raw === "NetworkError when attempting to fetch resource.";
  const message = offline ? "تعذر الاتصال بالخادم. أعد المحاولة." : raw;
  if (!offline) void reportFault({ data: { message, path } });
  return message;
}

function MatchError({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div className="mb-4 rounded-2xl bg-[#9f1d1d] px-4 py-3 text-white">
      <p className="text-sm font-bold">{formWarn(text) || text}</p>
      <button type="button" onClick={onRetry} className="mt-2 h-11 w-full rounded-xl bg-white text-sm font-bold text-[#9f1d1d]">
        أعد المحاولة
      </button>
    </div>
  );
}

export function RadarSwitches() {
  const [radar, setRadarOn] = useState(false);
  const [smart, setSmart] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const last = useRef<[boolean, boolean] | null>(null);

  function load() {
    void captainWatch({ data: { deviceKey: deviceKey() } })
      .then((row) => {
        setRadarOn(row.radarEnabled);
        setSmart(row.smartAlertsEnabled);
        setError("");
      })
      .catch((reason) => setError(blame(reason, "/settings")));
  }

  useEffect(() => {
    load();
  }, []);

  function save(nextRadar: boolean, nextSmart: boolean) {
    last.current = [nextRadar, nextSmart];
    setRadarOn(nextRadar);
    setSmart(nextSmart);
    setError("");
    void setRadar({ data: { radarEnabled: nextRadar, smartAlertsEnabled: nextSmart, deviceKey: deviceKey() } })
      .then(() => setNote(nextRadar && nextSmart ? "الرادار يعمل. يصلك طلب حرفتك ضمن ٥٠ كم فوراً، وأول قبول يغلقه." : "لن يصلك طلب حتى يعمل المفتاحان معاً."))
      .catch((reason) => {
        setNote("");
        setError(blame(reason, "/settings"));
      });
  }

  return (
    <div className="grid gap-2">
      <button type="button" onClick={() => save(!radar, smart)} className={radar ? "h-12 rounded-xl bg-[#146c36] text-sm font-bold text-white" : "h-12 rounded-xl bg-sand text-sm font-bold ring-1 ring-line"}>
        الرادار: {radar ? "يعمل" : "متوقف"}
      </button>
      <button type="button" onClick={() => save(radar, !smart)} className={smart ? "h-12 rounded-xl bg-[#146c36] text-sm font-bold text-white" : "h-12 rounded-xl bg-sand text-sm font-bold ring-1 ring-line"}>
        الإشعارات الذكية: {smart ? "تعمل" : "متوقفة"}
      </button>
      {error && <MatchError text={error} onRetry={() => (last.current ? save(last.current[0], last.current[1]) : load())} />}
      {note && <p className="text-xs font-bold text-stone">{note}</p>}
    </div>
  );
}

export function CompactNote({ note }: { note: string }) {
  if (!note || !note.trim()) return null;
  const { details, freeLines } = parseOrderDetails(note);
  if (details.length > 0) {
    return (
      <div className="rounded-2xl bg-[#f4f8fc] p-3 text-[#10233d] ring-1 ring-[#8eb4d4]/80">
        <p className="border-b border-[#8eb4d4]/40 pb-1.5 text-[11px] font-bold text-[#123a66]">
          تفاصيل الخدمة المطلوبة
        </p>
        <dl className="mt-2 grid gap-1.5 text-xs">
          {details.map((item, idx) => (
            <div
              key={`${item.label}-${idx}`}
              className="flex items-baseline justify-between gap-3 border-b border-[#8eb4d4]/20 pb-1 last:border-b-0 last:pb-0"
            >
              <dt className="shrink-0 text-[#4e5d6e]">{item.label}</dt>
              <dd className="text-end font-bold text-[#10233d]">{item.value}</dd>
            </div>
          ))}
        </dl>
        {freeLines.length > 0 && (
          <p className="mt-2 border-t border-[#8eb4d4]/30 pt-1.5 text-xs leading-5 text-[#10233d] whitespace-pre-line">
            {freeLines.join("\n")}
          </p>
        )}
      </div>
    );
  }
  return (
    <div className="max-h-28 overflow-y-auto rounded-2xl bg-[#f4f8fc] p-2.5 text-xs leading-5 text-[#10233d] ring-1 ring-[#8eb4d4]/70 whitespace-pre-line">
      {note}
    </div>
  );
}

export function PriceChoice({
  busy,
  quote,
  onRun,
}: {
  busy: boolean;
  quote: number | null;
  onRun: (action: "agree" | "counter" | "decline", amount?: number) => void;
}) {
  const copy = useBoardCopy();
  const hasQuote = quote != null && quote >= 1000;
  const [open, setOpen] = useState(!hasQuote);
  const [amount, setAmount] = useState("");
  return (
    <div className="mt-3 grid gap-2">
      {hasQuote && (
        <button
          type="button"
          disabled={busy}
          onClick={() => onRun("agree")}
          className="harfaa-tap flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#146c36] text-sm font-bold text-white shadow-sm transition-all disabled:opacity-50"
        >
          <span>{copy.agree}</span>
          <span className="rounded-md bg-white/20 px-2 py-0.5 text-xs font-extrabold text-white tabular-nums">{iqd(quote)}</span>
        </button>
      )}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => setOpen((value) => !value)}
          className={cn(
            "flex h-10 items-center justify-center rounded-xl text-xs font-bold transition-colors disabled:opacity-50",
            open ? "bg-copper text-on-copper" : "bg-[#123a66] text-white"
          )}
        >
          {copy.counter}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onRun("decline")}
          className="flex h-10 items-center justify-center rounded-xl bg-[#9f1d1d]/10 text-xs font-bold text-[#9f1d1d] ring-1 ring-[#9f1d1d]/20 transition-colors hover:bg-[#9f1d1d] hover:text-white disabled:opacity-50"
        >
          {copy.decline}
        </button>
      </div>
      {open && (
        <div className="grid grid-cols-[1fr_auto] gap-2 pt-1">
          <input
            inputMode="numeric"
            value={amount}
            onChange={(event) => setAmount(event.target.value.replace(/[^\d]/g, "").slice(0, 6))}
            placeholder={copy.amount}
            className="h-10 rounded-xl bg-sand px-3 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-copper"
          />
          <button
            type="button"
            disabled={busy || Number(amount) < 1000}
            onClick={() => onRun("counter", Number(amount))}
            className="h-10 rounded-xl bg-copper px-3.5 text-xs font-bold text-on-copper disabled:opacity-50"
          >
            {copy.send}
          </button>
        </div>
      )}
    </div>
  );
}

export function saveRevealedOffer(offer: MatchOfferCard) {
  const stage = offer.stage;
  if (stage !== "ask" && stage !== "fee" && stage !== "go" && stage !== "arrived" && stage !== "pay" && stage !== "work" && stage !== "offer") return;
  const id = `j${offer.orderId}`;
  const state = useApp.getState();
  const captain = state.captain;
  if (!captain) return;
  const existing = state.captainJobs.find((job) => job.id === id || job.requestId === offer.orderId);
  if (existing) {
    useApp.setState({
      captainJobs: state.captainJobs.map((job) =>
        job.id === existing.id
          ? {
              ...job,
              customerName: offer.fullName || offer.firstName || job.customerName,
              phone: offer.phone || job.phone,
              area: offer.area || job.area,
              lat: offer.lat ?? job.lat,
              lng: offer.lng ?? job.lng,
              quote: offer.quote ?? job.quote,
              bids: offer.bids ?? job.bids,
              stage,
              status: "accepted",
              syncedAt: Date.now(),
            }
          : job,
      ),
    });
    return;
  }
  const saved: CaptainJob = {
    id,
    requestId: offer.orderId,
    customerName: offer.fullName || offer.firstName,
    phone: offer.phone,
    area: offer.area,
    cityId: captain.cityId,
    when: "today",
    note: offer.note,
    tradeId: captain.tradeId,
    lat: offer.lat,
    lng: offer.lng,
    rating: null,
    failReason: "",
    quote: offer.quote,
    bids: offer.bids ?? [],
    stage,
    status: "accepted",
    createdAt: Date.now(),
    source: "customer",
    syncedAt: Date.now(),
    serverAt: 0,
  };
  useApp.setState({ captainJobs: [saved, ...state.captainJobs] });
}

export function CaptainMatch() {
  const here = useApp((s) => s.here);
  const captainPhone = useApp((s) => s.captain?.phone ?? "");
  const takenJobs = useApp((s) => s.captainJobs);
  const openOffers = useApp((s) => s.openOffers);
  const copy = useBoardCopy();
  const keyRef = useRef("");
  const [view, setView] = useState<CaptainMatchView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const now = useNow();

  function pull() {
    const key = keyRef.current || deviceKey();
    (window as unknown as { __harfaaWatchAt?: number }).__harfaaWatchAt = Date.now();
    void captainWatch({ data: { deviceKey: key } })
      .then((row) => {
        setView(row);
        setError("");
        if (row?.openOffers) {
          useApp.getState().setOpenOffers(row.openOffers.filter((item) => item.id && !item.revealed));
        }
        window.dispatchEvent(new CustomEvent("harfaa:captain-watch", { detail: row }));
      })
      .catch((reason) => setError(blame(reason, "/captain")));
  }

  useEffect(() => {
    if (!captainPhone) return;
    let stop = false;
    void captainDeviceKey(captainPhone).then((key) => {
      if (stop) return;
      keyRef.current = key;
      pull();
    });
    return () => {
      stop = true;
    };
  }, [captainPhone]);

  useEffect(() => {
    if (!view?.offer?.revealed) return;
    saveRevealedOffer(view.offer);
  }, [view?.offer?.orderId, view?.offer?.revealed, view?.offer?.stage]);

  useMatchPulse(pull);

  useEffect(() => {
    if (!captainPhone || here?.lat == null || here?.lng == null) return;
    const send = () => {
      const key = keyRef.current || deviceKey();
      void heartbeat({ data: { lat: here.lat, lng: here.lng, accuracy: useApp.getState().hereAccuracy, tradeId: useApp.getState().captain?.tradeId || "", deviceKey: key } }).catch((reason) => setError(blame(reason, "/captain")));
    };
    if (!view?.radarEnabled) {
      const key = keyRef.current || deviceKey();
      void setRadar({ data: { radarEnabled: true, smartAlertsEnabled: true, deviceKey: key } })
        .then(() => pull())
        .catch(() => undefined);
    }
    send();
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") send();
    }, 6000);
    return () => window.clearInterval(timer);
  }, [captainPhone, view?.radarEnabled, here?.lat, here?.lng]);

  useEffect(() => {
    if (view?.phase !== "offer" || !view.offer) return;
    playMatchSound("found");
    const bridge = (window as unknown as { HarfaaAlert?: { incoming?: (title: string, body: string) => void } }).HarfaaAlert;
    bridge?.incoming?.("⚡ طلب حرفة جديد عاجل!", `${view.offer.tradeName.slice(0, 100)} · اضغط للموافقة فوراً`);
    if (navigator.vibrate) navigator.vibrate([500, 150, 500, 150, 500, 150, 800, 200, 800]);
    if (document.visibilityState === "hidden") {
      const tag = `harfaa-offer-${view.offer.id.replace(/[^a-z0-9-]/gi, "").slice(0, 24)}`;
      void showJobNotice("⚡ طلب زبون جديد عاجل", `${view.offer.tradeName} · زبون ينتظرك الآن. اضغط للموافقة`, tag);
    }
  }, [view?.phase, view?.offer?.id, view?.offer?.tradeName, view?.offer?.area]);

  if (error && !view) return <MatchError text={error} onRetry={pull} />;
  if (!view || view.phase === "off") {
    return (
      <>
        {error && <MatchError text={error} onRetry={pull} />}
        <p className="mt-3 rounded-2xl bg-sand px-4 py-3 text-sm font-bold">{copy.radarOff}</p>
      </>
    );
  }
  if (view.phase === "blocked") {
    const remain = left(view.blockedUntil, now);
    const minutes = Math.floor(remain / 60);
    const seconds = remain % 60;
    return (
      <>
        {error && <MatchError text={error} onRetry={pull} />}
        <p className="mt-3 rounded-2xl bg-[#9f1d1d] px-4 py-3 text-sm font-bold text-white">
          تم إيقاف استلام الطلبات مؤقتاً. المتبقي {minutes}:{String(seconds).padStart(2, "0")}
        </p>
      </>
    );
  }
  const offers = (view.offers ?? []).filter((row) => !row.revealed && !takenOrder(takenJobs, row.orderId));
  const offer = view.offer && !takenOrder(takenJobs, view.offer.orderId) ? view.offer : null;
  const agreeMs = 5 * 60 * 1000;
  const alive = Boolean(offer?.revealed) && (!offer?.agreedAt || now - offer.agreedAt <= agreeMs);
  const pendingOpen = openOffers.filter((row) => row.id && !row.revealed && !takenOrder(takenJobs, row.orderId));
  const hasActiveAccepted = takenJobs.some((job) => job.status === "accepted");
  if ((view.phase === "searching" || offers.length === 0) && !(offer?.revealed && alive)) {
    return (
      <div className="mt-3">
        {error && <MatchError text={error} onRetry={pull} />}
        {pendingOpen.length > 0 && (
          <Link
            to="/captain/jobs"
            className="mb-3 flex items-center justify-between gap-2 rounded-2xl bg-amber-500/10 p-3 ring-1 ring-amber-500/30 text-amber-900 transition hover:bg-amber-500/15"
          >
            <div className="flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-full bg-amber-500 text-white text-xs font-black">
                {pendingOpen.length}
              </span>
              <div className="text-right">
                <p className="text-xs font-black">يوجد {pendingOpen.length === 1 ? "طلب مفتوح محفوظ" : `${pendingOpen.length} طلبات مفتوحة محفوظة`} في «طلباتي»</p>
                <p className="text-[11px] text-stone">يمكنك التواصل مع آخر زبون بانتظارك دون اعتراض الرادار</p>
              </div>
            </div>
            <span className="text-xs font-bold text-amber-800">عرض الطلبات ←</span>
          </Link>
        )}
        {hasActiveAccepted ? (
          <p className="rounded-xl bg-sand/70 px-3 py-2 text-center text-xs font-semibold text-stone">
            الرادار يعمل بالخلفية لاستقبال أي طلب لحظي جديد
          </p>
        ) : (
          <JobRadar found={false} caption={copy.searching} />
        )}
      </div>
    );
  }
  if (offer?.revealed && alive && offers.length === 0) {
    const saved = offer.stage === "ask" || offer.stage === "fee" || offer.stage === "go" || offer.stage === "arrived" || offer.stage === "pay" || offer.stage === "work";
    return (
      <div>
        {error && <MatchError text={error} onRetry={pull} />}
        <article className="mt-2.5 overflow-hidden rounded-2xl bg-paper p-3.5 ring-1 ring-line shadow-sm">
          <div className="flex items-center justify-between gap-2 border-b border-line/60 pb-2">
            <span className="text-xs font-bold text-[#146c36]">{saved ? copy.saved : copy.waiting}</span>
            <span className="text-xs text-stone">📍 {distanceLabel(offer.km)}</span>
          </div>
          <div className="mt-2 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="truncate text-lg font-bold leading-tight text-ink">{offer.fullName}</h2>
              <p className="mt-0.5 truncate text-xs font-bold text-copper">{offer.tradeName}</p>
              <div className="mt-1">
                <TimedTradeBadge tradeIdOrName={offer.tradeName} />
              </div>
            </div>
            {offer.quote ? (
              <span className="due-flash inline-flex flex-col items-center rounded-xl px-2.5 py-1 text-center font-bold">
                <span className="text-[10px] text-stone leading-tight">{copy.price}</span>
                <span className="text-sm font-extrabold text-[#146c36]">{iqd(offer.quote)}</span>
              </span>
            ) : null}
          </div>
          {offer.note && (
            <div className="mt-2">
              <CompactNote note={offer.note} />
            </div>
          )}
          <p className="mt-2 text-xs font-bold text-stone" dir="ltr">{offer.phone}</p>
          {saved && (
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent("harfaa:captain-popup", { detail: { jobId: `j${offer.orderId}` } }))}
              className="mt-3 flex h-11 w-full items-center justify-center rounded-xl bg-[#146c36] text-xs font-bold text-white shadow-sm"
            >
              {copy.follow}
            </button>
          )}
        </article>
      </div>
    );
  }
  return (
    <div>
      {error && <MatchError text={error} onRetry={pull} />}
      <p className="mt-2 text-xs font-bold text-stone">{offers.length === 1 ? copy.one : `${offers.length} ${copy.many}`}</p>
      {offers.map((offer) => {
        const seconds = offer.expiresAt ? leftLabel(offer.expiresAt, now) : "";
        return (
          <article key={offer.id} className="mt-2 overflow-hidden rounded-2xl bg-paper p-3.5 ring-1 ring-line shadow-sm">
            <div className="flex items-center justify-between gap-2 border-b border-line/60 pb-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="inline-flex items-center gap-1 rounded-md bg-[#146c36]/10 px-2 py-0.5 text-xs font-bold text-[#146c36]">
                  <span className="size-1.5 rounded-full bg-[#146c36] animate-pulse" />
                  {offer.mode === "open" ? copy.open : copy.instant}
                </span>
                {seconds && (
                  <span className="rounded-md bg-sand px-2 py-0.5 text-xs font-bold text-stone">
                    ⏳ {seconds}
                  </span>
                )}
              </div>
              <span className="shrink-0 text-xs font-medium text-stone flex items-center gap-1">
                📍 {offer.km >= 0 ? distanceLabel(offer.km) : "موقع الهاتف"}
              </span>
            </div>

            <div className="mt-2 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="truncate text-lg font-bold leading-tight text-ink">{offer.firstName}</h2>
                <p className="mt-0.5 truncate text-xs font-bold text-copper">{offer.tradeName}</p>
                <div className="mt-1">
                  <TimedTradeBadge tradeIdOrName={offer.tradeName} />
                </div>
              </div>
              <div className="shrink-0 text-start">
                {offer.quote ? (
                  <span className="due-flash inline-flex flex-col items-center rounded-xl px-2.5 py-1 text-center font-bold">
                    <span className="text-[10px] text-stone leading-tight">{copy.customerPrice}</span>
                    <span className="text-sm font-extrabold text-[#146c36]">{iqd(offer.quote)}</span>
                  </span>
                ) : (
                  <span className="rounded-lg bg-sand px-2.5 py-1 text-xs font-bold text-stone">
                    {copy.noPrice}
                  </span>
                )}
              </div>
            </div>

            {offer.note && (
              <div className="mt-2">
                <CompactNote note={offer.note} />
              </div>
            )}

            {offer.id && (
              <PriceChoice
                busy={busy}
                quote={offer.quote}
                onRun={(action, amount) => {
                  setBusy(true);
                  setError("");
                  void (captainPhone ? captainDeviceKey(captainPhone) : Promise.resolve(keyRef.current || deviceKey()))
                    .then(async (key) => {
                      keyRef.current = key;
                      const row = await settlePrice({ data: { orderId: offer.orderId, offerId: offer.id, action, amount: amount ?? 0, deviceKey: key } });
                      if (row && typeof row === "object" && "offers" in row) {
                        setView(row);
                        const revealedOffer = row.offer?.revealed
                          ? row.offer
                          : action === "decline"
                            ? null
                            : {
                                ...offer,
                                revealed: true,
                                stage: action === "agree" ? ("ask" as const) : ("offer" as const),
                                quote: action === "agree" ? offer.quote : (amount ?? offer.quote),
                              };
                        if (revealedOffer) {
                          saveRevealedOffer(revealedOffer);
                          window.dispatchEvent(new CustomEvent("harfaa:captain-popup", { detail: { jobId: `j${offer.orderId}` } }));
                        }
                      }
                      void syncCaptainJobsNow(key);
                    })
                    .catch((reason) => setError(blame(reason, "/captain")))
                    .finally(() => setBusy(false));
                }}
              />
            )}
          </article>
        );
      })}
    </div>
  );
}

function takenOrder(jobs: CaptainJob[], orderId: string) {
  return jobs.some((job) => job.requestId === orderId && (job.status === "accepted" || job.status === "done"));
}

function FoundCard({
  orderId,
  view,
  busy,
  onDone,
}: {
  orderId: string;
  view: CustomerMatchView;
  busy: boolean;
  onDone: (row: CustomerMatchView) => void;
}) {
  const captain = view.captain;
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const last = useRef<boolean | null>(null);
  if (view.phase !== "found" || !captain) return null;
  function send(accept: boolean) {
    last.current = accept;
    setWorking(true);
    setError("");
    void customerRespond({ data: { orderId, accept, deviceKey: deviceKey() } })
      .then((row) => {
        onDone(row);
        if (accept && row.phase === "talk" && row.captain) {
          useApp.setState((state) => ({
            requests: state.requests.map((item) =>
              item.id === orderId
                ? { ...item, status: "accepted", stage: "offer", quote: row.quote, makerName: row.captain?.name ?? item.makerName, makerPhone: row.captain?.phone ?? item.makerPhone, makerPhoto: row.captain?.photo ?? item.makerPhoto }
                : item,
            ),
          }));
        }
      })
      .catch((reason) => setError(blame(reason, "/requests")))
      .finally(() => setWorking(false));
  }
  const locked = busy || working;
  return (
    <article className="mb-4 rounded-3xl bg-[#146c36] p-4 text-start text-white">
      <p className="text-base font-bold">تم العثور على الكابتن المناسب</p>
      <div className="mt-3 flex items-center gap-3">
        {captain.photo ? <img src={captain.photo} alt="" className="size-16 rounded-full object-cover ring-2 ring-white" /> : null}
        <div>
          <h3 className="text-xl font-bold">{captain.name}</h3>
          <p className="mt-1 text-sm">{captain.tradeName} · {captain.years > 0 ? yearsLabel(captain.years) : `${captain.jobs} عمل`} · {captain.rating.toFixed(1)} ★ · {captain.reviews} تقييم</p>
        </div>
      </div>
      <p className="mt-1 text-sm">{captain.jobs} عمل · {distanceLabel(captain.km)}</p>
      {error && <p className="mt-2 text-sm font-bold">{error}</p>}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" disabled={locked} onClick={() => send(false)} className="h-12 rounded-xl bg-[#9f1d1d] font-bold">
          رفض
        </button>
        <button type="button" disabled={locked} onClick={() => send(true)} className="h-12 rounded-xl bg-white font-bold text-[#146c36]">
          قبول
        </button>
      </div>
      {error && (
        <button type="button" disabled={locked || last.current == null} onClick={() => last.current != null && send(last.current)} className="mt-2 h-11 w-full rounded-xl bg-white text-sm font-bold text-[#9f1d1d]">
          أعد المحاولة
        </button>
      )}
    </article>
  );
}

export function OpenFound({ orderId, onFound }: { orderId: string; onFound?: (found: boolean) => void }) {
  const [view, setView] = useState<CustomerMatchView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function pull() {
    void customerWatch({ data: { orderId, deviceKey: deviceKey(), phone: customerPhone() } })
      .then((row) => {
        setView(row);
        setError("");
        if (row.phase === "talk") liftExecution(orderId, row);
        onFound?.(row.phase === "found");
      })
      .catch((reason) => {
        setError((prev) => prev || blame(reason, "/requests"));
      });
  }
  useMatchPulse(pull, orderId);
  useEffect(() => {
    if (view?.phase === "found") playMatchSound("found");
  }, [view?.phase, view?.captain?.name]);
  if (error && view?.phase !== "found") return <MatchError text={error} onRetry={pull} />;
  if (!view || view.phase !== "found") return null;
  return <FoundCard orderId={orderId} view={view} busy={busy} onDone={(row) => { setBusy(false); setView(row); if (row.phase === "talk") liftExecution(orderId, row); onFound?.(row.phase === "found"); }} />;
}

function liftExecution(orderId: string, view: CustomerMatchView) {
  if (view.phase !== "talk" || !view.captain) return;
  const stage = (view.stage && ["offer", "ask", "fee", "go", "arrived", "pay", "work"].includes(view.stage) ? view.stage : "ask") as "offer" | "ask" | "fee" | "go" | "arrived" | "pay" | "work";
  useApp.setState((state) => ({
    requests: state.requests.map((item) =>
      item.id === orderId
        ? {
            ...item,
            status: "accepted",
            stage,
            quote: view.quote ?? item.quote,
            bids: view.bids ?? item.bids,
            makerName: view.captain?.name ?? item.makerName,
            makerPhone: view.captain?.phone ?? item.makerPhone,
            makerPhoto: view.captain?.photo ?? item.makerPhoto,
            makerId: view.captain?.phone ?? item.makerId,
          }
        : item,
    ),
  }));
}

export function CustomerMatch({ orderId, createdAt, status }: { orderId: string; createdAt?: number; status?: string }) {
  const [view, setView] = useState<CustomerMatchView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const started = useRef(false);
  const now = useNow();

  function pull() {
    void replayCustomerRequest(orderId).finally(() => {
      void customerWatch({ data: { orderId, deviceKey: deviceKey(), phone: customerPhone() } })
        .then((row) => {
          setError("");
          if (row.phase === "idle" && !started.current && !searchRunning(orderId)) {
            started.current = true;
            holdSearch(orderId);
            return startSearch({ data: { orderId, deviceKey: deviceKey(), clientKey: orderId, phone: customerPhone() } })
              .then(setView)
              .finally(() => releaseSearch(orderId));
          }
          setView(row);
          if (row.phase === "talk") liftExecution(orderId, row);
        })
        .catch((reason) => setError(blame(reason, "/requests")));
    });
  }

  function retry() {
    started.current = true;
    setError("");
    holdSearch(orderId);
    void replayCustomerRequest(orderId)
      .then(() => startSearch({ data: { orderId, deviceKey: deviceKey(), clientKey: orderId, phone: customerPhone() } }))
      .then(setView)
      .catch((reason) => setError(blame(reason, "/requests")))
      .finally(() => releaseSearch(orderId));
  }

  function engage() {
    if (busy || view?.mode !== "open") return;
    setBusy(true);
    setError("");
    void engageOpenOrder({ data: { orderId, deviceKey: deviceKey(), phone: customerPhone() } })
      .then((row) => {
        setView(row);
        if (row.phase === "talk") liftExecution(orderId, row);
      })
      .catch((reason) => setError(blame(reason, "/requests")))
      .finally(() => setBusy(false));
  }

  useMatchPulse(pull, orderId);

  useEffect(() => {
    if (view?.phase === "miss") playMatchSound("notfound");
  }, [view?.phase, view?.expiresAt]);

  useEffect(() => {
    if (view?.phase === "found") playMatchSound("found");
  }, [view?.phase, view?.captain?.name]);

  if (error) return <MatchError text={error} onRetry={retry} />;
  const stale = createdAt != null && searchStale(status ?? "sent", createdAt);
  if (stale && (!view || (view.phase !== "found" && view.phase !== "talk"))) return <EndedSearch orderId={orderId} />;
  if (!view || view.phase === "idle" || view.phase === "searching" || view.phase === "offered") {
    const seconds = view?.expiresAt ? left(view.expiresAt, now) : null;
    return (
      <div className="mb-4">
        {view?.mode === "open" ? (
          <button type="button" disabled={busy} onClick={engage} className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#146c36] px-4 text-sm font-bold text-white disabled:opacity-60">
            {busy ? "جاري الفتح..." : "الطلب مفتوح أمام الكباتن"}
          </button>
        ) : (
          <p className="flex h-11 items-center justify-center rounded-full bg-[#123a66] px-4 text-sm font-bold text-white">نبحث عن أقرب كابتن متاح الآن...</p>
        )}
        {seconds != null && view && <p className="mt-2 text-center text-sm font-bold">{leftLabel(view.expiresAt, now)}</p>}
      </div>
    );
  }
  if (view.phase === "miss") {
    return (
      <div className="mb-4 rounded-2xl bg-[#9f1d1d] px-4 py-3 text-white">
        <p className="text-sm font-bold">لم يتم العثور على الكابتن المناسب</p>
        <button type="button" onClick={retry} className="mt-2 h-11 w-full rounded-xl bg-white text-sm font-bold text-[#9f1d1d]">أعد المحاولة</button>
      </div>
    );
  }
  if (view.phase === "found" && view.captain) {
    return (
      <FoundCard
        orderId={orderId}
        view={view}
        busy={busy}
        onDone={(row) => {
          setBusy(false);
          setView(row);
        }}
      />
    );
  }
  if (view.phase === "talk") return null;
  return null;
}

export function EndedSearch({ orderId }: { orderId: string }) {
  const [error, setError] = useState("");
  function retry() {
    setError("");
    useApp.setState((state) => ({
      requests: state.requests.map((item) => (item.id === orderId ? { ...item, status: "sent", createdAt: Date.now() } : item)),
      liveError: "",
    }));
    holdSearch(orderId);
    void startSearch({ data: { orderId, deviceKey: deviceKey(), clientKey: orderId, phone: customerPhone() } })
      .catch((reason) => setError(blame(reason, "/requests")))
      .finally(() => releaseSearch(orderId));
  }
  return (
    <div className="rounded-2xl bg-[#9f1d1d] px-4 py-3 text-white">
      <p className="text-sm font-bold">⚠️ انتهى البحث</p>
      {error && <p className="mt-1 text-sm">{formWarn(error)}</p>}
      <button type="button" onClick={retry} className="mt-2 h-11 w-full rounded-xl bg-white text-sm font-bold text-[#9f1d1d]">
        أعد البحث
      </button>
    </div>
  );
}

export function HuntBar({
  orderId,
  status,
  createdAt,
  tradeId,
  pulse,
}: {
  orderId: string;
  status?: string;
  createdAt: number;
  tradeId?: string;
  pulse?: { n: number; ready: number };
}) {
  const stale = searchStale(status, createdAt);
  const [found, setFound] = useState(false);
  const on = (pulse?.ready ?? 0) > 0;
  const registered = (pulse?.n ?? 0) > 0;
  return (
    <div className="mt-3">
      <OpenFound orderId={orderId} onFound={setFound} />
      {registered && (
        <p className={`mb-2 flex items-center gap-2 rounded-2xl px-3 py-2 text-sm font-bold text-white ${on ? "bg-[#146c36]" : "bg-[#c62828]"}`}>
          <span className={`size-2.5 rounded-full bg-white ${on ? "animate-pulse" : ""}`} />
          {on ? `متوفر الآن ${pulse?.ready}` : `مسجّل وغير متوفر ${pulse?.n}`}
        </p>
      )}
      {!found &&
        (stale ? (
          <EndedSearch orderId={orderId} />
        ) : (
          <JobRadar found={false} km={RADAR_KM} caption={orderStatusLabel({ status: "sent", tradeId })} />
        ))}
    </div>
  );
}

export function CaptainReadiness() {
  const captain = useApp((s) => s.captain);
  const trialOpen = useApp((s) => s.trialOpen);
  const [radar, setRadarOn] = useState(false);
  const [smart, setSmart] = useState(false);
  const [device, setDevice] = useState("يفحص");
  const [ready, setReady] = useState(false);
  const [toast, setToast] = useState("");
  const posted = useRef(false);

  function load() {
    if (!captain) return;
    void captainDeviceKey(captain.phone).then((key) => {
      void deviceLinkStatus({ data: { phone: captain.phone, deviceKey: key } })
        .then((row) => {
          if (row.state === "ok") setDevice("مربوط بعد موافقة فريق حرفة");
          else setDevice("غير مربوط. أعد تسجيل الكابتن حتى تصل الاستمارة.");
        })
        .catch((reason) => setDevice(blame(reason, "/captain")));
      void captainWatch({ data: { deviceKey: key } })
      .then((row) => {
        setRadarOn(row.radarEnabled);
        setSmart(row.smartAlertsEnabled);
        setReady(true);
      })
      .catch((reason) => {
        setReady(true);
        blame(reason, "/captain");
      });
    });
  }

  useEffect(() => {
    load();
  }, [captain?.phone]);

  useEffect(() => {
    if (!captain || !ready || device === "يفحص" || posted.current) return;
    const phone = captain.phone;
    const available = captain.available;
    const wait = window.setTimeout(() => {
      if (posted.current) return;
      posted.current = true;
      const point = useApp.getState().here;
      const wallet = requestsClosed(useApp.getState().captain?.wallet ?? 0, trialOpen !== false) ? "الرصيد يقفل الطلبات" : "الرصيد يسمح بالاستلام";
      const body = [
        `الجهاز: ${device}`,
        `الموقع: ${point ? "GPS يعمل" : "GPS متوقف"}`,
        `الرادار: ${radar ? "يعمل" : "متوقف"}`,
        `الإشعارات الذكية: ${smart ? "تعمل" : "متوقفة"}`,
        `التوفر: ${available ? "ظاهر" : "متوقف عن الاستقبال"}`,
        `الرصيد: ${wallet}`,
      ].join(" · ");
      try {
        if (sessionStorage.getItem("harfaa-order-why-toast") !== "1") {
          sessionStorage.setItem("harfaa-order-why-toast", "1");
          setToast(body);
          window.setTimeout(() => setToast(""), 5000);
        }
        if (sessionStorage.getItem("harfaa-order-why") !== body) {
          void captainDeviceKey(phone)
            .then((key) => saveOrderNotice({ data: { phone, deviceKey: key, title: "لماذا لا يصل الطلب", body } }))
            .then(() => sessionStorage.setItem("harfaa-order-why", body))
            .catch((reason) => blame(reason, "/captain"));
        }
      } catch {
        setToast(body);
        window.setTimeout(() => setToast(""), 5000);
      }
    }, 1200);
    return () => window.clearTimeout(wait);
  }, [captain?.phone, captain?.available, ready, device, radar, smart, trialOpen]);

  if (!toast) return null;
  return (
    <div role="status" className="mt-3 rounded-2xl bg-[#123a66] px-4 py-3 text-white">
      <p className="text-[11px] text-white/70">رسائل الإدارة</p>
      <p className="mt-0.5 font-bold">لماذا لا يصل الطلب</p>
      <p className="mt-1 text-sm leading-6">{toast}</p>
    </div>
  );
}

export function CaptainOpenOffers() {
  const openOffers = useApp((s) => s.openOffers);
  const takenJobs = useApp((s) => s.captainJobs);
  const captainPhone = useApp((s) => s.captain?.phone ?? "");
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [customQuotes, setCustomQuotes] = useState<Record<string, string>>({});
  const [counterOpen, setCounterOpen] = useState<Record<string, boolean>>({});

  const pending = openOffers.filter(
    (offer) => offer.id && !offer.revealed && !takenOrder(takenJobs, offer.orderId),
  );

  if (pending.length === 0) return null;

  async function resolveKey() {
    return captainPhone ? await captainDeviceKey(captainPhone) : deviceKey();
  }

  async function handleAccept(offer: MatchOfferCard, counterAmount?: number) {
    if (busyId) return;
    const useCounter = typeof counterAmount === "number" && counterAmount >= 1000;
    const agreedAmount = Math.round(Number(offer.quote) || 0);
    if (!useCounter && agreedAmount < 1000) {
      setCounterOpen((prev) => ({ ...prev, [offer.id]: true }));
      setError("الزبون لم يحدد سعراً. اكتب السعر ثم أرسل.");
      return;
    }
    setBusyId(offer.id);
    setError("");
    try {
      const key = await resolveKey();
      const row = await settlePrice({
        data: {
          orderId: offer.orderId,
          offerId: offer.id,
          action: useCounter ? "counter" : "agree",
          amount: useCounter ? counterAmount : agreedAmount,
          deviceKey: key,
        },
      });
      const revealed = row && typeof row === "object" && "offer" in row && row.offer?.orderId === offer.orderId && row.offer.revealed
        ? row.offer
        : { ...offer, revealed: true, stage: useCounter ? ("offer" as const) : ("ask" as const), quote: useCounter ? counterAmount : agreedAmount };
      saveRevealedOffer(revealed);
      useApp.getState().setOpenOffers(openOffers.filter((item) => item.id !== offer.id));
      window.dispatchEvent(new CustomEvent("harfaa:captain-popup", { detail: { jobId: `j${offer.orderId}` } }));
      void syncCaptainJobsNow(key);
    } catch (reason) {
      setError(blame(reason, "/captain/jobs"));
    } finally {
      setBusyId("");
    }
  }

  async function handleDismiss(offer: MatchOfferCard) {
    if (busyId) return;
    setBusyId(offer.id);
    setError("");
    try {
      const key = await resolveKey();
      await respondOffer({ data: { offerId: offer.id, accept: false, deviceKey: key } });
      useApp.getState().setOpenOffers(openOffers.filter((item) => item.id !== offer.id));
    } catch (reason) {
      setError(blame(reason, "/captain/jobs"));
    } finally {
      setBusyId("");
    }
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 px-1">
        <h2 className="text-xs font-bold text-amber-800 flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-amber-500 animate-pulse" />
          طلبات مفتوحة محفوظة ({pending.length})
        </h2>
        <span className="text-[11px] text-stone">يمكنك التواصل مع آخر زبون في أي وقت</span>
      </div>
      {error && <p className="rounded-xl bg-red-100 p-2 text-xs text-red-700 font-bold">{error}</p>}
      {pending.map((offer) => {
        const hasQuote = offer.quote != null && offer.quote >= 1000;
        const showInput = !hasQuote || Boolean(counterOpen[offer.id]);
        const draft = customQuotes[offer.id] ?? "";
        return (
          <article
            key={offer.id}
            className="rounded-2xl border-2 border-amber-500/30 bg-gradient-to-b from-amber-50/70 to-paper p-3.5 shadow-sm"
          >
            <div className="flex items-center justify-between gap-2 border-b border-amber-200/60 pb-2">
              <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-xs font-bold text-amber-900">
                📂 طلب مفتوح محفوظ
              </span>
              <span className="text-xs font-medium text-stone">
                📍 {offer.km >= 0 ? distanceLabel(offer.km) : "موقع الزبون"}
              </span>
            </div>

            <div className="mt-2 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="truncate text-base font-bold text-ink">{offer.fullName || offer.firstName}</h3>
                <p className="truncate text-xs font-bold text-copper">{offer.tradeName}</p>
                <div className="mt-1">
                  <TimedTradeBadge tradeIdOrName={offer.tradeName} />
                </div>
              </div>
              {hasQuote ? (
                <span className="inline-flex flex-col items-center rounded-xl bg-emerald-50 px-2.5 py-1 text-center font-bold ring-1 ring-emerald-200">
                  <span className="text-[10px] text-stone leading-tight">سعر الزبون</span>
                  <span className="text-sm font-extrabold text-[#146c36]">{iqd(offer.quote ?? 0)}</span>
                </span>
              ) : (
                <span className="rounded-lg bg-sand px-2 py-1 text-[11px] font-bold text-stone">
                  لم يحدد سعراً
                </span>
              )}
            </div>

            {offer.area && <p className="mt-1.5 text-xs text-stone">📍 {offer.area}</p>}
            {offer.note && (
              <div className="mt-2">
                <CompactNote note={offer.note} />
              </div>
            )}

            <div className="mt-3 grid gap-2">
              <div className="flex items-center gap-2">
                {hasQuote ? (
                  <button
                    type="button"
                    disabled={busyId === offer.id}
                    onClick={() => void handleAccept(offer)}
                    className="flex-1 h-10 rounded-xl bg-[#146c36] text-xs font-bold text-white shadow-sm transition hover:bg-[#115b2e] disabled:opacity-50"
                  >
                    {busyId === offer.id ? "جارِ القبول..." : `قبول بـ ${iqd(offer.quote ?? 0)}`}
                  </button>
                ) : null}
                {hasQuote && (
                  <button
                    type="button"
                    disabled={busyId === offer.id}
                    onClick={() => setCounterOpen((prev) => ({ ...prev, [offer.id]: !prev[offer.id] }))}
                    className="h-10 rounded-xl bg-[#123a66] px-3 text-xs font-bold text-white disabled:opacity-50"
                  >
                    اقتراح سعر
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyId === offer.id}
                  onClick={() => void handleDismiss(offer)}
                  className="h-10 rounded-xl bg-stone/10 px-2.5 text-xs font-bold text-stone hover:bg-stone/20"
                  title="إزالة الطلب"
                >
                  ✕
                </button>
              </div>
              {showInput && (
                <div className="grid grid-cols-[1fr_auto] gap-2">
                  <input
                    inputMode="numeric"
                    value={draft}
                    onChange={(event) =>
                      setCustomQuotes((prev) => ({
                        ...prev,
                        [offer.id]: event.target.value.replace(/[^\d]/g, "").slice(0, 6),
                      }))
                    }
                    placeholder="سعرك بالدينار (مثلاً 20000)"
                    className="h-10 rounded-xl bg-sand px-3 text-xs font-semibold outline-none ring-1 ring-line focus:ring-copper"
                  />
                  <button
                    type="button"
                    disabled={busyId === offer.id || Number(draft) < 1000}
                    onClick={() => void handleAccept(offer, Number(draft))}
                    className="h-10 rounded-xl bg-copper px-3.5 text-xs font-bold text-on-copper disabled:opacity-50"
                  >
                    {busyId === offer.id ? "جارِ الإرسال..." : "إرسال وقبول"}
                  </button>
                </div>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}

