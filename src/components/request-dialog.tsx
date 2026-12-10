import * as Dialog from "@radix-ui/react-dialog";
import { DealChat } from "@/components/deal-chat";
import { RateCaptain } from "@/components/rate-captain";
import { Dispute } from "@/components/dispute";
import { GateExit } from "@/components/exit-mark";
import { useNavigate } from "@tanstack/react-router";
import { Check, ChevronLeft, ChevronRight, Map, MapPinned, Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { briefsFor, briefText } from "@/data/briefs";
import { cityPoint, makerById, tradeById } from "@/data/catalog";
import { FormAlert } from "@/components/form-alert";
import { CaptainMap } from "@/components/captain-map";
import { cn } from "@/lib/cn";
import { wazeNav } from "@/lib/geo";
import { telHref } from "@/lib/phone";
import { customerVisits, meetLabel, shopVisit, type MeetWay } from "@/lib/visit";
import { AppMark } from "@/lib/brand";
import { WorkMeter } from "@/components/work-meter";
import { iqd, billUnit, timedBill } from "@/lib/format";
import { deliveryTrade, distanceFareTrade, passengerTrade } from "@/lib/order-status";
import { WHEN_OPTIONS, useApp, type JobRequest, type WhenId } from "@/lib/store";
import { APP_VERSION } from "@/lib/app-admin";
import { playSuccess, primeAudio } from "@/lib/chime";
import { buildNewOrderFx, emitOrderFx } from "@/lib/order-fx";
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
import { calculateServicePriceOptions } from "@/lib/service-pricing";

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
  const [step, setStep] = useState<1 | 2>(1);
  const [priceTouched, setPriceTouched] = useState(false);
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
    setWay(booking ? (meet ?? "captain") : null);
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
    const effectiveSubMeet = booking ? (meet ?? "captain") : undefined;
    const customSubNote = subNote.trim();
    const subMeetPrefix = effectiveSubMeet === "shop" ? "طلب فرعي (مجيء الزبون إلى المحل)" : "طلب فرعي";
    const noteText = customSubNote
      ? `${subMeetPrefix} · ${tradeById(tradeId)?.name ?? "حرفة"} · ${customSubNote}`.slice(0, 500)
      : effectiveSubMeet === "shop"
        ? `${subMeetPrefix} · ${tradeById(tradeId)?.name ?? "حرفة"} · الزبون يتجه إلى المحل`
        : `${subMeetPrefix} · ${tradeById(tradeId)?.name ?? "حرفة"} على الدبوس`;
    const defaultPrice = Math.max(1000, Math.round(((tradeById(tradeId)?.base ?? 10000)) / 1000) * 1000);
    setName(state.customerName);
    setPhone(state.phone);
    setEditInfo(!hasSavedIdentity);
    setForOther(Boolean(receiverName.trim() || receiverPhone.trim()));
    setMore(false);
    setStep(1);
    setPriceTouched(false);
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
      const key = `${tradeId}:${makerId ?? ""}:${effectiveSubMeet ?? ""}`;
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
        meet: effectiveSubMeet,
        pin: pin ?? undefined,
        remote: true,
        receiverName: receiverName.trim(),
        receiverPhone: receiverPhone.replace(/\s/g, ""),
        quote: tradeById(tradeId)?.base ?? 5000,
      });
      setRequestId(id);
      setFoundName(makerName || makerById(makerId ?? "")?.name || "");
      void primeAudio();
      emitOrderFx(
        buildNewOrderFx({
          orderId: id,
          tradeName: tradeById(tradeId)?.name,
          isSubOrder: true,
          role: "customer",
          quote: tradeById(tradeId)?.base ?? 5000,
        }),
      );
      setSent(true);
      armPush(cleanPhone);
      return;
    }
    setSent(false);
    setRequestId(null);
    setFoundName("");
    if (!state.here && !state.homePin) void state.locate();
  }, [open, tradeId, makerId, fromSub, meet, booking, addRequest, makerName, receiverName, receiverPhone, subNote]);

  const homePin = useApp((s) => s.homePin);
  const here = useApp((s) => s.here);
  const [savingHome, setSavingHome] = useState(false);

  if (!trade) return null;

  const basePrice = Math.max(1000, Math.round((trade.base || 10000) / 1000) * 1000);
  const tradeBriefs = briefsFor(trade.id, trade.skills);
  const serviceEstimate = calculateServicePriceOptions({
    basePrice,
    picks,
    when,
    urgent,
  });
  const passengerPresets =
    isPassenger && passengerTrip
      ? [
          { id: "eco", label: "اقتصادي", hint: "أقل كروة", amount: passengerTrip.fare.eco },
          { id: "recommended", label: "الخوارزمية ✓", hint: "الأقرب للموافقة", amount: passengerTrip.fare.recommended },
          { id: "priority", label: "أولوية", hint: "قبول أسرع", amount: passengerTrip.fare.priority },
        ]
      : null;
  const workerPresets =
    isGeneralWorker && workerQuote
      ? workerQuote.presets.map((item, idx) => ({
          id: idx === 0 ? "eco" : idx === 1 ? "recommended" : "priority",
          label: item.label,
          hint: idx === 0 ? "بداية تفاوض" : idx === 1 ? "الأقرب للموافقة" : "قبول أسرع",
          amount: item.amount,
        }))
      : null;
  const activePresets = passengerPresets ?? workerPresets ?? serviceEstimate.presets;
  const activeRecommended = passengerTrip?.fare.recommended ?? workerQuote?.recommended ?? serviceEstimate.recommended;
  const pickedEntries = tradeBriefs
    .filter((item) => picks[item.id])
    .map((item) => ({ id: item.id, label: item.ask, value: picks[item.id] }));
  const primaryBrief = tradeBriefs[0];
  const hasPrimaryDetail =
    isPassenger ||
    isGeneralWorker ||
    !primaryBrief ||
    Boolean(picks[primaryBrief.id]) ||
    note.trim().length >= 3;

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

  function validateStepOne() {
    const customerName = name.trim();
    const cleanPhone = phone.replace(/\s/g, "");
    if (customerName.length < 2) {
      setEditInfo(true);
      setError("اكتب اسمك حتى يعرّفك الحرفي.");
      return false;
    }
    if (!/^07\d{9}$/.test(cleanPhone)) {
      setEditInfo(true);
      setError("رقم الهاتف عراقي من 11 خانة ويبدأ بـ 07.");
      return false;
    }
    const hostTel = (fromSub ? receiverPhone : hostPhone).replace(/\s/g, "");
    if (hostTel && !/^07\d{9}$/.test(hostTel)) {
      setForOther(true);
      setMore(true);
      setError("هاتف المستلم عراقي من 11 خانة ويبدأ بـ 07، أو اتركه فارغاً.");
      return false;
    }
    if (!hasPrimaryDetail && primaryBrief) {
      setError(`اختر «${primaryBrief.ask}» أو اكتب وصفاً قصيراً حتى يفهم الكابتن طلبك.`);
      document.getElementById(`ask-${primaryBrief.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return false;
    }
    return true;
  }

  function goToPriceStep() {
    setError("");
    if (!validateStepOne()) return;
    if (!isPassenger && !isGeneralWorker && !priceTouched) {
      setPrice(String(serviceEstimate.recommended));
    }
    setStep(2);
  }

  function nudgePrice(delta: number) {
    setError("");
    setPriceTouched(true);
    const current = Math.round(Number(price) || activeRecommended);
    const next = Math.max(1000, current + delta);
    setPrice(String(next));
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
    const ask = Math.round(Number(price) || activeRecommended);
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
    if (!fromSub && step === 1) {
      goToPriceStep();
      return;
    }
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
    const sentId = useApp.getState().requests[0]?.id;
    const fxEmitted = emitOrderFx(
      buildNewOrderFx({
        orderId: sentId,
        tradeName: trade?.name,
        isSubOrder: fromSub,
        role: "customer",
        quote: input.ask,
      }),
    );
    if (!fxEmitted) playSuccess();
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
                {trade.name} · {way === "shop" ? "الوجهة موقع / محل الكابتن (المسار المعكوس)" : fromSub ? "الوجهة دبوس كرة القدم المحدد على الخريطة" : "الوجهة موقع هاتفك"}، والربط برقمك حتى التقييم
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
              {booking && (
                <div className="grid gap-1.5 rounded-2xl bg-[#f4f8fc] p-2.5 text-[#10233d] ring-1 ring-[#8eb4d4]">
                  <p className="text-xs font-bold text-[#10233d]">طريقة اللقاء (من يتجه لمن؟)</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setWay("captain")}
                      className={way !== "shop" ? "harfaa-tap h-11 rounded-xl bg-[#146c36] text-xs font-bold text-white" : "harfaa-tap h-11 rounded-xl bg-white text-xs font-bold text-ink ring-1 ring-line"}
                    >
                      مجيء الكابتن للموقع
                    </button>
                    <button
                      type="button"
                      onClick={() => setWay("shop")}
                      className={way === "shop" ? "harfaa-tap h-11 rounded-xl bg-[#123a66] text-xs font-bold text-white" : "harfaa-tap h-11 rounded-xl bg-white text-xs font-bold text-ink ring-1 ring-line"}
                    >
                      مجيء الزبون إلى المحل
                    </button>
                  </div>
                </div>
              )}
              <Field label={t("req.name")} value={name} onChange={setName} placeholder="اسمك" />
              <Field label={t("req.phone")} value={phone} onChange={setPhone} placeholder="07xxxxxxxxx" inputMode="tel" />
              <FormAlert text={error} />
              <button type="submit" className="h-14 rounded-2xl bg-copper text-base font-bold text-on-copper">أرسل الطلب</button>
            </form>
          ) : (
            <form onSubmit={submit} className="grid gap-3">
              <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[#f4f8fc] p-1 ring-1 ring-[#8eb4d4]/70">
                <button
                  type="button"
                  onClick={() => {
                    setError("");
                    setStep(1);
                  }}
                  className={cn(
                    "harfaa-tap flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold transition-colors",
                    step === 1 ? "bg-[#10233d] text-white shadow-xs" : "text-[#4e5d6e] hover:text-[#10233d]",
                  )}
                >
                  <span
                    className={cn(
                      "grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-extrabold",
                      step === 1 ? "bg-[#f0c014] text-[#10233d]" : "bg-[#146c36] text-white",
                    )}
                  >
                    {step === 2 ? <Check className="size-3" strokeWidth={3} /> : "١"}
                  </span>
                  <span className="truncate">تفاصيل الخدمة</span>
                </button>
                <button
                  type="button"
                  onClick={goToPriceStep}
                  className={cn(
                    "harfaa-tap flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold transition-colors",
                    step === 2 ? "bg-[#146c36] text-white shadow-xs" : "text-[#4e5d6e] hover:text-[#10233d]",
                  )}
                >
                  <span
                    className={cn(
                      "grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-extrabold",
                      step === 2 ? "bg-white text-[#146c36]" : "bg-[#10233d]/10 text-[#10233d]",
                    )}
                  >
                    ٢
                  </span>
                  <span className="truncate">خيارات السعر</span>
                </button>
              </div>

              {step === 1 ? (
                <div className="harfaa-fade-up grid gap-3">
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
                        className="harfaa-tap shrink-0 rounded-xl bg-white px-3 py-1.5 text-xs font-bold text-[#123a66] ring-1 ring-[#8eb4d4]"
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
                    <section className="rounded-2xl bg-[#f4f8fc] p-2.5 text-[#10233d] ring-1 ring-[#8eb4d4]">
                      <p className="text-xs font-bold text-[#10233d]">طريقة اللقاء (من يتجه لمن؟)</p>
                      <div className="mt-1.5 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setWay("captain")}
                          className={
                            way !== "shop"
                              ? "harfaa-tap flex min-h-12 flex-col items-center justify-center rounded-xl bg-[#146c36] px-2 py-1.5 text-center text-white shadow-xs"
                              : "harfaa-tap flex min-h-12 flex-col items-center justify-center rounded-xl bg-white px-2 py-1.5 text-center text-[#10233d] ring-1 ring-line"
                          }
                        >
                          <span className="text-xs font-bold">مجيء الكابتن إليك</span>
                          <span className={way !== "shop" ? "text-[10px] text-white/85" : "text-[10px] text-[#4e5d6e]"}>
                            يجيك الكابتن للبيت / الموقع
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setWay("shop")}
                          className={
                            way === "shop"
                              ? "harfaa-tap flex min-h-12 flex-col items-center justify-center rounded-xl bg-[#123a66] px-2 py-1.5 text-center text-white shadow-xs"
                              : "harfaa-tap flex min-h-12 flex-col items-center justify-center rounded-xl bg-white px-2 py-1.5 text-center text-[#10233d] ring-1 ring-line"
                          }
                        >
                          <span className="text-xs font-bold">مجيء الزبون إلى المحل</span>
                          <span className={way === "shop" ? "text-[10px] text-white/85" : "text-[10px] text-[#4e5d6e]"}>
                            المسار المعكوس · تروح لمحله
                          </span>
                        </button>
                      </div>
                    </section>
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
                            "harfaa-tap flex h-10 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold transition",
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
                          className="harfaa-tap flex h-10 items-center justify-center gap-1.5 rounded-xl bg-white px-2 text-xs font-bold text-ink ring-1 ring-line"
                        >
                          <MapPinned className="size-3.5 shrink-0 text-[#123a66]" />
                          <span>مكان آخر بالخريطة</span>
                        </button>
                      </div>
                    </section>
                  )}

                  {tradeBriefs.length > 0 && (
                    <section className="rounded-2xl bg-[#f4f8fc] p-3.5 text-[#10233d] ring-1 ring-[#8eb4d4]">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="text-sm font-bold text-[#10233d]">تفاصيل الخدمة التي يحتاج فهمها الكابتن</h3>
                        <span className="shrink-0 text-[11px] font-semibold text-[#4e5d6e] tabular-nums">
                          {pickedEntries.length} / {tradeBriefs.length}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[#4e5d6e]">
                        اختر ما يناسب طلبك لتتحدد خيارات السعر بدقة ويوافق الكابتن أسرع.
                      </p>
                      <div className="mt-3 divide-y divide-[#8eb4d4]/30">
                        {tradeBriefs.map((item, idx) => {
                          const isPrimary = idx === 0 && !isPassenger && !isGeneralWorker;
                          return (
                            <div
                              key={item.id}
                              id={`ask-${item.id}`}
                              className={cn("grid gap-2", idx === 0 ? "pb-3" : "py-3 last:pb-0")}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-[#10233d]">{item.ask}</span>
                                {isPrimary && !picks[item.id] && (
                                  <span className="text-[11px] font-semibold text-[#9f1d1d]">أساسي</span>
                                )}
                                {picks[item.id] && (
                                  <span className="text-[11px] font-bold text-[#146c36]">✓ تم الاختيار</span>
                                )}
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {item.options.map((option) => {
                                  const on = picks[item.id] === option;
                                  return (
                                    <button
                                      key={option}
                                      type="button"
                                      onClick={() => {
                                        setError("");
                                        setPicks((prev) => {
                                          if (prev[item.id] === option && !isPrimary) {
                                            const next = { ...prev };
                                            delete next[item.id];
                                            return next;
                                          }
                                          return { ...prev, [item.id]: option };
                                        });
                                      }}
                                      className={cn(
                                        "harfaa-tap min-h-10 rounded-xl px-3 py-1.5 text-xs font-bold transition-colors",
                                        on
                                          ? "bg-[#146c36] text-white shadow-xs"
                                          : "bg-white text-[#10233d] ring-1 ring-[#8eb4d4]/80 hover:bg-[#e7f1fa]",
                                      )}
                                    >
                                      {option}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  <div className="grid gap-1.5">
                    <span className="text-xs font-bold text-[#10233d]">متى تريد الكابتن؟</span>
                    <div className="grid grid-cols-3 gap-2">
                      {WHEN_OPTIONS.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setWhen(item.id)}
                          className={cn(
                            "harfaa-tap h-10 rounded-xl text-xs font-bold transition",
                            when === item.id ? "bg-[#123a66] text-white" : "bg-[#f4f8fc] text-[#10233d] ring-1 ring-[#8eb4d4]",
                          )}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <input
                    value={note}
                    onChange={(e) => {
                      setError("");
                      setNote(e.target.value);
                    }}
                    placeholder={`توضيح إضافي للكابتن (اختياري · مثلاً: ${trade.name})`}
                    className="h-11 rounded-xl bg-[#e7f1fa] px-3 text-sm font-normal text-ink outline-none ring-1 ring-[#8eb4d4]/60 focus:ring-[#123a66]"
                  />

                  {way !== "shop" && (
                    <>
                      <button
                        type="button"
                        onClick={() => setMore((v) => !v)}
                        className="flex min-h-10 items-center justify-between rounded-xl bg-sand/70 px-3 py-2 text-xs font-bold text-[#123a66]"
                      >
                        <span>{more ? "إخفاء خيار الطلب لشخص آخر" : "الطلب لشخص ثاني (أهلك / صديقك)"}</span>
                        <span>{more ? "▲" : "▼"}</span>
                      </button>

                      {more && (
                        <div className="grid gap-2 rounded-2xl bg-[#f4f8fc] p-3 text-[#10233d] ring-1 ring-[#8eb4d4]">
                          {!forOther ? (
                            <button type="button" onClick={() => setForOther(true)} className="text-start text-xs font-bold text-[#123a66]">
                              + إضافة اسم ورقم المستلم
                            </button>
                          ) : (
                            <div className="grid gap-2">
                              <input value={hostName} onChange={(e) => setHostName(e.target.value.slice(0, 80))} placeholder="اسم المستلم (مثلاً: أبو علي)" className="h-10 rounded-xl bg-white px-3 text-xs font-normal text-ink outline-none ring-1 ring-[#8eb4d4]" />
                              <input inputMode="tel" value={hostPhone} onChange={(e) => setHostPhone(e.target.value.replace(/[^\d]/g, "").slice(0, 11))} placeholder="رقم المستلم (اختياري)" className="h-10 rounded-xl bg-white px-3 text-xs font-normal text-ink outline-none ring-1 ring-[#8eb4d4]" dir="ltr" />
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}

                  <div className="sticky bottom-0 -mx-5 border-t border-line/60 bg-paper px-5 pb-1 pt-2.5">
                    <FormAlert text={error} />
                    <button
                      type="button"
                      onClick={goToPriceStep}
                      className="harfaa-tap flex h-13 w-full items-center justify-between rounded-2xl bg-[#10233d] px-4 text-sm font-bold text-white shadow-sm"
                    >
                      <span>التالي: خيارات السعر للكابتن</span>
                      <span className="flex items-center gap-1 text-xs font-bold text-[#f0c014] tabular-nums">
                        <span>{iqd(activeRecommended)}</span>
                        <ChevronLeft className="size-4" />
                      </span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="harfaa-fade-up grid gap-3">
                  <section className="rounded-2xl bg-[#f4f8fc] p-3.5 text-[#10233d] ring-1 ring-[#8eb4d4]">
                    <div className="flex items-center justify-between gap-2 border-b border-[#8eb4d4]/40 pb-2">
                      <h3 className="text-xs font-bold text-[#10233d]">ملخص التفاصيل التي ستصل للكابتن</h3>
                      <button
                        type="button"
                        onClick={() => {
                          setError("");
                          setStep(1);
                        }}
                        className="harfaa-tap text-xs font-bold text-[#123a66] underline underline-offset-2"
                      >
                        تعديل التفاصيل
                      </button>
                    </div>
                    <dl className="mt-2.5 grid gap-1.5 text-xs">
                      {booking && way && (
                        <div className="flex items-baseline justify-between gap-2">
                          <dt className="text-[#4e5d6e]">طريقة اللقاء</dt>
                          <dd className="text-end font-bold text-[#123a66]">{meetLabel(way)}</dd>
                        </div>
                      )}
                      {isPassenger && passengerTrip && (
                        <div className="flex items-baseline justify-between gap-2">
                          <dt className="text-[#4e5d6e]">المسار</dt>
                          <dd className="text-end font-bold text-[#10233d]">
                            {passengerTrip.fromLabel} ← {passengerTrip.toLabel}
                          </dd>
                        </div>
                      )}
                      {isGeneralWorker && workerQuote && (
                        <div className="flex items-baseline justify-between gap-2">
                          <dt className="text-[#4e5d6e]">نظام العمل والعدد</dt>
                          <dd className="text-end font-bold text-[#10233d]">
                            {workerQuote.modeLabel} · {workerQuote.workersLabel}
                          </dd>
                        </div>
                      )}
                      {pickedEntries.map((entry) => (
                        <div key={entry.id} className="flex items-baseline justify-between gap-2">
                          <dt className="text-[#4e5d6e]">{entry.label}</dt>
                          <dd className="text-end font-bold text-[#10233d]">{entry.value}</dd>
                        </div>
                      ))}
                      <div className="flex items-baseline justify-between gap-2">
                        <dt className="text-[#4e5d6e]">الموعد</dt>
                        <dd className="text-end font-bold text-[#10233d]">
                          {WHEN_OPTIONS.find((item) => item.id === when)?.label ?? "اليوم"}
                        </dd>
                      </div>
                      {note.trim() && (
                        <div className="mt-1 border-t border-[#8eb4d4]/30 pt-1.5 text-[#10233d]">
                          <span className="text-[#4e5d6e]">ملاحظة: </span>
                          <span className="font-semibold">{note.trim()}</span>
                        </div>
                      )}
                    </dl>
                  </section>

                  <section className="grid gap-2.5 rounded-2xl bg-white p-3.5 text-[#10233d] ring-1 ring-line">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-sm font-bold text-[#10233d]">
                        {isPassenger
                          ? "خيارات الكروة ليوافق عليها الكابتن"
                          : isGeneralWorker && workerQuote
                            ? `خيارات الأجر (${workerQuote.modeLabel} · ${workerQuote.workersLabel})`
                            : "اختر السعر المناسب ليوافق عليه الكابتن"}
                      </h3>
                      <span className="shrink-0 text-xs font-bold text-[#146c36] tabular-nums">
                        المقترح {iqd(activeRecommended)}
                      </span>
                    </div>
                    {!isPassenger && !isGeneralWorker && (
                      <p className="text-xs leading-5 text-[#4e5d6e]">{serviceEstimate.reason}</p>
                    )}

                    <div className="grid grid-cols-3 gap-2">
                      {activePresets.map((preset) => {
                        const selected = Number(price) === preset.amount;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => {
                              setError("");
                              setPriceTouched(true);
                              setPrice(String(preset.amount));
                            }}
                            className={cn(
                              "harfaa-tap flex min-h-[4.5rem] flex-col items-center justify-center gap-0.5 rounded-2xl px-1.5 py-2 text-center transition-all",
                              selected
                                ? "bg-[#146c36] text-white shadow-sm ring-2 ring-[#146c36]/30"
                                : "bg-[#f4f8fc] text-[#10233d] ring-1 ring-[#8eb4d4] hover:bg-[#e7f1fa]",
                            )}
                          >
                            <span className="text-[11px] font-bold leading-tight">{preset.label}</span>
                            <span className="text-sm font-extrabold tabular-nums">{iqd(preset.amount)}</span>
                            <span className={cn("text-[10px] leading-tight", selected ? "text-white/85" : "text-[#4e5d6e]")}>
                              {preset.hint}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid gap-1.5 border-t border-line/60 pt-2.5">
                      <span className="text-xs font-bold text-[#4e5d6e]">أو عدّل السعر المقترح يدوياً</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          aria-label="إنقاص السعر"
                          onClick={() => nudgePrice(activeRecommended >= 10000 ? -5000 : -1000)}
                          className="harfaa-tap flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#f4f8fc] text-[#10233d] ring-1 ring-[#8eb4d4]"
                        >
                          <Minus className="size-4" />
                        </button>
                        <input
                          inputMode="numeric"
                          value={price}
                          onChange={(event) => {
                            setError("");
                            setPriceTouched(true);
                            setPrice(event.target.value.replace(/[^\d]/g, "").slice(0, 6));
                          }}
                          placeholder={`مبلغ بالدينار (مثلاً ${activeRecommended})`}
                          className="h-11 min-w-0 flex-1 rounded-xl bg-[#f4f8fc] px-3 text-center text-base font-extrabold text-[#10233d] tabular-nums outline-none ring-1 ring-[#8eb4d4] focus:ring-[#146c36]"
                        />
                        <button
                          type="button"
                          aria-label="زيادة السعر"
                          onClick={() => nudgePrice(activeRecommended >= 10000 ? 5000 : 1000)}
                          className="harfaa-tap flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#f4f8fc] text-[#10233d] ring-1 ring-[#8eb4d4]"
                        >
                          <Plus className="size-4" />
                        </button>
                      </div>
                    </div>

                    <p className="text-[11px] leading-5 text-[#4e5d6e]">
                      سيصل هذا السعر مع تفاصيل الخدمة مباشرة للكابتن للموافقة الفورية أو اقتراح سعر بديل.
                    </p>
                  </section>

                  <div className="sticky bottom-0 -mx-5 border-t border-line/60 bg-paper px-5 pb-1 pt-2.5">
                    <FormAlert text={error} />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setError("");
                          setStep(1);
                        }}
                        className="harfaa-tap flex h-13 shrink-0 items-center justify-center gap-1 rounded-2xl bg-[#f4f8fc] px-3.5 text-sm font-bold text-[#10233d] ring-1 ring-[#8eb4d4]"
                      >
                        <ChevronRight className="size-4" />
                        <span>رجوع</span>
                      </button>
                      <button type="submit" className="harfaa-tap h-13 flex-1 rounded-2xl bg-copper text-base font-bold text-on-copper shadow-sm">
                        إرسال الطلب الآن
                      </button>
                    </div>
                  </div>
                </div>
              )}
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
