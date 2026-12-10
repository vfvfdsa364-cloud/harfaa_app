import { createFileRoute, Link } from "@tanstack/react-router";
import { LocateFixed, MapPin, Volume2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from "react";
import { FxWaveBars, useHighlightedOrders } from "@/components/order-fx-overlay";
import { RequestDialog } from "@/components/request-dialog";
import { useRegistered } from "@/components/register-dialog";
import { Shell } from "@/components/shell";
import { cityPoint, TRADES, tradeById } from "@/data/catalog";
import { playPinLockTick, playSubOrderStatusSound, primeAudio } from "@/lib/chime";
import { cn } from "@/lib/cn";
import { dealLabel } from "@/lib/deal";
import { timeAgo } from "@/lib/format";
import { resolveOrderPhase, SUB_ORDER_STEPS, subOrderStepIndex } from "@/lib/order-fx";
import { droppedName, useApp } from "@/lib/store";
import { isBookingTrade, type MeetWay } from "@/lib/visit";

export const Route = createFileRoute("/sub")({
  component: SubPage,
});

function normAr(value: string) {
  return value
    .trim()
    .replace(/[\u064b-\u065f\u0670]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .toLowerCase();
}

function SubPage() {
  const cityId = useApp((s) => s.cityId);
  const subPin = useApp((s) => s.subPin);
  const here = useApp((s) => s.here);
  const setSubPin = useApp((s) => s.setSubPin);
  const openGate = useApp((s) => s.openGate);
  const registered = useRegistered();
  const origin = cityPoint(cityId);
  const [q, setQ] = useState("");
  const [tradeId, setTradeId] = useState("");
  const [open, setOpen] = useState(false);
  const [pendingSend, setPendingSend] = useState(false);
  const [center, setCenter] = useState(subPin ?? here ?? origin);
  const [movedByUser, setMovedByUser] = useState(Boolean(subPin));
  const [locked, setLocked] = useState(Boolean(subPin));
  const [locating, setLocating] = useState(false);
  const [gpsError, setGpsError] = useState("");
  const [hostName, setHostName] = useState("");
  const [hostPhone, setHostPhone] = useState("");
  const [subNote, setSubNote] = useState("");
  const [meet, setMeet] = useState<MeetWay>("captain");
  const [pinPulse, setPinPulse] = useState(0);
  const highlightedIds = useHighlightedOrders();
  const hidden = useApp((s) => s.hidden);
  const allRequests = useApp((s) => s.requests);

  useEffect(() => {
    if (!movedByUser && !subPin && here) {
      setCenter(here);
    }
  }, [here, movedByUser, subPin]);

  const query = normAr(q);
  const trades = useMemo(() => {
    if (!query) return TRADES;
    return TRADES.filter((item) => normAr(item.name).includes(query) || normAr(item.group).includes(query));
  }, [query]);
  const openDeal = allRequests.some((req) => req.status !== "done" && req.status !== "cancelled" && req.status !== "declined");
  const activeSubOrders = useMemo(
    () =>
      allRequests
        .filter((req) => req.pinned && !hidden.includes(req.id) && !droppedName(req.customerName) && req.status !== "cancelled" && req.status !== "declined")
        .slice(0, 3),
    [allRequests, hidden],
  );
  const trade = TRADES.find((item) => item.id === tradeId);
  const isBooking = Boolean(trade && isBookingTrade(trade.id));
  const cleanHostPhone = hostPhone.replace(/\s/g, "");
  const hostPhoneBad = cleanHostPhone.length > 0 && !/^07\d{9}$/.test(cleanHostPhone);

  useEffect(() => {
    if (!registered || !pendingSend || !trade || hostPhoneBad) return;
    setPendingSend(false);
    setSubPin(center);
    setLocked(true);
    setOpen(true);
  }, [registered, pendingSend, trade, hostPhoneBad, center, setSubPin]);

  async function jumpToHere() {
    setLocating(true);
    setGpsError("");
    const point = await useApp.getState().locate(true);
    setLocating(false);
    if (!point) {
      setGpsError("تعذر تحديد موقعك. اسمح بالموقع أو حرّك الخريطة يدوياً.");
      return;
    }
    setMovedByUser(true);
    setCenter(point);
    setLocked(false);
  }

  function submitSub() {
    if (!trade || hostPhoneBad) return;
    setSubPin(center);
    setLocked(true);
    if (!registered) {
      setPendingSend(true);
      openGate();
      return;
    }
    setOpen(true);
  }

  return (
    <Shell>
      <h1 className="text-2xl font-bold">طلب فرعي</h1>
      <p className="mt-1 text-sm text-stone">اختر الحرفة، حرّك الخريطة لوضع دبوس كرة القدم الأخضر على موقع العمل، ثم أرسل الطلب فوراً.</p>
      {openDeal && (
        <Link to="/chats" className="mt-3 flex h-12 items-center justify-center rounded-2xl bg-[#10233d] text-sm font-bold text-white">
          المحادثة مع الكابتن
        </Link>
      )}
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="ابحث عن الحرفة"
        className="mt-3 h-12 w-full rounded-2xl bg-paper px-3 text-ink outline-none ring-1 ring-line"
      />
      <div className="no-scrollbar mt-2 flex gap-2 overflow-x-auto pb-1">
        {trades.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setTradeId(item.id);
              if (!isBookingTrade(item.id)) setMeet("captain");
            }}
            className={item.id === tradeId ? "h-10 shrink-0 rounded-full bg-[#146c36] px-3.5 text-sm font-bold text-white shadow-sm" : "h-10 shrink-0 rounded-full bg-paper px-3.5 text-sm font-bold ring-1 ring-line"}
          >
            {item.name}
          </button>
        ))}
        {trades.length === 0 && <p className="py-2 text-sm text-stone">لا توجد حرفة مطابقة لهذا البحث.</p>}
      </div>
      {isBooking && (
        <section className="mt-3 rounded-2xl bg-[#f4f8fc] p-3 text-[#10233d] ring-1 ring-[#8eb4d4]">
          <p className="text-xs font-bold text-[#10233d]">طريقة اللقاء (من يتجه لمن؟)</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMeet("captain")}
              className={
                meet === "captain"
                  ? "harfaa-tap flex min-h-12 flex-col items-center justify-center rounded-xl bg-[#146c36] px-2 py-1.5 text-center text-white shadow-xs"
                  : "harfaa-tap flex min-h-12 flex-col items-center justify-center rounded-xl bg-white px-2 py-1.5 text-center text-[#10233d] ring-1 ring-[#8eb4d4]"
              }
            >
              <span className="text-xs font-bold">مجيء الكابتن للموقع</span>
              <span className={meet === "captain" ? "text-[10px] text-white/85" : "text-[10px] text-[#4e5d6e]"}>
                الكابتن يصل لدبوس الخريطة
              </span>
            </button>
            <button
              type="button"
              onClick={() => setMeet("shop")}
              className={
                meet === "shop"
                  ? "harfaa-tap flex min-h-12 flex-col items-center justify-center rounded-xl bg-[#123a66] px-2 py-1.5 text-center text-white shadow-xs"
                  : "harfaa-tap flex min-h-12 flex-col items-center justify-center rounded-xl bg-white px-2 py-1.5 text-center text-[#10233d] ring-1 ring-[#8eb4d4]"
              }
            >
              <span className="text-xs font-bold">مجيء الزبون إلى المحل</span>
              <span className={meet === "shop" ? "text-[10px] text-white/85" : "text-[10px] text-[#4e5d6e]"}>
                المسار المعكوس عبر ويز
              </span>
            </button>
          </div>
          {meet === "shop" && (
            <p className="mt-2 rounded-xl bg-[#123a66]/10 px-2.5 py-2 text-xs font-bold leading-5 text-[#123a66]">
              المسار المعكوس مفعّل ✓ سيتجه الزبون إلى محل الكابتن عبر ويز بعد الموافقة ويؤكد وصوله بزر «لقد وصلت»، والدبوس يحدد المنطقة للبحث عن أقرب كابتن.
            </p>
          )}
        </section>
      )}
      <PinMap
        center={center}
        locating={locating}
        onLocate={() => void jumpToHere()}
        onMove={(point) => {
          setMovedByUser(true);
          setCenter(point);
          setLocked(false);
        }}
      />
      {gpsError && <p className="mt-2 text-xs font-semibold text-[#9f1d1d]">{gpsError}</p>}
      <button
        key={`lock-${pinPulse}`}
        type="button"
        onClick={() => {
          setSubPin(center);
          setLocked(true);
          setPinPulse((v) => v + 1);
          void primeAudio();
          playPinLockTick();
        }}
        className={cn(
          "harfaa-tap mt-3 h-12 w-full rounded-2xl font-bold text-white",
          locked ? "bg-[#146c36]" : "bg-[#123a66]",
          pinPulse > 0 && locked && "harfaa-pin-lock ring-2 ring-[#f0c014]/70",
        )}
      >
        {locked ? "✓ تم تثبيت موقع التنفيذ" : "تثبيت موقع التنفيذ"}
      </button>
      <p className="mt-2 text-center text-xs text-stone" dir="ltr">
        {center.lat.toFixed(5)} , {center.lng.toFixed(5)}
      </p>
      {activeSubOrders.length > 0 && (
        <section className="mt-4 grid gap-2.5 rounded-3xl bg-paper p-3.5 text-ink ring-1 ring-line">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MapPin className="size-4 text-[#0a524c]" />
              <h2 className="text-sm font-bold">متابعة الطلبات الفرعية الحية</h2>
            </div>
            <Link to="/requests" className="text-xs font-bold text-[#146c36] underline">
              كل الطلبات
            </Link>
          </div>
          <ul className="grid gap-2.5">
            {activeSubOrders.map((req) => {
              const phase = resolveOrderPhase(req.status, req.stage, req.workAt);
              const stepIdx = subOrderStepIndex(phase);
              const fresh = highlightedIds.has(req.id);
              const label = dealLabel({ ...req, role: "customer" });
              return (
                <li
                  key={req.id}
                  className={cn(
                    "rounded-2xl bg-[#f4f8fc] p-3 text-[#10233d] ring-1 ring-[#8eb4d4]/70 transition-all",
                    fresh && "harfaa-fx-card-pop ring-2 ring-[#f0c014]",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold">
                        {tradeById(req.tradeId)?.name ?? "حرفة"}
                        {req.makerName ? ` · ${req.makerName}` : ""}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-[#0a524c]">
                        <span>{label}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#4e5d6e]">{timeAgo(req.createdAt)}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label="سماع تنبيه الحالة"
                      onClick={() => {
                        void primeAudio();
                        playSubOrderStatusSound(phase);
                      }}
                      className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#146c36] ring-1 ring-line transition active:scale-95"
                    >
                      {fresh ? <FxWaveBars active className="h-3.5" /> : <Volume2 className="size-4" />}
                    </button>
                  </div>
                  <div className="mt-2.5 grid grid-cols-6 gap-1" aria-label={`المرحلة الحالية: ${label}`}>
                    {SUB_ORDER_STEPS.map((step, i) => {
                      const reached = stepIdx >= i;
                      const current = stepIdx === i;
                      return (
                        <div key={step.id} className="grid gap-1 text-center">
                          <span
                            className={cn(
                              "h-1.5 rounded-full transition-all duration-300",
                              current ? "bg-[#f0c014] ring-1 ring-[#146c36]" : reached ? "bg-[#146c36]" : "bg-[#c5d4e4]",
                            )}
                          />
                          <span className={cn("truncate text-[10px]", current ? "font-extrabold text-[#146c36]" : reached ? "font-semibold text-[#10233d]" : "text-[#4e5d6e]")}>
                            {step.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <label className="mt-3 grid gap-1.5 text-sm font-medium">
        تفاصيل العمل (اختياري)
        <input
          value={subNote}
          onChange={(e) => setSubNote(e.target.value.slice(0, 220))}
          placeholder="مثال: تصليح عطل كهرباء في الطابق الثاني"
          className="h-12 rounded-2xl bg-paper px-3 outline-none ring-1 ring-line"
        />
      </label>
      <label className="mt-2 grid gap-1.5 text-sm font-medium">
        اسم المستلم في هذا الموقع
        <input value={hostName} onChange={(e) => setHostName(e.target.value.slice(0, 80))} placeholder="اسم الأهل أو صاحب المحل" className="h-12 rounded-2xl bg-paper px-3 outline-none ring-1 ring-line" />
      </label>
      <label className="mt-2 grid gap-1.5 text-sm font-medium">
        هاتف المستلم
        <input inputMode="tel" dir="ltr" value={hostPhone} onChange={(e) => setHostPhone(e.target.value.replace(/[^\d]/g, "").slice(0, 11))} placeholder="07 اختياري" className="h-12 rounded-2xl bg-paper px-3 outline-none ring-1 ring-line" />
      </label>
      {hostPhoneBad ? <p className="mt-1 text-sm text-[#9f1d1d]">هاتف المستلم 11 خانة ويبدأ بـ 07، أو اتركه فارغاً.</p> : null}
      <button
        type="button"
        disabled={!trade || hostPhoneBad}
        onClick={submitSub}
        className="mt-3 h-14 w-full rounded-2xl bg-[#146c36] font-bold text-white shadow-[0_8px_20px_rgba(20,108,54,0.22)] disabled:opacity-40"
      >
        {trade ? `أرسل طلب ${trade.name}` : "اختر الحرفة أولاً"}
      </button>
      {trade && (
        <RequestDialog
          open={open}
          onOpenChange={setOpen}
          tradeId={trade.id}
          meet={isBooking ? meet : null}
          fromSub
          receiverName={hostName}
          receiverPhone={cleanHostPhone}
          subNote={subNote}
        />
      )}
    </Shell>
  );
}

function SoccerBallPin({ lifting }: { lifting: boolean }) {
  return (
    <div className="pointer-events-none absolute left-1/2 top-1/2 z-10 size-0">
      <span className="block size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#146c36]/55 ring-2 ring-white/90" />
      <div
        className={`absolute bottom-0 left-0 -translate-x-1/2 transition-transform duration-150 ${lifting ? "-translate-y-2.5 scale-110" : "translate-y-0 scale-100"}`}
      >
        <svg
          width="52"
          height="62"
          viewBox="0 0 52 62"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
          className="drop-shadow-[0_6px_10px_rgba(16,35,61,0.38)]"
        >
          <defs>
            <radialGradient id="harfaaSoccerGreen" cx="35%" cy="28%" r="72%">
              <stop offset="0%" stopColor="#3ad36f" />
              <stop offset="55%" stopColor="#146c36" />
              <stop offset="100%" stopColor="#0a4120" />
            </radialGradient>
            <clipPath id="harfaaSoccerClip">
              <circle cx="26" cy="24" r="19" />
            </clipPath>
          </defs>
          <path d="M26 60L17 41H35L26 60Z" fill="#146c36" stroke="#ffffff" strokeWidth="2.5" strokeLinejoin="round" />
          <circle cx="26" cy="24" r="21.5" fill="#ffffff" />
          <circle cx="26" cy="24" r="19" fill="url(#harfaaSoccerGreen)" />
          <g clipPath="url(#harfaaSoccerClip)">
            <polygon points="26,16.5 33,21.5 30.3,29.5 21.7,29.5 19,21.5" fill="#ffffff" stroke="#0b3b1e" strokeWidth="1.4" strokeLinejoin="round" />
            <polygon points="26,4 32,8 29,12.5 23,12.5 20,8" fill="#ffffff" stroke="#0b3b1e" strokeWidth="1.3" strokeLinejoin="round" />
            <polygon points="6.5,17.5 13,15 14.8,21 10.5,25.5 6,22.5" fill="#ffffff" stroke="#0b3b1e" strokeWidth="1.3" strokeLinejoin="round" />
            <polygon points="45.5,17.5 46,22.5 41.5,25.5 37.2,21 39,15" fill="#ffffff" stroke="#0b3b1e" strokeWidth="1.3" strokeLinejoin="round" />
            <polygon points="12,35.5 18.2,34.5 20.5,41 14,43 9.5,39" fill="#ffffff" stroke="#0b3b1e" strokeWidth="1.3" strokeLinejoin="round" />
            <polygon points="40,35.5 42.5,39 38,43 31.5,41 33.8,34.5" fill="#ffffff" stroke="#0b3b1e" strokeWidth="1.3" strokeLinejoin="round" />
            <line x1="26" y1="16.5" x2="26" y2="12.5" stroke="#0b3b1e" strokeWidth="1.5" />
            <line x1="19" y1="21.5" x2="14.8" y2="21" stroke="#0b3b1e" strokeWidth="1.5" />
            <line x1="33" y1="21.5" x2="37.2" y2="21" stroke="#0b3b1e" strokeWidth="1.5" />
            <line x1="21.7" y1="29.5" x2="18.2" y2="34.5" stroke="#0b3b1e" strokeWidth="1.5" />
            <line x1="30.3" y1="29.5" x2="33.8" y2="34.5" stroke="#0b3b1e" strokeWidth="1.5" />
            <ellipse cx="20" cy="14" rx="7" ry="3.5" transform="rotate(-24 20 14)" fill="#ffffff" fillOpacity="0.22" />
          </g>
          <circle cx="26" cy="24" r="19" stroke="#ffffff" strokeWidth="1.5" />
        </svg>
      </div>
    </div>
  );
}

function tileX(lng: number, zoom: number) {
  return ((lng + 180) / 360) * 2 ** zoom;
}

function tileY(lat: number, zoom: number) {
  const safeLat = Math.max(-85, Math.min(85, lat));
  const rad = (safeLat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** zoom;
}

function lonOf(x: number, zoom: number) {
  const raw = (x / 2 ** zoom) * 360 - 180;
  return ((((raw + 180) % 360) + 360) % 360) - 180;
}

function latOf(y: number, zoom: number) {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** zoom;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return Math.max(-85, Math.min(85, lat));
}

function PinMap({
  center,
  locating,
  onLocate,
  onMove,
}: {
  center: { lat: number; lng: number };
  locating: boolean;
  onLocate: () => void;
  onMove: (point: { lat: number; lng: number }) => void;
}) {
  const [zoom, setZoom] = useState(15);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; y: number; lat: number; lng: number; zoom: number } | null>(null);

  function start(e: ReactPointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest("button")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      lat: center.lat,
      lng: center.lng,
      zoom,
    };
  }

  function move(e: ReactPointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.x;
    const dy = e.clientY - drag.current.y;
    const x = tileX(drag.current.lng, drag.current.zoom) - dx / 256;
    const y = tileY(drag.current.lat, drag.current.zoom) - dy / 256;
    onMove({ lat: latOf(y, drag.current.zoom), lng: lonOf(x, drag.current.zoom) });
  }

  function stop() {
    drag.current = null;
    setDragging(false);
  }

  function wheel(e: ReactWheelEvent<HTMLDivElement>) {
    e.preventDefault();
    setZoom((value) => (e.deltaY < 0 ? Math.min(17, value + 1) : Math.max(11, value - 1)));
  }

  const z = zoom;
  const cx = tileX(center.lng, z);
  const cy = tileY(center.lat, z);
  const span = 2 ** z;
  const tiles = [];
  for (let row = -2; row <= 2; row += 1) {
    for (let col = -2; col <= 2; col += 1) {
      const y = Math.floor(cy) + row;
      if (y < 0 || y >= span) continue;
      const xRaw = Math.floor(cx) + col;
      const x = ((xRaw % span) + span) % span;
      tiles.push({ key: `${z}-${xRaw}-${y}`, x, y, left: (xRaw - cx) * 256, top: (y - cy) * 256 });
    }
  }

  return (
    <div
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={stop}
      onPointerCancel={stop}
      onWheel={wheel}
      className="relative mt-3 h-[clamp(16rem,58dvh,28rem)] cursor-grab touch-none select-none overflow-hidden rounded-3xl bg-[#d7e3c8] ring-1 ring-line active:cursor-grabbing"
    >
      {tiles.map((tile) => (
        <img
          key={tile.key}
          alt=""
          draggable={false}
          src={`/tiles/${z}/${tile.x}/${tile.y}`}
          onLoad={(e) => {
            e.currentTarget.style.opacity = "1";
          }}
          onError={(e) => {
            e.currentTarget.style.opacity = "0";
          }}
          className="pointer-events-none absolute size-64 max-w-none transition-opacity duration-150"
          style={{ left: `calc(50% + ${tile.left}px)`, top: `calc(50% + ${tile.top}px)` }}
        />
      ))}
      <SoccerBallPin lifting={dragging} />
      <div onPointerDown={(e) => e.stopPropagation()} className="absolute bottom-3 start-3 z-20 flex gap-2">
        <button
          type="button"
          aria-label="تكبير الخريطة"
          onClick={() => setZoom((value) => Math.min(17, value + 1))}
          className="size-10 rounded-xl bg-white font-bold text-[#10233d] shadow-md ring-1 ring-line"
        >
          +
        </button>
        <button
          type="button"
          aria-label="تصغير الخريطة"
          onClick={() => setZoom((value) => Math.max(11, value - 1))}
          className="size-10 rounded-xl bg-white font-bold text-[#10233d] shadow-md ring-1 ring-line"
        >
          −
        </button>
      </div>
      <button
        type="button"
        disabled={locating}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={onLocate}
        className="absolute bottom-3 end-3 z-20 flex h-10 items-center gap-1.5 rounded-xl bg-white px-3 text-xs font-bold text-[#146c36] shadow-md ring-1 ring-line disabled:opacity-60"
      >
        <LocateFixed className="size-4" />
        <span>{locating ? "جاري التحديد…" : "موقعي"}</span>
      </button>
    </div>
  );
}
