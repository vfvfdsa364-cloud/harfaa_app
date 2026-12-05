import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { RequestDialog } from "@/components/request-dialog";
import { Shell } from "@/components/shell";
import { cityPoint, TRADES } from "@/data/catalog";
import { useApp } from "@/lib/store";

export const Route = createFileRoute("/sub")({
  component: SubPage,
});

function SubPage() {
  const cityId = useApp((s) => s.cityId);
  const subPin = useApp((s) => s.subPin);
  const setSubPin = useApp((s) => s.setSubPin);
  const origin = cityPoint(cityId);
  const [q, setQ] = useState("");
  const [tradeId, setTradeId] = useState("");
  const [open, setOpen] = useState(false);
  const [center, setCenter] = useState(subPin ?? origin);
  const [locked, setLocked] = useState(Boolean(subPin));
  const [hostName, setHostName] = useState("");
  const [hostPhone, setHostPhone] = useState("");
  const query = q.trim();
  const trades = useMemo(() => {
    const list = query ? TRADES.filter((item) => item.name.includes(query)) : TRADES.slice(0, 12);
    return list.slice(0, 12);
  }, [query]);
  const openDeal = useApp((s) => s.requests.some((req) => req.status !== "done" && req.status !== "cancelled" && req.status !== "declined"));
  const trade = TRADES.find((item) => item.id === tradeId);

  return (
    <Shell>
      <h1 className="text-2xl font-bold">طلب فرعي</h1>
      <p className="mt-1 text-sm text-stone">اختر الحرفة، حرّك الخريطة، ثم أكّد موقع تنفيذ الخدمة قبل الإرسال.</p>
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
      <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
        {trades.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTradeId(item.id)}
            className={item.id === tradeId ? "h-10 shrink-0 rounded-full bg-[#146c36] px-3 text-sm font-bold text-white" : "h-10 shrink-0 rounded-full bg-paper px-3 text-sm font-bold ring-1 ring-line"}
          >
            {item.name}
          </button>
        ))}
      </div>
      <PinMap
        center={center}
        onMove={(point) => {
          setCenter(point);
          setLocked(false);
        }}
      />
      <button
        type="button"
        onClick={() => {
          setSubPin(center);
          setLocked(true);
        }}
        className="mt-3 h-12 w-full rounded-2xl bg-[#123a66] font-bold text-white"
      >
        {locked ? "تم تأكيد موقع التنفيذ" : "تأكيد الموقع"}
      </button>
      {locked && subPin && (
        <p className="mt-2 text-center text-xs text-stone" dir="ltr">
          {subPin.lat.toFixed(5)} , {subPin.lng.toFixed(5)}
        </p>
      )}
      <label className="mt-3 grid gap-1.5 text-sm font-medium">
        اسم المستلم في هذا الموقع
        <input value={hostName} onChange={(e) => setHostName(e.target.value.slice(0, 80))} placeholder="اسم الأهل أو صاحب المحل" className="h-12 rounded-2xl bg-paper px-3 outline-none ring-1 ring-line" />
      </label>
      <label className="mt-2 grid gap-1.5 text-sm font-medium">
        هاتف المستلم
        <input inputMode="tel" dir="ltr" value={hostPhone} onChange={(e) => setHostPhone(e.target.value.replace(/[^\d]/g, "").slice(0, 11))} placeholder="07 اختياري" className="h-12 rounded-2xl bg-paper px-3 outline-none ring-1 ring-line" />
      </label>
      {hostPhone && !/^07\d{9}$/.test(hostPhone) ? <p className="mt-1 text-sm text-[#9f1d1d]">هاتف المستلم 11 خانة ويبدأ بـ 07، أو اتركه فارغاً.</p> : null}
      <button
        type="button"
        disabled={!trade || !locked || !subPin || (hostPhone.length > 0 && !/^07\d{9}$/.test(hostPhone))}
        onClick={() => setOpen(true)}
        className="mt-3 h-12 w-full rounded-2xl bg-[#146c36] font-bold text-white disabled:opacity-40"
      >
        {trade ? `أرسل طلب ${trade.name}` : "اختر الحرفة أولاً"}
      </button>
      {trade && (
        <RequestDialog open={open} onOpenChange={setOpen} tradeId={trade.id} fromSub receiverName={hostName} receiverPhone={hostPhone} />
      )}
    </Shell>
  );
}

function tileX(lng: number, zoom: number) {
  return ((lng + 180) / 360) * 2 ** zoom;
}

function tileY(lat: number, zoom: number) {
  const rad = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** zoom;
}

function lonOf(x: number, zoom: number) {
  return (x / 2 ** zoom) * 360 - 180;
}

function latOf(y: number, zoom: number) {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** zoom;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

function PinMap({ center, onMove }: { center: { lat: number; lng: number }; onMove: (point: { lat: number; lng: number }) => void }) {
  const [zoom, setZoom] = useState(14);
  const drag = useRef<{ x: number; y: number; lat: number; lng: number; span: number; zoom: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  function start(e: ReactPointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      lat: center.lat,
      lng: center.lng,
      span: 0,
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

  const z = zoom;
  const cx = tileX(center.lng, z);
  const cy = tileY(center.lat, z);
  const tiles = [];
  for (let row = -1; row <= 1; row += 1) {
    for (let col = -1; col <= 1; col += 1) {
      const x = Math.floor(cx) + col;
      const y = Math.floor(cy) + row;
      tiles.push({ x, y, left: (x - cx) * 256, top: (y - cy) * 256 });
    }
  }

  return (
    <div
      ref={box}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={() => {
        drag.current = null;
      }}
      className="relative mt-3 h-[clamp(16rem,62dvh,28rem)] touch-none overflow-hidden rounded-3xl bg-[#d7e3c8] ring-1 ring-line"
    >
      {tiles.map((tile) => (
        <img
          key={`${z}-${tile.x}-${tile.y}`}
          alt=""
          draggable={false}
          src={`/tiles/${z}/${tile.x}/${tile.y}`}
          className="absolute size-64 max-w-none"
          style={{ left: `calc(50% + ${tile.left}px)`, top: `calc(50% + ${tile.top}px)` }}
        />
      ))}
      <span className="pointer-events-none absolute start-1/2 top-1/2 z-10 -ms-3 -mt-8 size-6 rounded-full bg-[#146c36] ring-4 ring-white" />
      <div className="absolute bottom-3 start-3 z-10 flex gap-2">
        <button type="button" onClick={() => setZoom((value) => Math.min(17, value + 1))} className="size-10 rounded-xl bg-white font-bold ring-1 ring-line">+</button>
        <button type="button" onClick={() => setZoom((value) => Math.max(11, value - 1))} className="size-10 rounded-xl bg-white font-bold ring-1 ring-line">−</button>
      </div>
    </div>
  );
}
