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
import { TradePicture } from "@/components/trade-picture";
import { FormAlert } from "@/components/form-alert";
import { CaptainMap } from "@/components/captain-map";
import { cn } from "@/lib/cn";
import { wazeNav } from "@/lib/geo";
import { telHref } from "@/lib/phone";
import { customerVisits, meetLabel, shopVisit, type MeetWay } from "@/lib/visit";
import { AppMark } from "@/lib/brand";
import { WorkMeter } from "@/components/work-meter";
import { dealChoices, iqd, billUnit, timedBill } from "@/lib/format";
import { deliveryTrade, passengerTrade } from "@/lib/order-status";
import { WHEN_OPTIONS, useApp, type JobRequest, type WhenId } from "@/lib/store";
import { APP_VERSION } from "@/lib/app-admin";
import { playSuccess, primeAudio } from "@/lib/chime";
import { waHref } from "@/lib/whatsapp";
import { LiveTrack } from "@/components/live-track";
import { CustomerMatch } from "@/components/match-desk";
import { enableLivePush } from "@/lib/wake-push";
import { reportFault } from "@/lib/faults";
import { useT } from "@/lib/i18n";
import { isTimedTrade, TimedTradeBadge } from "@/lib/timed-trade";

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
  const drag = useRef<{ y: number; base: number } | null>(null);
  const sentGuard = useRef("");
  const booking = customerVisits(tradeId);
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) return;
    const clean = accountPhone.replace(/\s/g, "");
    if (/^07\d{9}$/.test(clean)) setPhone(clean);
  }, [open, accountPhone]);

  useEffect(() => {
    if (open && meet) setWay(meet);
  }, [open, meet]);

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
    const ready = fromSub && state.customerName.trim().length >= 2 && /^07\d{9}$/.test(cleanPhone);
    const customSubNote = subNote.trim();
    const noteText = customSubNote
      ? `طلب فرعي · ${tradeById(tradeId)?.name ?? "حرفة"} · ${customSubNote}`.slice(0, 500)
      : `طلب فرعي · ${tradeById(tradeId)?.name ?? "حرفة"} على الدبوس`;
    setName(state.customerName);
    setPhone(state.phone);
    setNote(fromSub ? noteText : "");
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
    if (!state.here) void state.locate();
  }, [open, tradeId, makerId, fromSub, addRequest, makerName, receiverName, receiverPhone, subNote]);

  const homePin = useApp((s) => s.homePin);
  const [savingHome, setSavingHome] = useState(false);

  if (!trade) return null;

  function fields() {
    const customerName = name.trim();
    const cleanPhone = phone.replace(/\s/g, "");
    const briefs = briefsFor(tradeId, trade?.skills ?? []);
    const cleanNote = briefText(briefs, picks, note);
    const missing = briefs.find((item) => !picks[item.id]);
    if (!fromSub && missing) {
      setError(`اختر ${missing.ask} حتى يفهم الحرفي طلبك بدقة.`);
      document.getElementById(`ask-${missing.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return null;
    }
    if (customerName.length < 2) {
      setError("اكتب اسمك حتى يعرّفك الحرفي.");
      return null;
    }
    if (!/^07\d{9}$/.test(cleanPhone)) {
      setError("رقم الهاتف عراقي من 11 خانة ويبدأ بـ 07.");
      return null;
    }
    const host = (fromSub ? receiverName : hostName).trim().slice(0, 80);
    const hostTel = (fromSub ? receiverPhone : hostPhone).replace(/\s/g, "");
    if (hostTel && !/^07\d{9}$/.test(hostTel)) {
      setError("هاتف المستلم عراقي من 11 خانة ويبدأ بـ 07، أو اتركه فارغاً.");
      return null;
    }
    if (fromSub) {
      const cleanNote = (note.trim() || `طلب فرعي · ${trade?.name ?? "حرفة"} على الدبوس`).slice(0, 500);
      return { customerName, cleanPhone, cleanNote, ask: trade?.base ?? 5000, host, hostTel };
    }
    if (booking && !way) {
      setError("اختر مجيء الكابتن أو مجيء الزبون إلى المحل.");
      return null;
    }
    if (cleanNote.length < 8) {
      setError("أكمل تفاصيل العمل حتى يصل إلى الحرفي وصف دقيق.");
      return null;
    }
    const ask = Math.round(Number(price) || 0);
    if (ask < 1000) {
      setError("اكتب السعر الذي تستطيع دفعه، وأقله ألف دينار.");
      return null;
    }
    return { customerName, cleanPhone, cleanNote, ask, host, hostTel };
  }

  function save(input: NonNullable<ReturnType<typeof fields>>) {
    const state = useApp.getState();
    const pin =
      pinMode === "home"
        ? state.homePin ?? state.subPin ?? state.here
        : state.here ?? state.homePin;
    const id = addRequest({
      makerId,
      makerName,
      tradeId,
      cityId,
      area: "",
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
    if (!fromSub) {
      const state = useApp.getState();
      const picked = pinMode === "home" ? state.homePin ?? state.here : state.here ?? state.homePin;
      if (!picked) {
        const point = await state.locate(true);
        if (!point) {
          setError("اسمح بموقع الهاتف حتى يصل الطلب إلى الكابتن.");
          return;
        }
      }
    }
    if (!save(input)) return;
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
        <Dialog.Overlay className={cn("fixed inset-0 z-40 bg-black/40", shift > 40 && "pointer-events-none bg-transparent")} />
        <Dialog.Content
          onInteractOutside={(e) => {
            if (shift < 48) e.preventDefault();
          }}
          onPointerDownOutside={(e) => {
            if (shift < 48) e.preventDefault();
          }}
          style={{ transform: shift ? `translateY(${shift}px)` : undefined }}
          className="sheet-max fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-md overflow-y-auto rounded-t-3xl bg-paper p-5 text-ink shadow-xl"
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
              <TradePicture id={trade.id} label={Object.values(picks).find(Boolean) || trade.name} className="h-36" />
              {isTimedTrade(trade.id) && (
                <div className="rounded-2xl bg-[#123a66]/10 p-3 ring-1 ring-[#123a66]/20">
                  <TimedTradeBadge />
                  <p className="mt-1 text-[11px] leading-4 text-stone">
                    يُحسب الاستحقاق بالوقت لضمان حقك وحق الكابتن بالساعة أو اليوم.
                  </p>
                </div>
              )}
              {maker && <CaptainMap maker={maker} />}
              <Field label={t("req.name")} value={name} onChange={setName} placeholder="اسمك" />
              <Field label={t("req.phone")} value={phone} onChange={setPhone} placeholder="07xxxxxxxxx" inputMode="tel" />
              <section className="rounded-3xl bg-sand p-3 ring-1 ring-line">
                <p className="px-1 text-sm font-bold text-ink">وجهة الكابتن</p>
                <p className="mt-0.5 px-1 text-xs text-stone">إلى أين يصل الحرفي؟</p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={savingHome}
                    onClick={async () => {
                      setPinMode("home");
                      setSavingHome(true);
                      setError("");
                      const point = await useApp.getState().locate(true);
                      setSavingHome(false);
                      if (!point) {
                        setError("اسمح بالموقع ليصل الكابتن إلى بيتك.");
                        return;
                      }
                      useApp.getState().setHomePin(point, "بيتي");
                    }}
                    className={cn(
                      "grid min-h-28 justify-items-center gap-1.5 rounded-2xl px-2 py-3 text-center",
                      pinMode === "home" ? "bg-[#146c36] text-white" : "bg-white text-ink ring-1 ring-line",
                    )}
                  >
                    <span className={cn("flex size-11 items-center justify-center rounded-2xl", pinMode === "home" ? "bg-white/15" : "bg-[#e7f1fa] text-[#146c36]")}>
                      <Map className="size-5" />
                    </span>
                    <span className="text-sm font-bold">{savingHome ? "جاري تحديث موقعك…" : "البيت"}</span>
                    <span className={cn("text-[11px] leading-4", pinMode === "home" ? "text-white/80" : "text-stone")}>بيت الزبون</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      void navigate({ to: "/sub" });
                    }}
                    className="grid min-h-28 justify-items-center gap-1.5 rounded-2xl bg-white px-2 py-3 text-center text-ink ring-1 ring-line active:bg-[#146c36] active:text-white"
                  >
                    <span className="flex size-11 items-center justify-center rounded-2xl bg-[#e7f1fa] text-[#146c36]">
                      <MapPinned className="size-5" />
                    </span>
                    <span className="text-sm font-bold">إرسال الطلب إلى موقع آخر</span>
                    <span className="text-[11px] leading-4 text-stone">دبوس على الخريطة</span>
                  </button>
                </div>
                <label className="grid gap-1.5 text-sm font-medium">
                  اسم المستلم في الموقع
                  <input value={hostName} onChange={(e) => setHostName(e.target.value.slice(0, 80))} placeholder="إن كان الأهل أو غيرك" className="h-12 rounded-xl bg-[#e7f1fa] px-3 font-normal text-ink outline-none" />
                </label>
                <label className="grid gap-1.5 text-sm font-medium">
                  هاتف المستلم
                  <input inputMode="tel" value={hostPhone} onChange={(e) => setHostPhone(e.target.value.replace(/[^\d]/g, "").slice(0, 11))} placeholder="07 اختياري" className="h-12 rounded-xl bg-[#e7f1fa] px-3 font-normal text-ink outline-none" dir="ltr" />
                </label>
              </section>
              <label className="grid gap-1.5 text-sm font-medium">
                {t("req.time")}
                <select value={when} onChange={(e) => setWhen(e.target.value as WhenId)} className="h-12 rounded-xl bg-[#e7f1fa] px-3 font-normal text-ink">
                  {WHEN_OPTIONS.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              {booking && (
                <div className="grid gap-2">
                  <p className="text-sm font-bold">من يذهب لمن؟ العمولة نفسها في الاختيارين.</p>
                  <button type="button" onClick={() => setWay("captain")} className={way === "captain" ? "h-12 rounded-2xl bg-[#146c36] text-sm font-bold text-white" : "h-12 rounded-2xl bg-white text-sm font-bold text-ink ring-1 ring-line"}>
                    مجيء الكابتن
                  </button>
                  <button type="button" onClick={() => setWay("shop")} className={way === "shop" ? "h-12 rounded-2xl bg-[#123a66] text-sm font-bold text-white" : "h-12 rounded-2xl bg-white text-sm font-bold text-ink ring-1 ring-line"}>
                    مجيء الزبون إلى المحل
                  </button>
                  <p className="text-xs text-stone">{meetLabel(way)}</p>
                </div>
              )}
              <fieldset className="grid gap-4">
                <legend className="text-sm font-bold">
                  تفاصيل الطلب · {briefsFor(trade.id, trade.skills).filter((item) => picks[item.id]).length} من {briefsFor(trade.id, trade.skills).length}
                </legend>
                {briefsFor(trade.id, trade.skills).map((item, index) => (
                  <div key={item.id} id={`ask-${item.id}`} className={error?.includes(item.ask) ? "grid gap-2 rounded-2xl p-2 ring-2 ring-[#9f1d1d]" : "grid gap-2"}>
                    <span className="text-sm font-bold">{index + 1}. {item.ask}</span>
                    <div className="flex flex-wrap gap-2">
                      {item.options.map((option) => {
                        const on = picks[item.id] === option;
                        return (
                          <button
                            key={option}
                            type="button"
                            onClick={() => setPicks((prev) => ({ ...prev, [item.id]: option }))}
                            className={on ? "min-h-12 rounded-full bg-[#146c36] px-4 text-base font-bold text-white" : "min-h-12 rounded-full bg-[#e7f1fa] px-4 text-base font-medium text-ink ring-1 ring-[#8eb4d4]"}
                          >
                            {option}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </fieldset>
              <label className="grid gap-1.5 text-sm font-medium">
                السعر الذي تقترحه بالدينار
                <input
                  inputMode="numeric"
                  value={price}
                  onChange={(event) => setPrice(event.target.value.replace(/[^\d]/g, "").slice(0, 6))}
                  placeholder="مثال: 25000"
                  className="h-12 rounded-xl bg-[#e7f1fa] px-3 font-normal text-ink outline-none"
                />
              </label>
              <label className="grid gap-1.5 text-sm font-medium">
                {t("req.note")}
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="تفصيل إضافي إن وجد"
                  className="min-h-20 rounded-xl bg-[#e7f1fa] px-3 py-2 font-normal text-ink outline-none"
                />
              </label>
              <div className="sticky bottom-0 -mx-5 bg-paper px-5 pb-1 pt-3">
                <FormAlert text={error} />
                <button type="submit" className="h-14 w-full rounded-2xl bg-copper text-base font-bold text-on-copper">
                  أرسل الطلب
                </button>
              </div>
              <p className="text-center text-xs text-stone">
                {pinMode === "home" && homePin ? "موقع هاتفك هو الوجهة. الكابتن يتوجه إليه بالرقم." : "اسمح بموقع الهاتف، أو حدّد دبوساً على الخريطة."}
              </p>
              <p className="text-center text-xs text-stone">رقمك يبقى على جهازك. الدفع للكابتن من صفحته ويطلع وصل.</p>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Wait({ live, foundName, tradeId, fromSub }: { live: JobRequest | undefined; foundName: string; tradeId: string; fromSub: boolean }) {
  const lockDeal = useApp((s) => s.lockDeal);
  const breakDeal = useApp((s) => s.breakDeal);
  const navigate = useNavigate();
  const [pick, setPick] = useState<number | null>(null);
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
      <div className="text-center">
        <p className="rounded-3xl bg-[#146c36] p-4 font-semibold text-white">تم العمل بنجاح. معلومات الطلب انحذفت.</p>
        {live?.earned != null && live.earned > 0 ? (
          <p className="due-flash mt-3 rounded-2xl px-3 py-2.5 text-lg font-bold">المستحق عليك: {iqd(live.earned)}</p>
        ) : quote != null && quote > 0 ? (
          <p className="due-flash mt-3 rounded-2xl px-3 py-2.5 text-lg font-bold">المستحق عليك: {iqd(quote)}</p>
        ) : null}
        {live && !live.customerRating && (
          <RateCaptain requestId={live.id} name={live.makerName || foundName} title={trade?.group === "سائقو حافلات وسيارات" ? "تقييم السائق" : "تقييم الكابتن"} />
        )}
        {live?.customerRating ? (
          <p className="mt-3 text-sm font-bold">
            تقييمك {trade?.group === "سائقو حافلات وسيارات" ? "للسائق" : "للكابتن"}: {"★".repeat(live.customerRating)} والمكافأة نزلت للطرفين.
          </p>
        ) : null}
        <div className="mt-5 grid gap-2">
          {live?.customerRating ? (
            <button type="button" onClick={() => void navigate({ to: "/" })} className="inline-flex h-12 items-center justify-center rounded-xl bg-[#10233d] font-bold text-white">
              العودة للرئيسية
            </button>
          ) : (
            <Dialog.Close className="inline-flex h-12 items-center justify-center rounded-xl bg-[#146c36] font-bold text-white">تم</Dialog.Close>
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
        <PricePick quote={quote} offer={live.offer} hardship={Boolean(live.hardship)} pick={pick} onPick={setPick} onLock={() => pick != null && lockDeal(live.id, pick)} />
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
  quote,
  offer,
  hardship,
  pick,
  onPick,
  onLock,
}: {
  quote: number;
  offer?: number;
  hardship: boolean;
  pick: number | null;
  onPick: (amount: number) => void;
  onLock: () => void;
}) {
  return (
    <div className="grid gap-2 text-start">
      <p className="flex h-14 items-center justify-center rounded-xl bg-copper text-base font-bold text-on-copper">اختَر المبلغ</p>
      {(offer ?? 0) > 0 && (
        <p className="inline-flex items-center gap-2 rounded-full bg-[#f0c014] px-2 py-1 text-xs font-bold text-[#1c1712]">
          <AppMark captain className="size-7 rounded-lg ring-2 ring-[#1c1712]" />
          الكابتن الذهبي · خصم {offer}٪
        </p>
      )}
      <p className="due-flash rounded-xl px-3 py-2 text-sm font-bold">الحرفي يطلب {iqd(quote)}. اختر ثم أكّد.</p>
      {dealChoices(quote, hardship).map((item) => (
        <button
          key={item.label}
          type="button"
          onClick={() => onPick(item.amount)}
          className={cn("flex h-12 items-center justify-between rounded-xl px-3 font-bold ring-1", pick === item.amount ? "bg-[#146c36] text-white ring-[#146c36]" : "bg-sand ring-line")}
        >
          <span>{item.label}</span>
          <span>{iqd(item.amount)}</span>
        </button>
      ))}
      <button type="button" disabled={pick == null} onClick={onLock} className="h-12 rounded-xl bg-[#1c1712] font-bold text-white disabled:opacity-40">
        هل تم الاتفاق
      </button>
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
  const showArriveConfirm = !passengerTrade(tradeId) && !shopVisit(tradeId ?? "", meet) && stage === "arrived" && !startedAt && !entry;
  return (
    <div className="grid gap-3">
      <LiveTrack tradeId={tradeId} status={status} stage={stage} captain={captain} place={place} updatedAt={syncedAt} />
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
      {(passengerTrade(tradeId) || (timedBill(unit, true) && startedAt)) && (startedAt ? (
        <WorkMeter banner={passengerTrade(tradeId) ? (tradeId && deliveryTrade(tradeId) ? "جارٍ التوصيل" : "جار توصيل الزبون") : "وقت العمل"} startedAt={startedAt} quote={quote} unit={unit} pausedMs={pausedMs} pausedAt={pausedAt ?? 0} cityId={cityId} />
      ) : (
        <div className="rounded-2xl bg-[#10233d] px-4 py-3 text-white">
          <p className="text-center text-sm font-bold">{tradeId && deliveryTrade(tradeId) ? "جارٍ التوصيل" : "جار توصيل الزبون"}</p>
          <div className="mt-2 flex items-end justify-between">
            <div>
              <p className="text-xs text-white/70">الوقت</p>
              <p className="text-3xl font-bold tabular-nums">00:00</p>
            </div>
            <div className="text-end">
              <p className="text-xs text-white/70">الكروة</p>
              <p className="text-2xl font-bold">{iqd(0)}</p>
            </div>
          </div>
          <p className="due-flash mt-2 rounded-xl px-3 py-1.5 text-sm font-bold">{iqd(quote)} لكل {unit}. يبدأ مع ركوب الزبون.</p>
        </div>
      ))}
      <a href={wazeNav(place)} target="_blank" rel="noreferrer" className="flex h-12 items-center justify-center rounded-xl bg-[#146c36] font-bold text-white">
        الوجهة على ويز
      </a>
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
