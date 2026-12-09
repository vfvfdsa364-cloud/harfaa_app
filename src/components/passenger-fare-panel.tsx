import { CloudRain, Compass, Gauge, LocateFixed, MapPin, Navigation, Route, Sun, ThermometerSun, Wind } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from "react";
import { CITIES, cityById, cityPoint } from "@/data/catalog";
import { cn } from "@/lib/cn";
import { arNum, iqd, norm } from "@/lib/format";
import { kmBetween, type Point } from "@/lib/geo";
import { getIraqWeather } from "@/lib/iraq-weather";
import {
  calculatePassengerFare,
  placesForCity,
  seasonalIraqWeather,
  type IraqPlace,
  type PassengerFareBreakdown,
  type RoadSurface,
  type WeatherCondition,
  type WeatherSnapshot,
} from "@/lib/passenger-fare";

export type PassengerTripSelection = {
  fromPoint: Point;
  fromLabel: string;
  toPoint: Point;
  toLabel: string;
  fare: PassengerFareBreakdown;
};

type Props = {
  tradeId: string;
  cityId: string;
  gpsPoint: Point | null;
  homePin: Point | null;
  onLocateGps: () => Promise<Point | null>;
  onTripChange: (selection: PassengerTripSelection) => void;
};

const ROAD_OPTIONS: { id: RoadSurface; label: string }[] = [
  { id: "auto", label: "تلقائي" },
  { id: "arterial", label: "شارع رئيسي" },
  { id: "urban_dense", label: "زحام وتقاطعات" },
  { id: "rough", label: "فرعي / وعر" },
];

const WEATHER_OVERRIDES: { id: WeatherCondition | "auto"; label: string }[] = [
  { id: "auto", label: "طقس حي تلقائي" },
  { id: "clear", label: "معتدل" },
  { id: "hot", label: "حار +40°" },
  { id: "extreme_heat", label: "لهيب +45°" },
  { id: "dust", label: "عاصفة غبار" },
  { id: "rain", label: "أمطار ومياه" },
];

function manualWeather(kind: WeatherCondition, base: WeatherSnapshot): WeatherSnapshot {
  if (kind === "rain") return { ...base, condition: "rain", rainMm: 4, label: "أمطار وتجمع مياه (يدوي)", source: "manual" };
  if (kind === "dust") return { ...base, condition: "dust", windKmh: 42, label: "عاصفة ترابية وغبار (يدوي)", source: "manual" };
  if (kind === "extreme_heat") return { ...base, condition: "extreme_heat", tempC: Math.max(46, base.tempC), label: `حرّ لاهب (${Math.max(46, base.tempC)}°م)`, source: "manual" };
  if (kind === "hot") return { ...base, condition: "hot", tempC: Math.max(41, base.tempC), label: `جو حار (${Math.max(41, base.tempC)}°م)`, source: "manual" };
  return { ...base, condition: "clear", tempC: Math.min(32, base.tempC), rainMm: 0, label: `طقس معتدل (${Math.min(32, base.tempC)}°م)`, source: "manual" };
}

function defaultDestinationFor(cityId: string, pickup: Point, tradeId: string): IraqPlace {
  const list = placesForCity(cityId, cityById(cityId)?.areas);
  if (tradeId === "car-airport") {
    const airport = list.find((p) => p.corridor === "airport");
    if (airport) return airport;
  }
  // اختر معلماً يبعد مسافة واضحة (3 إلى 14 كم) عن نقطة الانطلاق ليعرض مثالاً واقعياً فوراً
  const candidate = list.find((p) => {
    const d = kmBetween(pickup, p.point);
    return d >= 2.5 && d <= 16;
  });
  return (
    candidate ??
    list[1] ??
    list[0] ?? {
      id: `${cityId}-dest`,
      name: "مركز المدينة",
      cityId,
      point: { lat: pickup.lat + 0.045, lng: pickup.lng + 0.045 },
    }
  );
}

