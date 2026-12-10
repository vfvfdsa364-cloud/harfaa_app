import * as Dialog from "@radix-ui/react-dialog";
import { DealChat } from "@/components/deal-chat";
import { RateCaptain } from "@/components/rate-captain";
import { Dispute } from "@/components/dispute";
import { GateExit } from "@/components/exit-mark";
import { useNavigate } from "@tanstack/react-router";
import { Map, MapPinned } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { briefsFor, briefText } from "@/data/briefs";
import { cityPoint, makerById, tradeById } from "@/data/catalog";
import { FormAlert } from "@/components/form-alert";
import { CaptainMap } from "@/components/captain-map";
import { cn } from "@/lib/cn";
import { wazeNav } from "@/lib/geo";
import { telHref } from "@/lib/phone";
import { customerVisits, shopVisit, type MeetWay } from "@/lib/visit";
import { AppMark } from "@/lib/brand";
import { WorkMeter } from "@/components/work-meter";
import { iqd, billUnit, timedBill } from "@/lib/format";
import { deliveryTrade, distanceFareTrade, passengerTrade } from "@/lib/order-status";
import { WHEN_OPTIONS, useApp, type JobRequest, type WhenId } from "@/lib/store";
import { APP_VERSION } from "@/lib/app-admin";
import { playSuccess, primeAudio } from "@/lib/chime";
import { waHref } from "@/lib/whatsapp";
import { LiveTrack } from "@/components/live-track";
import { CustomerMatch } from "@/components/match-desk";
import { settlePrice } from "@/lib/match-api";
import { deviceKey } from "@/lib/device-key";
import { enableLivePush } from "@/lib/wake-push";
import { reportFault } from "@/lib/faults";
import { useT } from "@/lib/i18n";
import { isTimedTrade, TimedTradeBadge } from "@/lib/timed-trade";
import { ReverseCustomerArrivalCard } from "@/components/reverse-arrival-alert";
import { PassengerFarePanel, type PassengerTripSelection } from "@/components/passenger-fare-panel";
import { formatTripNote } from "@/lib/passenger-fare";
import { GeneralWorkerPanel } from "@/components/general-worker-panel";
import {
  formatGeneralWorkerNote,
  isGeneralWorkerTrade,
  type GeneralWorkerQuote,
} from "@/lib/general-worker";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tradeId: string;
  makerId?: string | null;
  makerName?: string | null;
  urgent?: boolean;
  meet?: MeetWay | null;
  fromSub?: boolean;
  receiverName?: string;
  receiverPhone?: string;
  subNote?: string;
};