export function PassengerFarePanel({ tradeId, cityId, gpsPoint, homePin, onLocateGps, onTripChange }: Props) {
  const cityPlaces = useMemo(() => placesForCity(cityId, cityById(cityId)?.areas), [cityId]);
  const initialPickup = gpsPoint ?? homePin ?? cityPlaces[0]?.point ?? cityPoint(cityId);

  const [fromMode, setFromMode] = useState<"gps" | "place">(gpsPoint || homePin ? "gps" : "place");
  const [fromPlaceId, setFromPlaceId] = useState<string>(cityPlaces[0]?.id ?? "");
  const [destCityId, setDestCityId] = useState<string>(cityId);
  const [destQuery, setDestQuery] = useState("");
  const [destMapOpen, setDestMapOpen] = useState(false);
  const [customDestPoint, setCustomDestPoint] = useState<Point | null>(null);
  const [destPlaceId, setDestPlaceId] = useState<string>(() => defaultDestinationFor(cityId, initialPickup, tradeId).id);
  const [roadSurface, setRoadSurface] = useState<RoadSurface>("auto");
  const [weatherMode, setWeatherMode] = useState<WeatherCondition | "auto">("auto");
  const [liveWeather, setLiveWeather] = useState<WeatherSnapshot>(() => seasonalIraqWeather(cityId));
  const [showDetails, setShowDetails] = useState(false);
  const [locating, setLocating] = useState(false);
  const [clockTick, setClockTick] = useState(() => Date.now());

  // تحديث الساعة المحلية كل دقيقة لمزامنة ساعات الذروة تلقائياً
  useEffect(() => {
    const timer = window.setInterval(() => setClockTick(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // إعادة ضبط الوجهات الافتراضية عند تغيير المدينة أو نوع المركبة
  useEffect(() => {
    setDestCityId(cityId);
    const places = placesForCity(cityId, cityById(cityId)?.areas);
    setFromPlaceId(places[0]?.id ?? "");
    const pickup = gpsPoint ?? homePin ?? places[0]?.point ?? cityPoint(cityId);
    const nextDest = defaultDestinationFor(cityId, pickup, tradeId);
    setDestPlaceId(nextDest.id);
    setCustomDestPoint(null);
  }, [cityId, tradeId]);

  const fromPlace = cityPlaces.find((p) => p.id === fromPlaceId) ?? cityPlaces[0];
  const fromPoint: Point =
    fromMode === "gps" && (gpsPoint || homePin)
      ? (gpsPoint ?? homePin)!
      : fromPlace?.point ?? cityPoint(cityId);
  const fromLabel =
    fromMode === "gps" && (gpsPoint || homePin)
      ? gpsPoint
        ? "موقعي الحالي (GPS)"
        : "موقعي المحفوظ"
      : fromPlace?.name ?? "مركز المحافظة";

  const destPlaces = useMemo(() => placesForCity(destCityId, cityById(destCityId)?.areas), [destCityId]);
  const filteredDestPlaces = useMemo(() => {
    const q = norm(destQuery);
    if (!q) return destPlaces;
    return destPlaces.filter((p) => norm(p.name).includes(q));
  }, [destPlaces, destQuery]);

  const selectedDestPlace = destPlaces.find((p) => p.id === destPlaceId) ?? destPlaces[0];
  const destCityName = CITIES.find((c) => c.id === destCityId)?.name ?? "";
  const toPoint: Point = customDestPoint ?? selectedDestPlace?.point ?? cityPoint(destCityId);
  const toLabel = customDestPoint
    ? `نقطة محددة على الخريطة (${customDestPoint.lat.toFixed(4)}, ${customDestPoint.lng.toFixed(4)})`
    : destCityId !== cityId
      ? `${destCityName} · ${selectedDestPlace?.name ?? "المركز"}`
      : selectedDestPlace?.name ?? "الوجهة";

  // جلب الطقس الحي لنقطة الانطلاق من الخادم (مع احتياطي موسمي فوري)
  useEffect(() => {
    let active = true;
    setLiveWeather(seasonalIraqWeather(cityId));
    void getIraqWeather({ data: { lat: fromPoint.lat, lng: fromPoint.lng, cityId } })
      .then((snap) => {
        if (active && snap) setLiveWeather(snap);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [cityId, Math.round(fromPoint.lat * 10), Math.round(fromPoint.lng * 10)]);

  const effectiveWeather = useMemo(
    () => (weatherMode === "auto" ? liveWeather : manualWeather(weatherMode, liveWeather)),
    [weatherMode, liveWeather],
  );

  const fare = useMemo(
    () =>
      calculatePassengerFare({
        tradeId,
        cityId,
        from: fromPoint,
        to: toPoint,
        now: clockTick,
        weather: effectiveWeather,
        roadSurface,
      }),
    [tradeId, cityId, fromPoint, toPoint, clockTick, effectiveWeather, roadSurface],
  );

  const callbackRef = useRef(onTripChange);
  callbackRef.current = onTripChange;
  useEffect(() => {
    callbackRef.current({ fromPoint, fromLabel, toPoint, toLabel, fare });
  }, [fromPoint.lat, fromPoint.lng, fromLabel, toPoint.lat, toPoint.lng, toLabel, fare]);

  const WeatherIcon =
    fare.weather.condition === "rain"
      ? CloudRain
      : fare.weather.condition === "dust"
        ? Wind
        : fare.weather.condition === "extreme_heat" || fare.weather.condition === "hot"
          ? ThermometerSun
          : Sun;

  return (
    <section className="grid gap-2.5 rounded-2xl bg-[#f4f8fc] p-3 text-[#10233d] ring-1 ring-[#8eb4d4]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Route className="size-4 text-[#123a66]" />
          <p className="text-xs font-extrabold text-[#10233d]">
            {tradeId === "kia-cargo" ? "حاسبة الكروة الخوارزمية (كيا حمل)" : "حاسبة الكروة الخوارزمية لمركبات الركاب"}
          </p>
        </div>
        <span className="rounded-lg bg-[#123a66] px-2 py-0.5 text-[10px] font-bold text-[#f0c014]">
          مسافة · ذروة · طقس · شوارع
        </span>
      </div>

      {/* نقطة الانطلاق */}
      <div className="grid gap-1.5 rounded-xl bg-white p-2.5 ring-1 ring-[#8eb4d4]/70">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1 text-[11px] font-bold text-[#146c36]">
            <Navigation className="size-3.5" />
            نقطة الانطلاق
          </span>
          <button
            type="button"
            disabled={locating}
            onClick={async () => {
              setLocating(true);
              const pt = await onLocateGps();
              setLocating(false);
              if (pt) setFromMode("gps");
            }}
            className="flex items-center gap-1 rounded-lg bg-[#e7f1fa] px-2 py-1 text-[11px] font-bold text-[#123a66]"
          >
            <LocateFixed className="size-3" />
            <span>{locating ? "يتحدد…" : "استخدم GPS"}</span>
          </button>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setFromMode("gps")}
            disabled={!gpsPoint && !homePin}
            className={cn(
              "h-8 rounded-lg px-2 text-xs font-bold transition disabled:opacity-45",
              fromMode === "gps" && (gpsPoint || homePin) ? "bg-[#146c36] text-white" : "bg-[#f4f8fc] text-[#10233d] ring-1 ring-[#8eb4d4]/70",
            )}
          >
            {gpsPoint ? "موقعي الحالي ✓" : homePin ? "بيتي المحفوظ ✓" : "GPS غير مفعّل"}
          </button>
          <select
            aria-label="منطقة الانطلاق"
            value={fromPlaceId}
            onChange={(e) => {
              setFromPlaceId(e.target.value);
              setFromMode("place");
            }}
            className={cn(
              "h-8 rounded-lg px-2 text-xs font-bold outline-none ring-1",
              fromMode === "place" ? "bg-[#123a66] text-white ring-[#123a66]" : "bg-[#f4f8fc] text-[#10233d] ring-[#8eb4d4]/70",
            )}
          >
            {cityPlaces.map((p) => (
              <option key={p.id} value={p.id} className="bg-white text-[#10233d]">
                {p.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* نقطة الهدف / الوجهة */}
      <div className="grid gap-1.5 rounded-xl bg-white p-2.5 ring-1 ring-[#8eb4d4]/70">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1 text-[11px] font-bold text-[#9f1d1d]">
            <MapPin className="size-3.5" />
            نقطة الهدف (الوجهة)
          </span>
          <button
            type="button"
            onClick={() => setDestMapOpen((v) => !v)}
            className={cn(
              "flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition",
              destMapOpen ? "bg-[#146c36] text-white" : "bg-[#e7f1fa] text-[#123a66]",
            )}
          >
            <Compass className="size-3" />
            <span>{destMapOpen ? "إغلاق الخريطة" : "حدّد على الخريطة"}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <select
            aria-label="محافظة الوجهة"
            value={destCityId}
            onChange={(e) => {
              const nextCity = e.target.value;
              setDestCityId(nextCity);
              const nextList = placesForCity(nextCity, cityById(nextCity)?.areas);
              setDestPlaceId(nextList[0]?.id ?? "");
              setCustomDestPoint(null);
              setDestQuery("");
            }}
            className="h-9 rounded-lg bg-[#f4f8fc] px-2 text-xs font-bold text-[#10233d] outline-none ring-1 ring-[#8eb4d4]/70"
          >
            {CITIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.id === cityId ? `داخل ${c.name}` : `إلى ${c.name}`}
              </option>
            ))}
          </select>
          <input
            value={destQuery}
            onChange={(e) => setDestQuery(e.target.value)}
            placeholder="ابحث عن حي أو معلم…"
            className="h-9 rounded-lg bg-[#f4f8fc] px-2.5 text-xs font-medium text-[#10233d] outline-none ring-1 ring-[#8eb4d4]/70"
          />
        </div>

        <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
          {filteredDestPlaces.slice(0, 12).map((place) => {
            const active = !customDestPoint && selectedDestPlace?.id === place.id;
            return (
              <button
                key={place.id}
                type="button"
                onClick={() => {
                  setDestPlaceId(place.id);
                  setCustomDestPoint(null);
                }}
                className={cn(
                  "h-8 shrink-0 rounded-lg px-2.5 text-xs font-bold transition",
                  active ? "bg-[#123a66] text-white shadow-xs" : "bg-[#e7f1fa] text-[#10233d] ring-1 ring-[#8eb4d4]/60",
                )}
              >
                {place.name}
              </button>
            );
          })}
        </div>

        {destMapOpen && (
          <MiniDestMap
            center={toPoint}
            onMove={(pt) => setCustomDestPoint(pt)}
          />
        )}
      </div>

      {/* بطاقة نتيجة الخوارزمية */}
      <div className="rounded-2xl bg-[#10233d] p-3 text-white shadow-sm">
        <div className="flex items-end justify-between gap-2">
          <div>
            <p className="text-[11px] font-medium text-white/75">الكروة المحسوبة خوارزمياً</p>
            <p className="mt-0.5 text-2xl font-extrabold tabular-nums text-[#f0c014]">{iqd(fare.recommended)}</p>
          </div>
          <div className="text-end">
            <p className="text-xs font-bold tabular-nums text-white">{arNum(fare.roadKm, 1)} كم عبر الشوارع</p>
            <p className="text-[11px] tabular-nums text-white/75">الوقت التقديري: ~{arNum(fare.etaMinutes)} دقيقة</p>
          </div>
        </div>

        <div className="mt-2.5 grid gap-1.5 border-t border-white/15 pt-2 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-white/85">
              <Gauge className={cn("size-3.5 shrink-0", fare.traffic.isRush ? "text-[#f0c014]" : "text-emerald-400")} />
              <span>{fare.traffic.label}</span>
            </span>
            <span className={cn("font-bold tabular-nums", fare.traffic.isRush ? "text-[#f0c014]" : "text-emerald-300")}>
              ×{fare.traffic.multiplier.toFixed(2)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-white/85">
              <WeatherIcon className="size-3.5 shrink-0 text-sky-300" />
              <span>{fare.weather.label}</span>
            </span>
            <span className="font-bold tabular-nums text-sky-200">
              {fare.weatherMultiplier > 1 ? `+${Math.round((fare.weatherMultiplier - 1) * 100)}٪` : "اعتيادي"}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-white/85">
              <Route className="size-3.5 shrink-0 text-amber-300" />
              <span>{fare.road.label}</span>
            </span>
            <span className="font-bold tabular-nums text-amber-200">
              {fare.road.multiplier > 1 ? `+${Math.round((fare.road.multiplier - 1) * 100)}٪` : "انسيابي"}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowDetails((v) => !v)}
          className="mt-2.5 flex w-full items-center justify-between rounded-xl bg-white/10 px-2.5 py-1.5 text-[11px] font-bold text-white/90"
        >
          <span>{showDetails ? "إخفاء تفاصيل المعادلة وضبط الطريق/الطقس" : "تفاصيل احتساب الخوارزمية · ضبط الشارع والطقس"}</span>
          <span>{showDetails ? "▲" : "▼"}</span>
        </button>

        {showDetails && (
          <div className="mt-2 grid gap-2 rounded-xl bg-white/10 p-2.5 text-[11px] text-white/90">
            <div className="grid gap-1">
              <Row label="فتح العداد وبداية المشوار" value={iqd(fare.flagFallCost)} />
              <Row label={`المسافة (${arNum(fare.roadKm, 1)} كم · مباشرة ${arNum(fare.directKm, 1)} كم)`} value={iqd(fare.distanceCost)} />
              <Row label={`الوقت والانتظار بالزحام (${arNum(fare.etaMinutes)} د)`} value={iqd(fare.timeCost)} />
              {fare.airportFee > 0 && <Row label="رسوم مسار المطار" value={iqd(fare.airportFee)} />}
              {fare.trafficSurcharge > 0 && <Row label="تعديل ساعات الذروة والزحام" value={`+${iqd(fare.trafficSurcharge)}`} />}
              {fare.weatherSurcharge > 0 && <Row label="تعديل طقس العراق والتبريد/المطر" value={`+${iqd(fare.weatherSurcharge)}`} />}
              {fare.roadSurcharge > 0 && <Row label="تعديل الشوارع والجسور والسيطرات" value={`+${iqd(fare.roadSurcharge)}`} />}
            </div>

            <div className="border-t border-white/15 pt-2">
              <p className="mb-1 text-[10px] font-bold text-white/75">طبيعة الشارع والمسار:</p>
              <div className="grid grid-cols-2 gap-1">
                {ROAD_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRoadSurface(opt.id)}
                    className={cn(
                      "h-7 rounded-lg px-2 text-[11px] font-bold transition",
                      roadSurface === opt.id ? "bg-[#f0c014] text-[#10233d]" : "bg-white/10 text-white",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="border-t border-white/15 pt-2">
              <p className="mb-1 text-[10px] font-bold text-white/75">حالة الطقس الحالية في منطقتك:</p>
              <div className="grid grid-cols-3 gap-1">
                {WEATHER_OVERRIDES.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setWeatherMode(opt.id)}
                    className={cn(
                      "h-7 rounded-lg px-1.5 text-[10px] font-bold transition",
                      weatherMode === opt.id ? "bg-[#f0c014] text-[#10233d]" : "bg-white/10 text-white",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-white/80">{label}</span>
      <span className="font-bold tabular-nums text-white">{value}</span>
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

function MiniDestMap({ center, onMove }: { center: Point; onMove: (pt: Point) => void }) {
  const [zoom, setZoom] = useState(13);
  const drag = useRef<{ x: number; y: number; lat: number; lng: number; zoom: number } | null>(null);

  function start(e: ReactPointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest("button")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, lat: center.lat, lng: center.lng, zoom };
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
  }

  function wheel(e: ReactWheelEvent<HTMLDivElement>) {
    e.preventDefault();
    setZoom((v) => (e.deltaY < 0 ? Math.min(16, v + 1) : Math.max(11, v - 1)));
  }

  const z = zoom;
  const cx = tileX(center.lng, z);
  const cy = tileY(center.lat, z);
  const span = 2 ** z;
  const tiles = [];
  for (let row = -1; row <= 1; row += 1) {
    for (let col = -1; col <= 1; col += 1) {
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
      className="relative h-44 cursor-grab touch-none select-none overflow-hidden rounded-xl bg-[#d7e3c8] ring-1 ring-[#8eb4d4] active:cursor-grabbing"
    >
      {tiles.map((tile) => (
        <img
          key={tile.key}
          alt=""
          draggable={false}
          src={`/tiles/${z}/${tile.x}/${tile.y}`}
          className="pointer-events-none absolute size-64 max-w-none"
          style={{ left: `calc(50% + ${tile.left}px)`, top: `calc(50% + ${tile.top}px)` }}
        />
      ))}
      <div className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-full">
        <div className="flex size-8 items-center justify-center rounded-full bg-[#9f1d1d] text-white shadow-md ring-2 ring-white">
          <MapPin className="size-4" />
        </div>
      </div>
      <div className="pointer-events-none absolute inset-x-2 top-2 z-10 flex justify-center">
        <span className="rounded-full bg-[#10233d]/85 px-2.5 py-0.5 text-[10px] font-bold text-white">
          اسحب الخريطة لتحديد نقطة الهدف بدقة
        </span>
      </div>
      <div onPointerDown={(e) => e.stopPropagation()} className="absolute bottom-2 start-2 z-20 flex gap-1">
        <button
          type="button"
          aria-label="تكبير"
          onClick={() => setZoom((v) => Math.min(16, v + 1))}
          className="size-7 rounded-lg bg-white text-xs font-bold text-[#10233d] shadow ring-1 ring-line"
        >
          +
        </button>
        <button
          type="button"
          aria-label="تصغير"
          onClick={() => setZoom((v) => Math.max(11, v - 1))}
          className="size-7 rounded-lg bg-white text-xs font-bold text-[#10233d] shadow ring-1 ring-line"
        >
          −
        </button>
      </div>
    </div>
  );
}