export function RequestDialog({ open, onOpenChange, tradeId, makerId = null, makerName = null, urgent = false, meet = null, fromSub = false, receiverName = "", receiverPhone = "", subNote = "" }: Props) {
  const trade = tradeById(tradeId);
  const cityId = useApp((s) => s.cityId);
  const addRequest = useApp((s) => s.addRequest);
  const accountPhone = useApp((s) => s.phone);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [hostName, setHostName] = useState("");
  const [hostPhone, setHostPhone] = useState("");
  const [price, setPrice] = useState("");
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [when, setWhen] = useState<WhenId>("today");
  const [way, setWay] = useState<MeetWay | null>(meet);
  const [pinMode, setPinMode] = useState<"here" | "home">("home");
  const [error, setError] = useState("");
  const [pushError, setPushError] = useState("");
  const [sent, setSent] = useState(false);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [foundName, setFoundName] = useState("");
  const live = useApp((s) => s.requests.find((item) => item.id === requestId));
  const t = useT();
  const [shift, setShift] = useState(0);
  const [help, setHelp] = useState(false);
  const [editInfo, setEditInfo] = useState(false);
  const [forOther, setForOther] = useState(false);
  const [more, setMore] = useState(false);
  const [passengerTrip, setPassengerTrip] = useState<PassengerTripSelection | null>(null);
  const [workerQuote, setWorkerQuote] = useState<GeneralWorkerQuote | null>(null);
  const lastAutoFare = useRef<number | null>(null);
  const drag = useRef<{ y: number; base: number } | null>(null);
  const sentGuard = useRef("");
  const booking = customerVisits(tradeId);
  const isPassenger = distanceFareTrade(tradeId);
  const isGeneralWorker = isGeneralWorkerTrade(tradeId);
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) return;
    const clean = accountPhone.replace(/\s/g, "");
    if (/^07\d{9}$/.test(clean)) setPhone(clean);
  }, [open, accountPhone]);

  useEffect(() => {
    if (!open) return;
    setWay(meet ?? (booking ? "captain" : null));
  }, [open, meet, booking]);

  function curtainLimit() {
    return Math.max(120, Math.round(window.innerHeight - 88));
  }

  function startCurtain(e: PointerEvent<HTMLButtonElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, base: shift };
  }

  function moveCurtain(e: PointerEvent<HTMLButtonElement>) {
    if (!drag.current) return;
    const next = drag.current.base + (e.clientY - drag.current.y);
    setShift(Math.min(curtainLimit(), Math.max(0, next)));
  }

  function endCurtain(e: PointerEvent<HTMLButtonElement>) {
    if (!drag.current) return;
    const moved = Math.abs(e.clientY - drag.current.y);
    drag.current = null;
    const limit = curtainLimit();
    if (moved < 8) {
      setShift((value) => (value > 40 ? 0 : limit));
      return;
    }
    setShift((value) => (value > limit * 0.28 ? limit : 0));
  }

  useEffect(() => {
    if (!open) {
      sentGuard.current = "";
      return;
    }
    const state = useApp.getState();
    const cleanPhone = state.phone.replace(/\s/g, "");
    const hasSavedIdentity = state.customerName.trim().length >= 2 && /^07\d{9}$/.test(cleanPhone);
    const ready = fromSub && hasSavedIdentity;
    const customSubNote = subNote.trim();
    const noteText = customSubNote
      ? `طلب فرعي · ${tradeById(tradeId)?.name ?? "حرفة"} · ${customSubNote}`.slice(0, 500)
      : `طلب فرعي · ${tradeById(tradeId)?.name ?? "حرفة"} على الدبوس`;
    const defaultPrice = Math.max(1000, Math.round(((tradeById(tradeId)?.base ?? 10000)) / 1000) * 1000);
    setName(state.customerName);
    setPhone(state.phone);
    setEditInfo(!hasSavedIdentity);
    setForOther(Boolean(receiverName.trim() || receiverPhone.trim()));
    setMore(false);
    setHostName(receiverName);
    setHostPhone(receiverPhone);
    setNote(fromSub ? noteText : "");
    setPrice(String(defaultPrice));
    setPassengerTrip(null);
    setWorkerQuote(null);
    lastAutoFare.current = null;
    setPicks({});
    setWhen("today");
    setPinMode(fromSub || state.homePin ? "home" : "here");
    setError("");
    setShift(0);
    if (ready) {
      const key = `${tradeId}:${makerId ?? ""}`;
      if (sentGuard.current === key) return;
      sentGuard.current = key;
      const pin = state.subPin;
      const id = addRequest({
        makerId,
        makerName,
        tradeId,
        cityId: state.cityId,
        area: "",
        when: "today",
        note: noteText,
        phone: cleanPhone,
        customerName: state.customerName.trim(),
        pin: pin ?? undefined,
        remote: true,
        receiverName: receiverName.trim(),
        receiverPhone: receiverPhone.replace(/\s/g, ""),
        quote: tradeById(tradeId)?.base ?? 5000,
      });
      setRequestId(id);
      setFoundName(makerName || makerById(makerId ?? "")?.name || "");
      void primeAudio();
      playSuccess();
      setSent(true);
      armPush(cleanPhone);
      return;
    }
    setSent(false);
    setRequestId(null);
    setFoundName("");
    if (!state.here && !state.homePin) void state.locate();
  }, [open, tradeId, makerId, fromSub, addRequest, makerName, receiverName, receiverPhone, subNote]);

  const homePin = useApp((s) => s.homePin);
  const here = useApp((s) => s.here);
  const [savingHome, setSavingHome] = useState(false);

  if (!trade) return null;

  const basePrice = Math.max(1000, Math.round((trade.base || 10000) / 1000) * 1000);
  const pricePresets = Array.from(
    new Set([basePrice, basePrice + 5000, basePrice + 10000]),
  );
  const passengerPresets =
    isPassenger && passengerTrip
      ? [
          { label: "اقتصادي", amount: passengerTrip.fare.eco },
          { label: "الخوارزمية ✓", amount: passengerTrip.fare.recommended },
          { label: "أولوية", amount: passengerTrip.fare.priority },
        ]
      : null;
  const workerPresets = isGeneralWorker && workerQuote ? workerQuote.presets : null;

  function handlePassengerTrip(nextTrip: PassengerTripSelection) {
    setPassengerTrip(nextTrip);
    if (lastAutoFare.current !== nextTrip.fare.recommended) {
      lastAutoFare.current = nextTrip.fare.recommended;
      setPrice(String(nextTrip.fare.recommended));
    }
  }

  function handleWorkerQuote(nextQuote: GeneralWorkerQuote) {
    setWorkerQuote(nextQuote);
    if (lastAutoFare.current !== nextQuote.recommended) {
      lastAutoFare.current = nextQuote.recommended;
      setPrice(String(nextQuote.recommended));
    }
  }

  function fields() {
    const customerName = name.trim();
    const cleanPhone = phone.replace(/\s/g, "");
    const briefs = briefsFor(tradeId, trade?.skills ?? []);
    const builtNote = briefText(briefs, picks, note);
    const cleanNote = (builtNote || `طلب ${trade?.name ?? "حرفة"}`).slice(0, 500);
    if (customerName.length < 2) {
      setEditInfo(true);
      setError("اكتب اسمك حتى يعرّفك الحرفي.");
      return null;
    }
    if (!/^07\d{9}$/.test(cleanPhone)) {
      setEditInfo(true);
      setError("رقم الهاتف عراقي من 11 خانة ويبدأ بـ 07.");
      return null;
    }
    const host = (fromSub ? receiverName : hostName).trim().slice(0, 80);
    const hostTel = (fromSub ? receiverPhone : hostPhone).replace(/\s/g, "");
    if (hostTel && !/^07\d{9}$/.test(hostTel)) {
      setForOther(true);
      setMore(true);
      setError("هاتف المستلم عراقي من 11 خانة ويبدأ بـ 07، أو اتركه فارغاً.");
      return null;
    }
    if (fromSub) {
      const subClean = (note.trim() || `طلب فرعي · ${trade?.name ?? "حرفة"} على الدبوس`).slice(0, 500);
      return { customerName, cleanPhone, cleanNote: subClean, ask: trade?.base ?? 5000, host, hostTel };
    }
    const ask = Math.round(Number(price) || (passengerTrip?.fare.recommended ?? workerQuote?.recommended ?? basePrice));
    if (ask < 1000) {
      setError("اختر أو اكتب السعر الذي يناسبك (أقل شي ١,٠٠٠ دينار).");
      return null;
    }
    const finalNote =
      isPassenger && passengerTrip
        ? formatTripNote({
            fromLabel: passengerTrip.fromLabel,
            toLabel: passengerTrip.toLabel,
            fare: passengerTrip.fare,
            userNote: builtNote,
          })
        : isGeneralWorker && workerQuote
          ? formatGeneralWorkerNote({
              quote: workerQuote,
              userNote: builtNote,
            })
          : cleanNote;
    return { customerName, cleanPhone, cleanNote: finalNote, ask, host, hostTel };
  }

  function save(input: NonNullable<ReturnType<typeof fields>>, fallbackPin?: { lat: number; lng: number }) {
    const state = useApp.getState();
    const pin =
      (isPassenger && passengerTrip
        ? passengerTrip.fromPoint
        : pinMode === "home"
          ? state.homePin ?? state.subPin ?? state.here
          : state.here ?? state.homePin) ?? fallbackPin ?? cityPoint(cityId);
    const id = addRequest({
      makerId,
      makerName,
      tradeId,
      cityId,
      area: isPassenger && passengerTrip ? passengerTrip.toLabel.slice(0, 80) : "",
      when,
      note: input.cleanNote,
      phone: input.cleanPhone,
      customerName: input.customerName,
      urgent,
      meet: way ?? undefined,
      pin: fromSub ? state.subPin ?? undefined : pin,
      remote: fromSub,
      receiverName: input.host,
      receiverPhone: input.hostTel,
      quote: input.ask,
      byTime: isGeneralWorker && workerQuote ? workerQuote.byTime : undefined,
    });
    setRequestId(id);
    const named = makerId ? makerById(makerId) : undefined;
    setFoundName(named?.name ?? makerName ?? "الكابتن");
    return true;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const input = fields();
    if (!input) return;
    let fallbackPin: { lat: number; lng: number } | undefined;
    if (!fromSub) {
      const state = useApp.getState();
      const picked = pinMode === "home" ? state.homePin ?? state.here : state.here ?? state.homePin;
      if (!picked) {
        const point = await state.locate(true).catch(() => null);
        fallbackPin = point ?? cityPoint(cityId);
      }
    }
    if (!save(input, fallbackPin)) return;
    void primeAudio();
    playSuccess();
    setSent(true);
    armPush(input.cleanPhone);
  }

  function armPush(clean: string) {
    setPushError("");
    void enableLivePush({ phone: clean, cityId: useApp.getState().cityId }, true).catch((reason) => {
      const message = reason instanceof Error && reason.message ? reason.message : "تعذر تفعيل التنبيه.";
      setPushError(message);
      void reportFault({ data: { message, path: "/requests" } });
    });
  }

  const maker = makerId ? makerById(makerId) : undefined;

  return (
    <Dialog.Root
      open={open}
      modal={shift < 48}
      onOpenChange={(next) => {
        if (!next && shift >= 48) return;
        onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={cn("harfaa-backdrop-in fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]", shift > 40 && "pointer-events-none bg-transparent backdrop-blur-none")} />
        <Dialog.Content
          onInteractOutside={(e) => {
            if (shift < 48) e.preventDefault();
          }}
          onPointerDownOutside={(e) => {
            if (shift < 48) e.preventDefault();
          }}
          style={{ transform: shift ? `translateY(${shift}px)` : undefined }}
          className="harfaa-sheet-in sheet-max fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-md overflow-y-auto rounded-t-3xl bg-paper p-5 text-ink shadow-xl"
        >
          <button
            type="button"
            aria-label={shift > 40 ? "ارفع اللوحة" : "اطوِ اللوحة"}
            onPointerDown={startCurtain}
            onPointerMove={moveCurtain}
            onPointerUp={endCurtain}
            onPointerCancel={endCurtain}
            className="mx-auto mb-3 flex h-8 w-full touch-none items-center justify-center"
          >
            <span className="h-1.5 w-16 rounded-full bg-[#1a4f86]" />
          </button>
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="text-lg font-bold">{fromSub ? "طلب فرعي على الخريطة" : makerName ? `طلب من ${makerName}` : "طلب مفتوح"}</Dialog.Title>
              <Dialog.Description className="text-sm text-stone">
                {trade.name} · {fromSub ? "الوجهة دبوس كرة القدم المحدد على الخريطة" : "الوجهة موقع هاتفك"}، والربط برقمك حتى التقييم
              </Dialog.Description>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" aria-label="مساعدة" onClick={() => setHelp((on) => !on)} className="flex size-11 items-center justify-center rounded-full bg-[#123a66] text-lg font-bold text-white">
                ؟
              </button>
              <GateExit />
            </div>
          </div>
          {help && <HelpDesk />}
          {pushError && (
            <div className="mb-3 rounded-2xl bg-[#9f1d1d] px-4 py-3 text-white">
              <p className="text-sm font-bold">{pushError}</p>
              <button type="button" onClick={() => armPush(phone.replace(/\s/g, ""))} className="mt-2 h-11 w-full rounded-xl bg-white text-sm font-bold text-[#9f1d1d]">
                أعد المحاولة
              </button>
            </div>
          )}
          {sent ? (
            <Wait live={live} foundName={foundName} tradeId={tradeId} fromSub={fromSub} />
          ) : fromSub ? (
            <form onSubmit={submit} className="grid gap-3">
              <Field label={t("req.name")} value={name} onChange={setName} placeholder="اسمك" />
              <Field label={t("req.phone")} value={phone} onChange={setPhone} placeholder="07xxxxxxxxx" inputMode="tel" />
              <FormAlert text={error} />
              <button type="submit" className="h-14 rounded-2xl bg-copper text-base font-bold text-on-copper">أرسل الطلب</button>
            </form>
          ) : (
            <form onSubmit={submit} className="grid gap-3">
              {isTimedTrade(trade.id, isGeneralWorker && workerQuote ? workerQuote.byTime : undefined) && (
                <div className="rounded-2xl bg-[#123a66]/10 p-2.5 ring-1 ring-[#123a66]/20">
                  <TimedTradeBadge />
                  <p className="mt-1 text-[11px] leading-4 text-stone">
                    الحساب بالوقت لضمان حقك وحق الكابتن بالساعة أو اليوم.
                  </p>
                </div>
              )}
              {maker && <CaptainMap maker={maker} />}

              {!editInfo && name.trim().length >= 2 && /^07\d{9}$/.test(phone.replace(/\s/g, "")) ? (
                <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#f4f8fc] px-3.5 py-2.5 ring-1 ring-[#8eb4d4]">
                  <div className="min-w-0 text-sm">
                    <p className="truncate font-bold text-[#10233d]">{name}</p>
                    <p className="text-xs font-medium text-[#4e5d6e]" dir="ltr">{phone}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditInfo(true)}
                    className="shrink-0 rounded-xl bg-white px-3 py-1.5 text-xs font-bold text-[#123a66] ring-1 ring-[#8eb4d4]"
                  >
                    تعديل
                  </button>
                </div>
              ) : (
                <div className="grid gap-2.5 rounded-2xl bg-[#f4f8fc] p-3 text-[#10233d] ring-1 ring-[#8eb4d4]">
                  <Field label={t("req.name")} value={name} onChange={setName} placeholder="اسمك الكامل" />
                  <Field label={t("req.phone")} value={phone} onChange={setPhone} placeholder="07xxxxxxxxx" inputMode="tel" />
                </div>
              )}

              {booking && (
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => setWay("captain")} className={way === "captain" ? "h-10 rounded-xl bg-[#146c36] text-xs font-bold text-white" : "h-10 rounded-xl bg-white text-xs font-bold text-ink ring-1 ring-line"}>
                    يجيك الكابتن للبيت
                  </button>
                  <button type="button" onClick={() => setWay("shop")} className={way === "shop" ? "h-10 rounded-xl bg-[#123a66] text-xs font-bold text-white" : "h-10 rounded-xl bg-white text-xs font-bold text-ink ring-1 ring-line"}>
                    تروح لمحل الكابتن
                  </button>
                </div>
              )}

              {isGeneralWorker && <GeneralWorkerPanel onQuoteChange={handleWorkerQuote} />}

              {isPassenger ? (
                <PassengerFarePanel
                  tradeId={trade.id}
                  cityId={cityId}
                  gpsPoint={here}
                  homePin={homePin}
                  onLocateGps={async () => {
                    const pt = await useApp.getState().locate(true);
                    if (pt) useApp.getState().setHomePin(pt, "بيتي");
                    return pt;
                  }}
                  onTripChange={handlePassengerTrip}
                />
              ) : way === "shop" ? (
                <p className="rounded-xl bg-[#123a66]/10 px-3 py-2 text-xs font-bold text-[#123a66] ring-1 ring-[#123a66]/20">
                  الوجهة: موقع / محل الكابتن ✓ (سيصلك المسار عبر ويز بعد الموافقة)
                </p>
              ) : (
                <section className="rounded-2xl bg-[#f4f8fc] p-2.5 text-[#10233d] ring-1 ring-[#8eb4d4]">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#10233d]">موقعك لوصول الكابتن</p>
                    <span className="text-[11px] font-bold text-[#146c36]">
                      {homePin || here ? "✓ جاهز" : "تلقائي بالمحافظة"}
                    </span>
                  </div>
                  <div className="mt-1.5 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={savingHome}
                      onClick={async () => {
                        setPinMode("home");
                        setSavingHome(true);
                        setError("");
                        const point = await useApp.getState().locate(true);
                        setSavingHome(false);
                        if (point) useApp.getState().setHomePin(point, "بيتي");
                      }}
                      className={cn(
                        "flex h-9 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold transition",
                        pinMode === "home" ? "bg-[#146c36] text-white" : "bg-white text-ink ring-1 ring-line",
                      )}
                    >
                      <Map className="size-3.5 shrink-0" />
                      <span>{savingHome ? "يتحدد…" : "موقعي الحالي"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenChange(false);
                        void navigate({ to: "/sub" });
                      }}
                      className="flex h-9 items-center justify-center gap-1.5 rounded-xl bg-white px-2 text-xs font-bold text-ink ring-1 ring-line"
                    >
                      <MapPinned className="size-3.5 shrink-0 text-[#123a66]" />
                      <span>مكان آخر بالخريطة</span>
                    </button>
                  </div>
                </section>
              )}

              <div className="grid gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold">
                    {isPassenger
                      ? "خيارات الكروة الخوارزمية"
                      : isGeneralWorker && workerQuote
                        ? `الأجر المقترح (${workerQuote.modeLabel} · ${workerQuote.workersLabel})`
                        : "السعر المقترح"}
                  </span>
                  <span className="text-[11px] text-stone">
                    {passengerTrip
                      ? `المحسوبة ${iqd(passengerTrip.fare.recommended)}`
                      : workerQuote
                        ? `المقترح ${iqd(workerQuote.recommended)}`
                        : `المتوسط ${iqd(basePrice)}`}
                  </span>
                </div>
                {passengerPresets || workerPresets ? (
                  <div className="grid grid-cols-3 gap-2">
                    {(passengerPresets ?? workerPresets ?? []).map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setError("");
                          setPrice(String(preset.amount));
                        }}
                        className={cn(
                          "flex flex-col items-center justify-center rounded-xl py-1.5 text-xs font-bold transition",
                          Number(price) === preset.amount ? "bg-[#146c36] text-white" : "bg-[#e7f1fa] text-[#10233d] ring-1 ring-[#8eb4d4]",
                        )}
                      >
                        <span className="text-[10px] opacity-85">{preset.label}</span>
                        <span className="tabular-nums">{iqd(preset.amount)}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    {pricePresets.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setError("");
                          setPrice(String(preset));
                        }}
                        className={cn(
                          "h-9 rounded-xl text-xs font-bold transition",
                          Number(price) === preset ? "bg-[#146c36] text-white" : "bg-[#e7f1fa] text-[#10233d] ring-1 ring-[#8eb4d4]",
                        )}
                      >
                        {iqd(preset)}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <input
                value={note}
                onChange={(e) => {
                  setError("");
                  setNote(e.target.value);
                }}
                placeholder={`وصف سريع للمشكلة (اختياري · مثلاً: ${trade.name})`}
                className="h-11 rounded-xl bg-[#e7f1fa] px-3 text-sm font-normal text-ink outline-none"
              />

              <button
                type="button"
                onClick={() => setMore((v) => !v)}
                className="flex items-center justify-between rounded-xl bg-sand/70 px-3 py-2 text-xs font-bold text-[#123a66]"
              >
                <span>{more ? "إخفاء الخيارات الإضافية" : "خيارات إضافية (الوقت · تفاصيل سريعة · مبلغ مخصص)"}</span>
                <span>{more ? "▲" : "▼"}</span>
              </button>

              {more && (
                <div className="grid gap-2.5 rounded-2xl bg-[#f4f8fc] p-3 text-[#10233d] ring-1 ring-[#8eb4d4]">
                  <div>
                    <p className="mb-1 text-xs font-bold">متى تريد الكابتن؟</p>
                    <div className="grid grid-cols-3 gap-2">
                      {WHEN_OPTIONS.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setWhen(item.id)}
                          className={cn(
                            "h-9 rounded-xl text-xs font-bold transition",
                            when === item.id ? "bg-[#123a66] text-white" : "bg-white text-[#10233d] ring-1 ring-[#8eb4d4]",
                          )}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <input
                    inputMode="numeric"
                    value={price}
                    onChange={(event) => {
                      setError("");
                      setPrice(event.target.value.replace(/[^\d]/g, "").slice(0, 6));
                    }}
                    placeholder={`مبلغ آخر بالدينار (مثلاً ${basePrice})`}
                    className="h-10 rounded-xl bg-white px-3 text-sm font-semibold text-ink outline-none ring-1 ring-[#8eb4d4]"
                  />

                  {briefsFor(trade.id, trade.skills).slice(0, 2).map((item) => (
                    <div key={item.id} id={`ask-${item.id}`} className="grid gap-1">
                      <span className="text-[11px] font-bold text-[#10233d]">{item.ask}</span>
                      <div className="flex flex-wrap gap-1.5">
                        {item.options.map((option) => {
                          const on = picks[item.id] === option;
                          return (
                            <button
                              key={option}
                              type="button"
                              onClick={() => {
                                setError("");
                                setPicks((prev) => ({ ...prev, [item.id]: option }));
                              }}
                              className={on ? "h-8 rounded-lg bg-[#146c36] px-2.5 text-xs font-bold text-white" : "h-8 rounded-lg bg-white px-2.5 text-xs font-semibold text-ink ring-1 ring-[#8eb4d4]"}
                            >
                              {option}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}

                  {way !== "shop" && (
                    !forOther ? (
                      <button type="button" onClick={() => setForOther(true)} className="text-start text-xs font-bold text-[#123a66]">
                        + الطلب لشخص ثاني (أهلك / صديقك)
                      </button>
                    ) : (
                      <div className="grid gap-2 border-t border-line pt-2">
                        <input value={hostName} onChange={(e) => setHostName(e.target.value.slice(0, 80))} placeholder="اسم المستلم (مثلاً: أبو علي)" className="h-10 rounded-xl bg-white px-3 text-xs font-normal text-ink outline-none ring-1 ring-[#8eb4d4]" />
                        <input inputMode="tel" value={hostPhone} onChange={(e) => setHostPhone(e.target.value.replace(/[^\d]/g, "").slice(0, 11))} placeholder="رقم المستلم (اختياري)" className="h-10 rounded-xl bg-white px-3 text-xs font-normal text-ink outline-none ring-1 ring-[#8eb4d4]" dir="ltr" />
                      </div>
                    )
                  )}
                </div>
              )}

              <div className="sticky bottom-0 -mx-5 border-t border-line/60 bg-paper px-5 pb-1 pt-2.5">
                <FormAlert text={error} />
                <button type="submit" className="harfaa-tap h-13 w-full rounded-2xl bg-copper text-base font-bold text-on-copper shadow-sm">
                  إرسال الطلب الآن
                </button>
              </div>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Wait({ live, foundName, tradeId, fromSub }: { live: JobRequest | undefined; foundName: string; tradeId: string; fromSub: boolean }) {
  const breakDeal = useApp((s) => s.breakDeal);
  const navigate = useNavigate();
  const quote = live?.quote ?? null;
  const stage = live?.stage;
  const refused = live?.status === "declined" || live?.status === "cancelled";
  const finished = live?.status === "done";
  const riding = !refused && !finished && ((stage === "work" && (live?.workAt ?? 0) > 0) || live?.status === "working");
  const coming = !refused && !finished && !riding && (stage === "go" || stage === "arrived" || stage === "ask" || stage === "pay");
  const choosing = !riding && !coming && !refused && stage === "offer" && quote != null;
  const place = live?.lat != null && live.lng != null ? { lat: live.lat, lng: live.lng } : cityPoint(live?.cityId || "baghdad");
  const t = useT();
  const searching = !refused && !finished && !riding && !coming && !choosing && live?.status !== "accepted";
  const trade = tradeById(live?.tradeId || tradeId);
  const car = rigParts(live?.rig);
  if (finished) {
    return (
      <div className="harfaa-fade-up text-center">
        <p className="rounded-3xl bg-[#146c36] p-4 font-semibold text-white">تم العمل بنجاح. معلومات الطلب انحذفت.</p>
        {live?.earned != null && live.earned > 0 ? (
          <p className="due-flash mt-3 rounded-2xl px-3 py-2.5 text-lg font-bold tabular-nums">المستحق عليك: {iqd(live.earned)}</p>
        ) : quote != null && quote > 0 ? (
          <p className="due-flash mt-3 rounded-2xl px-3 py-2.5 text-lg font-bold tabular-nums">المستحق عليك: {iqd(quote)}</p>
        ) : null}
        {live && !live.customerRating && (
          <RateCaptain requestId={live.id} name={live.makerName || foundName} title={trade?.group === "سائقو حافلات وسيارات" ? "تقييم السائق" : "تقييم الكابتن"} />
        )}
        {live?.customerRating ? (
          <p className="harfaa-chip-in mt-3 text-sm font-bold">
            تقييمك {trade?.group === "سائقو حافلات وسيارات" ? "للسائق" : "للكابتن"}: {"★".repeat(live.customerRating)} والمكافأة نزلت للطرفين.
          </p>
        ) : null}
        <div className="mt-5 grid gap-2">
          {live?.customerRating ? (
            <button type="button" onClick={() => void navigate({ to: "/" })} className="harfaa-tap inline-flex h-12 items-center justify-center rounded-xl bg-[#10233d] font-bold text-white">
              العودة للرئيسية
            </button>
          ) : (
            <Dialog.Close className="harfaa-tap inline-flex h-12 items-center justify-center rounded-xl bg-[#146c36] font-bold text-white">تم</Dialog.Close>
          )}
          {live && (
            <Dispute id={live.id} role="customer" status={live.status || "done"} by={live.disputeBy} reason={live.disputeReason} state={live.disputeState} startLabel="عندي مشكلة" />
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="text-center">
      {live && isTimedTrade(live.tradeId || tradeId, live.byTime) && (
        <div className="mb-3 text-start">
          <TimedTradeBadge />
        </div>
      )}
      {live && searching && <CustomerMatch orderId={live.id} createdAt={live.createdAt} status={live.status} />}
      {searching ? null : choosing && quote != null && live ? (
        <PricePick orderId={live.id} quote={quote} bids={live.bids} offer={live.offer} onCancel={() => breakDeal(live.id)} />
      ) : (coming || riding) && live ? (
        <Ride
          name={live.makerName || foundName}
          car={car}
          quote={quote ?? 0}
          unit={billUnit(trade?.unit ?? "", live.byTime)}
          startedAt={live.workAt}
          pausedMs={live.pausedMs ?? 0}
          pausedAt={live.pausedAt ?? 0}
          cityId={live.cityId}
          phone={live.makerPhone}
          jobId={live.id}
          place={place}
          captain={live.captainLat != null && live.captainLng != null ? { lat: live.captainLat, lng: live.captainLng } : null}
          status={live.status}
          stage={live.stage}
          tradeId={live.tradeId}
          meet={live.meet}
          entry={live.entry}
          closing={live.closing}
          customerEnd={live.customerEnd}
          life={live.life}
          syncedAt={live.serverAt || live.syncedAt}
          onCancel={() => breakDeal(live.id)}
        />
      ) : (
        <div>
          <p className="flex h-14 items-center justify-center rounded-xl bg-copper text-base font-bold text-on-copper">
            {refused ? (live?.status === "cancelled" ? "لم يتم الاتفاق" : t("req.refused")) : t("req.searching")}
          </p>
          {!searching && (
            <p className="mt-3 text-sm text-stone">
              {refused ? "لم يتم الاتفاق، ولم يُخصم مبلغ." : live?.status === "accepted" ? `الكابتن ${foundName} وافق. بانتظار المبلغ.` : `يصل التنبيه إلى ${foundName}.`}
            </p>
          )}
          {refused && <Dialog.Close className="mt-4 inline-flex h-12 w-full items-center justify-center rounded-xl bg-[#146c36] font-bold text-white">تم</Dialog.Close>}
        </div>
      )}
    </div>
  );
}

function PricePick({
  orderId,
  quote,
  bids,
  offer,
  onCancel,
}: {
  orderId: string;
  quote: number;
  bids?: JobRequest["bids"];
  offer?: number;
  onCancel: () => void;
}) {
  const lastBid = bids?.[bids.length - 1];
  const customerWaiting = lastBid?.by === "customer" && lastBid.kind === "counter";
  const [counterOpen, setCounterOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send(action: "accept" | "rebid", next = 0) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const row = await settlePrice({
        data: {
          orderId,
          offerId: "",
          action,
          amount: action === "accept" ? quote : next,
          deviceKey: deviceKey(),
        },
      });
      const cust = row && typeof row === "object" && "captain" in row ? row : null;
      useApp.setState((state) => ({
        requests: state.requests.map((item) =>
          item.id === orderId
            ? {
                ...item,
                status: "accepted",
                stage: cust?.stage === "ask" ? "ask" : "offer",
                quote: cust?.quote ?? (action === "accept" ? quote : next),
                bids: cust?.bids ?? item.bids,
                makerName: cust?.captain?.name ?? item.makerName,
                makerPhone: cust?.captain?.phone ?? item.makerPhone,
                makerPhoto: cust?.captain?.photo ?? item.makerPhoto,
              }
            : item,
        ),
      }));
      setCounterOpen(false);
      setAmount("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر إرسال الرد.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-2 text-start">
      {(offer ?? 0) > 0 && (
        <p className="inline-flex items-center gap-2 rounded-full bg-[#f0c014] px-2 py-1 text-xs font-bold text-[#1c1712]">
          <AppMark captain className="size-7 rounded-lg ring-2 ring-[#1c1712]" />
          الكابتن الذهبي · خصم {offer}٪
        </p>
      )}
      {customerWaiting ? (
        <p className="rounded-xl bg-[#123a66] px-3 py-3 text-sm font-bold text-white">
          اقترحت على الكابتن {iqd(quote)} · بانتظار موافقته
        </p>
      ) : (
        <p className="due-flash rounded-xl px-3 py-2.5 text-sm font-bold">
          الكابتن يقترح: {iqd(quote)}
        </p>
      )}
      {error && <p className="text-xs font-bold text-[#9f1d1d]">{error}</p>}
      {!customerWaiting && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void send("accept")}
          className="h-12 rounded-xl bg-[#146c36] font-bold text-white disabled:opacity-50"
        >
          {busy ? "جارِ التأكيد..." : `موافق على ${iqd(quote)}`}
        </button>
      )}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => setCounterOpen((v) => !v)}
          className="h-11 rounded-xl bg-[#123a66] text-xs font-bold text-white disabled:opacity-50"
        >
          {customerWaiting ? "تعديل اقتراحي" : "أقترح سعراً آخر"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          className="h-11 rounded-xl bg-[#9f1d1d]/10 text-xs font-bold text-[#9f1d1d] ring-1 ring-[#9f1d1d]/25 disabled:opacity-50"
        >
          إلغاء الطلب
        </button>
      </div>
      {counterOpen && (
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <input
            inputMode="numeric"
            value={amount}
            onChange={(event) => setAmount(event.target.value.replace(/[^\d]/g, "").slice(0, 6))}
            placeholder="مبلغك بالدينار"
            className="h-11 rounded-xl bg-sand px-3 text-sm font-semibold outline-none ring-1 ring-line"
          />
          <button
            type="button"
            disabled={busy || Number(amount) < 1000}
            onClick={() => void send("rebid", Number(amount))}
            className="h-11 rounded-xl bg-copper px-4 text-sm font-bold text-on-copper disabled:opacity-50"
          >
            إرسال
          </button>
        </div>
      )}
    </div>
  );
}

function Ride({
  name,
  car,
  quote,
  unit,
  startedAt,
  pausedMs,
  pausedAt,
  cityId,
  phone,
  jobId,
  place,
  captain,
  status,
  stage,
  tradeId,
  meet,
  entry,
  closing,
  customerEnd,
  life,
  syncedAt,
  onCancel,
}: {
  name: string;
  car: { car: string; color: string; plate: string };
  quote: number;
  unit: string;
  startedAt?: number;
  pausedMs: number;
  pausedAt?: number | null;
  cityId: string;
  phone?: string | null;
  jobId: string;
  place: { lat: number; lng: number };
  captain: { lat: number; lng: number } | null;
  status?: string;
  stage?: string;
  tradeId?: string;
  meet?: MeetWay;
  entry?: boolean;
  closing?: boolean;
  customerEnd?: boolean;
  life?: string;
  syncedAt?: number;
  onCancel: () => void;
}) {
  const isShop = shopVisit(tradeId ?? "", meet);
  const showArriveConfirm = !passengerTrade(tradeId) && !isShop && stage === "arrived" && !startedAt && !entry;
  const shopDest = captain ?? place;
  return (
    <div className="grid gap-3">
      <LiveTrack tradeId={tradeId} status={status} stage={stage} captain={captain} place={place} updatedAt={syncedAt} />
      {isShop && (stage === "go" || (stage === "arrived" && !startedAt)) && (
        <ReverseCustomerArrivalCard orderId={jobId} stage={stage} workAt={startedAt} />
      )}
      {showArriveConfirm && (
        <div className="grid gap-2">
          <p className="rounded-2xl bg-[#146c36] px-3 py-3 text-sm font-bold text-white">لقد وصل الكابتن إلى موقعك</p>
          <button type="button" onClick={() => useApp.getState().allowEntry(jobId)} className="h-12 rounded-xl bg-white text-sm font-bold text-[#146c36] ring-1 ring-[#146c36]">
            أؤكد وصول الكابتن
          </button>
        </div>
      )}
      {closing && status !== "done" && !customerEnd && (
        <div className="grid gap-2">
          <p className="text-center text-sm font-bold">هل تم إنجاز الخدمة؟</p>
          <button type="button" onClick={() => useApp.getState().agreeEnd(jobId)} className="h-12 rounded-xl bg-[#146c36] text-sm font-bold text-white">
            نعم، تم إنجاز العمل
          </button>
          <button type="button" onClick={() => useApp.getState().keepWorking(jobId)} className="h-12 rounded-xl bg-white text-sm font-bold text-ink ring-1 ring-line">
            لا، العمل لم يكتمل
          </button>
        </div>
      )}
      {life === "REVIEW" && status !== "done" && (
        <p className="rounded-2xl bg-[#fff4e5] px-3 py-3 text-sm font-bold text-[#1c1712]">الطلب يحتاج إلى معالجة. الخدمة ليست مكتملة.</p>
      )}
      {distanceFareTrade(tradeId) ? (
        <div className="rounded-2xl bg-[#10233d] px-4 py-3 text-white">
          <p className="work-flash mb-2 rounded-xl px-3 py-1.5 text-center text-sm font-bold">
            {tradeId === "kia-cargo" ? "جارٍ النقل بكيا حمل" : tradeId && deliveryTrade(tradeId) ? "جارٍ التوصيل" : "جار توصيل الزبون"}
          </p>
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-white/75">الكروة المتفق عليها</p>
            <p className="due-flash inline-block rounded-xl px-3 py-1 text-xl font-bold tabular-nums">{iqd(quote)}</p>
          </div>
          <p className="mt-2 text-xs text-white/80">الكروة ثابتة حسب المسافة والخوارزمية — لا تتغير مع الوقت.</p>
        </div>
      ) : (timedBill(unit, true) && startedAt) ? (
        <WorkMeter banner="وقت العمل" startedAt={startedAt} quote={quote} unit={unit} pausedMs={pausedMs} pausedAt={pausedAt ?? 0} cityId={cityId} />
      ) : null}
      {!(isShop && (stage === "go" || (stage === "arrived" && !startedAt))) && (
        <a href={wazeNav(isShop ? shopDest : place)} target="_blank" rel="noreferrer" className="flex h-12 items-center justify-center rounded-xl bg-[#146c36] font-bold text-white">
          {isShop ? "التوجه إلى موقع الكابتن عبر ويز" : "الوجهة على ويز"}
        </a>
      )}
      <CaptainCard name={name} car={car} />
      {phone && telHref(phone) && (
        <a href={telHref(phone)} className="flex h-12 items-center justify-center rounded-xl bg-white font-bold text-[#146c36] ring-1 ring-[#146c36]">
          اتصال
        </a>
      )}
      {jobId ? <DealChat jobId={jobId} role="customer" compact lines={["أنا قادم", "لطفاً انتظرني", "عذراً لا أجدك"]} /> : null}
      <button type="button" onClick={onCancel} className="h-12 rounded-xl bg-[#9f1d1d] font-bold text-white">
        إلغاء
      </button>
    </div>
  );
}

function HelpDesk() {
  return (
    <div className="mb-3 grid gap-2 rounded-2xl bg-[#10233d] p-3 text-start text-white">
      <p className="text-sm font-bold">الدعم</p>
      <p className="text-xs leading-5 text-white/75">اسحب الشريط العلوي لتنزل الاستمارة وتستخدم هاتفك، ثم اسحبه للأعلى لتعيدها.</p>
      <a href={waHref(null, `مرحباً فريق إدارة حرفة. أحتاج مساعدة. إصدار ${APP_VERSION}`)} target="_blank" rel="noreferrer" className="flex h-11 items-center justify-center rounded-xl bg-[#1a4f86] text-sm font-bold">
        تواصل مع فريق إدارة حرفة
      </a>
      <a href="tel:911" className="flex h-11 items-center justify-center rounded-xl bg-[#9f1d1d] text-sm font-bold">
        طوارئ ٩١١
      </a>
    </div>
  );
}

function rigParts(rig?: string) {
  const parts = (rig ?? "").split(" · ").map((item) => item.trim()).filter(Boolean);
  const plateAt = parts.findIndex((item) => item.startsWith("لوحة"));
  const plate = plateAt >= 0 ? parts[plateAt].replace(/^لوحة\s*/, "") : "";
  const color = plateAt > 0 && !/^(19|20)\d{2}$/.test(parts[plateAt - 1]) ? parts[plateAt - 1] : "";
  const skip = new Set(["المالك", "سائق بعقد", color, plate ? `لوحة ${plate}` : ""]);
  const car = parts.filter((item) => !skip.has(item) && !item.startsWith("حمولة") && !item.startsWith("إجازة") && !item.startsWith("تأمين") && !/^(19|20)\d{2}$/.test(item)).join(" ");
  return { car, color, plate };
}

function CaptainCard({ name, car }: { name: string; car: { car: string; color: string; plate: string } }) {
  return (
    <div className="rounded-2xl bg-[#10233d] px-4 py-3 text-start text-white">
      <p className="text-xs text-white/70">الكابتن</p>
      <p className="text-lg font-bold">{name || "كابتن حرفة"}</p>
      <p className="mt-2 text-sm">السيارة: {car.car || "لم تُرسل بعد"}</p>
      <p className="text-sm">اللون: {car.color || "—"}</p>
      <p className="text-sm">اللوحة: {car.plate || "—"}</p>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  inputMode?: "tel" | "text";
}) {
  return (
    <label className="grid gap-1.5 text-sm font-medium">
      {label}
      <input
        value={value}
        inputMode={inputMode}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-12 rounded-xl bg-[#e7f1fa] px-3 font-normal text-[#10233d] outline-none placeholder:text-[#3e5670]"
      />
    </label>
  );
}
