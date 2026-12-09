export type Point = { lat: number; lng: number };

function haversineKm(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(s)));
}

const GOV_CENTER: Record<string, Point> = {
  baghdad: { lat: 33.3152, lng: 44.3661 },
  basra: { lat: 30.5085, lng: 47.7804 },
  nineveh: { lat: 36.335, lng: 43.1189 },
  erbil: { lat: 36.1911, lng: 44.0092 },
  sulaymaniyah: { lat: 35.557, lng: 45.4356 },
  duhok: { lat: 36.8671, lng: 42.9885 },
  kirkuk: { lat: 35.4681, lng: 44.3922 },
  najaf: { lat: 32.0, lng: 44.3333 },
  karbala: { lat: 32.616, lng: 44.0249 },
  babylon: { lat: 32.4833, lng: 44.4333 },
  anbar: { lat: 33.4206, lng: 43.3078 },
  diyala: { lat: 33.7486, lng: 44.6436 },
  wasit: { lat: 32.5128, lng: 45.8182 },
  saladin: { lat: 34.5983, lng: 43.678 },
  dhiqar: { lat: 31.0439, lng: 46.2573 },
  maysan: { lat: 31.835, lng: 47.1448 },
  muthanna: { lat: 31.3167, lng: 45.2833 },
  qadisiyyah: { lat: 31.9892, lng: 44.9247 },
  halabja: { lat: 35.1778, lng: 45.9861 },
};

export type WeatherCondition = "clear" | "hot" | "extreme_heat" | "dust" | "rain";
export type RoadSurface = "auto" | "arterial" | "urban_dense" | "rough";

export type WeatherSnapshot = {
  condition: WeatherCondition;
  tempC: number;
  windKmh: number;
  rainMm: number;
  label: string;
  source: "live" | "seasonal" | "manual";
};

export type TrafficAnalysis = {
  band: "morning_rush" | "midday_rush" | "evening_rush" | "night" | "weekend_peak" | "normal" | "calm";
  label: string;
  multiplier: number;
  avgSpeedKmh: number;
  baghdadHour: number;
  isWorkday: boolean;
  isRush: boolean;
};

export type RoadAnalysis = {
  surface: Exclude<RoadSurface, "auto">;
  label: string;
  tortuosity: number;
  multiplier: number;
  crossesTigris: boolean;
  bridgeDelayMin: number;
  checkpointDelayMin: number;
  isIntercity: boolean;
};

export type PassengerTariff = {
  tradeId: string;
  name: string;
  flagFall: number;
  perKm: number;
  perMin: number;
  minFare: number;
  roundStep: number;
  airportBonus: number;
  intercityDiscount: number;
};

export type PassengerFareBreakdown = {
  tradeId: string;
  directKm: number;
  roadKm: number;
  etaMinutes: number;
  recommended: number;
  eco: number;
  priority: number;
  flagFallCost: number;
  distanceCost: number;
  timeCost: number;
  weatherMultiplier: number;
  weatherSurcharge: number;
  trafficSurcharge: number;
  roadSurcharge: number;
  airportFee: number;
  traffic: TrafficAnalysis;
  weather: WeatherSnapshot;
  road: RoadAnalysis;
  factorsSummary: string[];
};

export type IraqPlace = {
  id: string;
  name: string;
  cityId: string;
  point: Point;
  corridor?: "dense" | "airport" | "suburb";
};

const PASSENGER_TARIFFS: Record<string, PassengerTariff> = {
  "car-taxi": {
    tradeId: "car-taxi",
    name: "سائق تكسي",
    flagFall: 2000,
    perKm: 550,
    perMin: 110,
    minFare: 3500,
    roundStep: 500,
    airportBonus: 4000,
    intercityDiscount: 0.88,
  },
  "car-kia": {
    tradeId: "car-kia",
    name: "سائق كيا",
    flagFall: 3000,
    perKm: 700,
    perMin: 130,
    minFare: 5000,
    roundStep: 500,
    airportBonus: 5000,
    intercityDiscount: 0.86,
  },
  "car-airport": {
    tradeId: "car-airport",
    name: "سائق توصيل مطار",
    flagFall: 8000,
    perKm: 850,
    perMin: 150,
    minFare: 15000,
    roundStep: 1000,
    airportBonus: 5000,
    intercityDiscount: 0.9,
  },
  "car-private": {
    tradeId: "car-private",
    name: "سائق سيارة خاصة",
    flagFall: 4500,
    perKm: 800,
    perMin: 165,
    minFare: 8000,
    roundStep: 500,
    airportBonus: 5000,
    intercityDiscount: 0.88,
  },
  "car-wedding": {
    tradeId: "car-wedding",
    name: "سائق مناسبات",
    flagFall: 25000,
    perKm: 1200,
    perMin: 250,
    minFare: 40000,
    roundStep: 1000,
    airportBonus: 0,
    intercityDiscount: 0.92,
  },
  "bus-coaster": {
    tradeId: "bus-coaster",
    name: "سائق كوستر",
    flagFall: 15000,
    perKm: 1350,
    perMin: 220,
    minFare: 25000,
    roundStep: 1000,
    airportBonus: 8000,
    intercityDiscount: 0.84,
  },
  "bus-coach": {
    tradeId: "bus-coach",
    name: "سائق حافلة",
    flagFall: 45000,
    perKm: 2100,
    perMin: 320,
    minFare: 75000,
    roundStep: 5000,
    airportBonus: 15000,
    intercityDiscount: 0.78,
  },
  "bus-school": {
    tradeId: "bus-school",
    name: "سائق نقل مدارس",
    flagFall: 6000,
    perKm: 850,
    perMin: 140,
    minFare: 10000,
    roundStep: 500,
    airportBonus: 0,
    intercityDiscount: 0.9,
  },
  "kia-cargo": {
    tradeId: "kia-cargo",
    name: "كيا حمل",
    flagFall: 5000,
    perKm: 950,
    perMin: 140,
    minFare: 8000,
    roundStep: 500,
    airportBonus: 5000,
    intercityDiscount: 0.85,
  },
};

/** إحداثيات دقيقة لأحياء ومعالم بغداد والمحافظات العراقية لحساب المسافة الفعلية بدقة عالية. */
export const IRAQ_LANDMARKS: IraqPlace[] = [
  // بغداد - الرصافة والكرخ والمطار
  { id: "bgw-karrada", name: "الكرادة", cityId: "baghdad", point: { lat: 33.3045, lng: 44.4267 }, corridor: "dense" },
  { id: "bgw-mansour", name: "المنصور", cityId: "baghdad", point: { lat: 33.3147, lng: 44.3422 }, corridor: "dense" },
  { id: "bgw-tahrir", name: "ساحة التحرير / الشورجة", cityId: "baghdad", point: { lat: 33.3282, lng: 44.4094 }, corridor: "dense" },
  { id: "bgw-jadriya", name: "الجادرية / جامعة بغداد", cityId: "baghdad", point: { lat: 33.2782, lng: 44.3834 }, corridor: "dense" },
  { id: "bgw-airport", name: "مطار بغداد الدولي", cityId: "baghdad", point: { lat: 33.2625, lng: 44.2346 }, corridor: "airport" },
  { id: "bgw-adhamiya", name: "الأعظمية", cityId: "baghdad", point: { lat: 33.3722, lng: 44.3649 }, corridor: "dense" },
  { id: "bgw-kadhimiya", name: "الكاظمية", cityId: "baghdad", point: { lat: 33.3799, lng: 44.3378 }, corridor: "dense" },
  { id: "bgw-sadr", name: "مدينة الصدر", cityId: "baghdad", point: { lat: 33.3835, lng: 44.4586 }, corridor: "dense" },
  { id: "bgw-zayouna", name: "زيونة", cityId: "baghdad", point: { lat: 33.3324, lng: 44.4525 }, corridor: "dense" },
  { id: "bgw-new-baghdad", name: "بغداد الجديدة", cityId: "baghdad", point: { lat: 33.3072, lng: 44.4694 }, corridor: "dense" },
  { id: "bgw-dora", name: "الدورة", cityId: "baghdad", point: { lat: 33.2462, lng: 44.3941 }, corridor: "suburb" },
  { id: "bgw-saydiya", name: "السيدية", cityId: "baghdad", point: { lat: 33.2571, lng: 44.3548 }, corridor: "suburb" },
  { id: "bgw-bayaa", name: "البياع", cityId: "baghdad", point: { lat: 33.2738, lng: 44.3401 }, corridor: "dense" },
  { id: "bgw-amiriya", name: "العامرية", cityId: "baghdad", point: { lat: 33.2975, lng: 44.2943 }, corridor: "suburb" },
  { id: "bgw-ghazaliya", name: "الغزالية", cityId: "baghdad", point: { lat: 33.3398, lng: 44.2744 }, corridor: "suburb" },
  { id: "bgw-jamia", name: "حي الجامعة", cityId: "baghdad", point: { lat: 33.3189, lng: 44.3168 }, corridor: "dense" },
  { id: "bgw-yarmouk", name: "اليرموك", cityId: "baghdad", point: { lat: 33.3021, lng: 44.3348 }, corridor: "dense" },
  { id: "bgw-harithiya", name: "الحارثية", cityId: "baghdad", point: { lat: 33.3075, lng: 44.3611 }, corridor: "dense" },
  { id: "bgw-salihiya", name: "الصالحية / كرادة مريم", cityId: "baghdad", point: { lat: 33.3212, lng: 44.3832 }, corridor: "dense" },
  { id: "bgw-jihad", name: "حي الجهاد", cityId: "baghdad", point: { lat: 33.2752, lng: 44.2932 }, corridor: "suburb" },
  { id: "bgw-shula", name: "الشعلة", cityId: "baghdad", point: { lat: 33.3772, lng: 44.2839 }, corridor: "dense" },
  { id: "bgw-hurriya", name: "الحرية", cityId: "baghdad", point: { lat: 33.3615, lng: 44.3156 }, corridor: "dense" },
  { id: "bgw-shaab", name: "الشعب", cityId: "baghdad", point: { lat: 33.4139, lng: 44.4158 }, corridor: "dense" },
  { id: "bgw-zaafaraniya", name: "الزعفرانية", cityId: "baghdad", point: { lat: 33.2471, lng: 44.4682 }, corridor: "suburb" },
  { id: "bgw-mashtal", name: "المشتل", cityId: "baghdad", point: { lat: 33.3186, lng: 44.4875 }, corridor: "suburb" },
  { id: "bgw-kuraat", name: "الكريعات", cityId: "baghdad", point: { lat: 33.3958, lng: 44.3492 }, corridor: "suburb" },
  { id: "bgw-abu-ghraib", name: "أبو غريب", cityId: "baghdad", point: { lat: 33.3052, lng: 44.1851 }, corridor: "suburb" },
  { id: "bgw-mahmoudiya", name: "المحمودية", cityId: "baghdad", point: { lat: 33.0636, lng: 44.3556 }, corridor: "suburb" },
  { id: "bgw-yousifiya", name: "اليوسفية", cityId: "baghdad", point: { lat: 33.0781, lng: 44.2481 }, corridor: "suburb" },
  { id: "bgw-latifiya", name: "اللطيفية", cityId: "baghdad", point: { lat: 32.9681, lng: 44.3551 }, corridor: "suburb" },
  // البصرة
  { id: "bsr-ashar", name: "العشار", cityId: "basra", point: { lat: 30.5145, lng: 47.8369 }, corridor: "dense" },
  { id: "bsr-jazair", name: "الجزائر", cityId: "basra", point: { lat: 30.5061, lng: 47.8212 }, corridor: "dense" },
  { id: "bsr-zubair", name: "الزبير", cityId: "basra", point: { lat: 30.3894, lng: 47.7019 }, corridor: "suburb" },
  { id: "bsr-maqal", name: "المعقل", cityId: "basra", point: { lat: 30.5565, lng: 47.7867 }, corridor: "suburb" },
  { id: "bsr-airport", name: "مطار البصرة الدولي", cityId: "basra", point: { lat: 30.5491, lng: 47.6621 }, corridor: "airport" },
  { id: "bsr-tanuma", name: "التنومة / شط العرب", cityId: "basra", point: { lat: 30.5252, lng: 47.8568 }, corridor: "dense" },
  // أربيل
  { id: "ebl-citadel", name: "مركز أربيل / القلعة", cityId: "erbil", point: { lat: 36.1911, lng: 44.0092 }, corridor: "dense" },
  { id: "ebl-ankawa", name: "عينكاوة", cityId: "erbil", point: { lat: 36.2286, lng: 43.9936 }, corridor: "dense" },
  { id: "ebl-airport", name: "مطار أربيل الدولي", cityId: "erbil", point: { lat: 36.2376, lng: 43.9632 }, corridor: "airport" },
  { id: "ebl-60", name: "شارع 60 / الإسكان", cityId: "erbil", point: { lat: 36.1852, lng: 44.0315 }, corridor: "dense" },
  // نينوى / الموصل
  { id: "nin-center", name: "الموصل الجديدة / الدواسة", cityId: "nineveh", point: { lat: 36.335, lng: 43.1189 }, corridor: "dense" },
  { id: "nin-zahraa", name: "الزهراء / الساحل الأيسر", cityId: "nineveh", point: { lat: 36.3645, lng: 43.1842 }, corridor: "dense" },
  { id: "nin-yunus", name: "النبي يونس", cityId: "nineveh", point: { lat: 36.3489, lng: 43.1573 }, corridor: "dense" },
  // النجف
  { id: "njf-center", name: "مركز النجف / حي الأمير", cityId: "najaf", point: { lat: 32.0052, lng: 44.3355 }, corridor: "dense" },
  { id: "njf-kufa", name: "الكوفة", cityId: "najaf", point: { lat: 32.0308, lng: 44.4004 }, corridor: "dense" },
  { id: "njf-airport", name: "مطار النجف الدولي", cityId: "najaf", point: { lat: 31.9896, lng: 44.4043 }, corridor: "airport" },
  // كربلاء
  { id: "kbl-center", name: "مركز كربلاء / حي الحسين", cityId: "karbala", point: { lat: 32.616, lng: 44.0249 }, corridor: "dense" },
  { id: "kbl-hur", name: "الحر", cityId: "karbala", point: { lat: 32.6251, lng: 43.9628 }, corridor: "suburb" },
  { id: "kbl-hindiya", name: "الهندية (طويريج)", cityId: "karbala", point: { lat: 32.5467, lng: 44.2225 }, corridor: "suburb" },
  // السليمانية وكركوك وبابل والأنبار
  { id: "sly-salim", name: "شارع سالم / مركز السليمانية", cityId: "sulaymaniyah", point: { lat: 35.557, lng: 45.4356 }, corridor: "dense" },
  { id: "sly-airport", name: "مطار السليمانية الدولي", cityId: "sulaymaniyah", point: { lat: 35.5608, lng: 45.3147 }, corridor: "airport" },
  { id: "krk-center", name: "كركوك / تسعين والواسطي", cityId: "kirkuk", point: { lat: 35.4681, lng: 44.3922 }, corridor: "dense" },
  { id: "bbl-hilla", name: "الحلة / مركز بابل", cityId: "babylon", point: { lat: 32.4833, lng: 44.4333 }, corridor: "dense" },
  { id: "anb-ramadi", name: "الرمادي", cityId: "anbar", point: { lat: 33.4206, lng: 43.3078 }, corridor: "suburb" },
  { id: "anb-fallujah", name: "الفلوجة", cityId: "anbar", point: { lat: 33.3491, lng: 43.7859 }, corridor: "suburb" },
];

export function placesForCity(cityId: string, extraAreas: string[] = []): IraqPlace[] {
  const exact = IRAQ_LANDMARKS.filter((place) => place.cityId === cityId);
  const center = GOV_CENTER[cityId] ?? GOV_CENTER.baghdad!;
  if (extraAreas.length === 0) {
    if (exact.length > 0) return exact;
    return [{ id: `${cityId}-center`, name: "مركز المحافظة", cityId, point: center, corridor: "dense" }];
  }
  const known = new Set(exact.map((p) => p.name));
  const extra: IraqPlace[] = [];
  for (let i = 0; i < extraAreas.length; i += 1) {
    const area = extraAreas[i]!;
    if (known.has(area) || exact.some((p) => p.name.includes(area))) continue;
    const angle = ((i * 47 + 19) % 360) * (Math.PI / 180);
    const radiusKm = 2.2 + (i % 6) * 1.35;
    const dLat = (radiusKm / 111) * Math.cos(angle);
    const dLng = (radiusKm / (111 * Math.cos((center.lat * Math.PI) / 180))) * Math.sin(angle);
    extra.push({
      id: `${cityId}-area-${i}`,
      name: area,
      cityId,
      point: {
        lat: Math.round((center.lat + dLat) * 1e5) / 1e5,
        lng: Math.round((center.lng + dLng) * 1e5) / 1e5,
      },
      corridor: i < 3 ? "dense" : "suburb",
    });
  }
  return [...exact, ...extra];
}

export function tariffForPassengerTrade(tradeId: string): PassengerTariff {
  return PASSENGER_TARIFFS[tradeId] ?? PASSENGER_TARIFFS["car-taxi"]!;
}

/** خط نهر دجلة التقريبي داخل بغداد لاكتشاف عبور الجسور بين الكرخ والرصافة. */
function tigrisLngAtBaghdadLat(lat: number): number {
  const anchors: [number, number][] = [
    [33.43, 44.342],
    [33.38, 44.355],
    [33.35, 44.374],
    [33.32, 44.395],
    [33.29, 44.382],
    [33.26, 44.411],
    [33.22, 44.442],
  ];
  if (lat >= anchors[0]![0]) return anchors[0]![1];
  if (lat <= anchors[anchors.length - 1]![0]) return anchors[anchors.length - 1]![1];
  for (let i = 0; i < anchors.length - 1; i += 1) {
    const [latA, lngA] = anchors[i]!;
    const [latB, lngB] = anchors[i + 1]!;
    if (lat <= latA && lat >= latB) {
      const t = (latA - lat) / Math.max(0.0001, latA - latB);
      return lngA + (lngB - lngA) * t;
    }
  }
  return 44.39;
}

export function isInsideBaghdadMetro(point: Point): boolean {
  return point.lat >= 33.14 && point.lat <= 33.49 && point.lng >= 44.14 && point.lng <= 44.58;
}

export function crossesBaghdadTigris(from: Point, to: Point): boolean {
  if (!isInsideBaghdadMetro(from) || !isInsideBaghdadMetro(to)) return false;
  const fromSide = from.lng - tigrisLngAtBaghdadLat(from.lat);
  const toSide = to.lng - tigrisLngAtBaghdadLat(to.lat);
  if (Math.abs(fromSide) < 0.004 || Math.abs(toSide) < 0.004) return false;
  return (fromSide < 0 && toSide > 0) || (fromSide > 0 && toSide < 0);
}

function isNearAirport(point: Point): boolean {
  const airports = IRAQ_LANDMARKS.filter((p) => p.corridor === "airport");
  return airports.some((ap) => haversineKm(point, ap.point) <= 4.5);
}

function isBaghdadDenseCore(point: Point): boolean {
  const baghdadCenter = { lat: 33.325, lng: 44.39 };
  return haversineKm(point, baghdadCenter) <= 9.5;
}

/** قراءة ساعة ويوم بغداد بدقة (توقيت العراق Asia/Baghdad). */
export function baghdadClock(now = Date.now()) {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Baghdad",
    hour: "numeric",
    minute: "numeric",
    month: "numeric",
    weekday: "short",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  const hour = Number(parts.hour ?? 12);
  const minute = Number(parts.minute ?? 0);
  const month = Number(parts.month ?? 6);
  const weekday = String(parts.weekday ?? "Sun");
  const isWeekend = weekday === "Fri" || weekday === "Sat";
  return { hour, minute, month, weekday, isWorkday: !isWeekend, decimalHour: hour + minute / 60 };
}

const MAJOR_CONGESTION_CITIES = new Set(["basra", "erbil", "nineveh", "karbala", "najaf", "sulaymaniyah", "kirkuk"]);

/** خوارزمية ساعات الذروة والزحامات في بغداد والعراق. */
export function iraqTrafficProfile(cityId: string, now = Date.now()): TrafficAnalysis {
  const { hour, decimalHour, isWorkday, weekday } = baghdadClock(now);
  const isBaghdad = cityId === "baghdad";
  const isMajor = MAJOR_CONGESTION_CITIES.has(cityId);

  // فجر / منتصف الليل (23:30 - 05:00)
  if (decimalHour >= 23.5 || decimalHour < 5) {
    return {
      band: "night",
      label: isBaghdad ? "ساعات متأخرة ليلاً في بغداد" : "ساعات متأخرة ليلاً",
      multiplier: isBaghdad ? 1.22 : 1.18,
      avgSpeedKmh: isBaghdad ? 44 : 50,
      baghdadHour: hour,
      isWorkday,
      isRush: false,
    };
  }

  // عطلة الجمعة والسبت
  if (!isWorkday) {
    if (weekday === "Fri" && decimalHour >= 5 && decimalHour < 12.5) {
      return {
        band: "calm",
        label: "صباح الجمعة · شوارع انسيابية",
        multiplier: 1.0,
        avgSpeedKmh: isBaghdad ? 46 : 52,
        baghdadHour: hour,
        isWorkday,
        isRush: false,
      };
    }
    if (decimalHour >= 17 && decimalHour < 22) {
      return {
        band: "weekend_peak",
        label: isBaghdad ? "زحام مساء العطلة والأسواق ببغداد" : "زحام مساء العطلة والأسواق",
        multiplier: isBaghdad ? 1.2 : isMajor ? 1.14 : 1.08,
        avgSpeedKmh: isBaghdad ? 24 : 32,
        baghdadHour: hour,
        isWorkday,
        isRush: true,
      };
    }
    return {
      band: "normal",
      label: "حركة مرور اعتيادية",
      multiplier: isBaghdad ? 1.06 : 1.0,
      avgSpeedKmh: isBaghdad ? 36 : 44,
      baghdadHour: hour,
      isWorkday,
      isRush: false,
    };
  }

  // أيام الدوام الرسمية (الأحد - الخميس)
  if (decimalHour >= 7 && decimalHour < 9.75) {
    return {
      band: "morning_rush",
      label: isBaghdad ? "ذروة الصباح والدوام في بغداد" : "ذروة الصباح والدوام",
      multiplier: isBaghdad ? 1.35 : isMajor ? 1.22 : 1.14,
      avgSpeedKmh: isBaghdad ? 17 : isMajor ? 24 : 30,
      baghdadHour: hour,
      isWorkday,
      isRush: true,
    };
  }

  if (decimalHour >= 12.75 && decimalHour < 15.5) {
    return {
      band: "midday_rush",
      label: isBaghdad ? "ذروة خروج الدوام والمدارس ببغداد" : "ذروة خروج الدوام والظهر",
      multiplier: isBaghdad ? 1.4 : isMajor ? 1.25 : 1.16,
      avgSpeedKmh: isBaghdad ? 15 : isMajor ? 22 : 28,
      baghdadHour: hour,
      isWorkday,
      isRush: true,
    };
  }

  if (decimalHour >= 17.5 && decimalHour < 21.5) {
    return {
      band: "evening_rush",
      label: isBaghdad ? "ذروة المساء وزحام الكرادة والمنصور" : "ذروة المساء والأسواق",
      multiplier: isBaghdad ? 1.32 : isMajor ? 1.22 : 1.14,
      avgSpeedKmh: isBaghdad ? 18 : isMajor ? 25 : 31,
      baghdadHour: hour,
      isWorkday,
      isRush: true,
    };
  }

  return {
    band: "normal",
    label: isBaghdad ? "زحام بغداد الاعتيادي" : "حركة مرور انسيابية",
    multiplier: isBaghdad ? 1.1 : isMajor ? 1.04 : 1.0,
    avgSpeedKmh: isBaghdad ? 30 : isMajor ? 38 : 44,
    baghdadHour: hour,
    isWorkday,
    isRush: false,
  };
}

/** نموذج مناخ العراق الموسمي الاحتياطي في حال تعذر جلب الطقس الحي. */
export function seasonalIraqWeather(cityId: string, now = Date.now()): WeatherSnapshot {
  const { month, hour } = baghdadClock(now);
  const southHot = cityId === "basra" || cityId === "dhiqar" || cityId === "maysan" || cityId === "muthanna" || cityId === "baghdad" || cityId === "najaf" || cityId === "karbala" || cityId === "babylon" || cityId === "wasit" || cityId === "qadisiyyah";
  const northCool = cityId === "erbil" || cityId === "sulaymaniyah" || cityId === "duhok" || cityId === "halabja";

  // متوسط الحرارة اليومي حسب الشهر في العراق
  const monthlyNoonC = [15, 18, 23, 30, 37, 44, 47, 47, 42, 34, 24, 17][Math.max(0, Math.min(11, month - 1))] ?? 30;
  const regionOffset = cityId === "basra" ? 2 : northCool ? -6 : southHot ? 1 : -1;
  const diurnalOffset = hour >= 11 && hour <= 17 ? 0 : hour >= 8 && hour <= 20 ? -5 : -11;
  const tempC = Math.round(monthlyNoonC + regionOffset + diurnalOffset);

  if (tempC >= 45) {
    return { condition: "extreme_heat", tempC, windKmh: 16, rainMm: 0, label: `حرّ لاهب (${tempC}°م)`, source: "seasonal" };
  }
  if (tempC >= 39) {
    return { condition: "hot", tempC, windKmh: 14, rainMm: 0, label: `طقس حار (${tempC}°م)`, source: "seasonal" };
  }
  return { condition: "clear", tempC, windKmh: 11, rainMm: 0, label: `طقس معتدل (${tempC}°م)`, source: "seasonal" };
}

export function weatherImpact(weather: WeatherSnapshot, cityId: string) {
  const isBaghdad = cityId === "baghdad";
  switch (weather.condition) {
    case "rain":
      return { multiplier: isBaghdad ? 1.24 : 1.2, speedFactor: 0.72, tag: isBaghdad ? "أمطار وتجمع مياه بشوارع بغداد" : "أمطار وتباطؤ الشوارع" };
    case "dust":
      return { multiplier: 1.18, speedFactor: 0.78, tag: "عاصفة ترابية / غبار كثيف" };
    case "extreme_heat":
      return { multiplier: 1.14, speedFactor: 0.92, tag: `حرّ شديد (${weather.tempC}°م) وتبريد مستمر` };
    case "hot":
      return { multiplier: 1.07, speedFactor: 0.96, tag: `جو حار (${weather.tempC}°م)` };
    default:
      return { multiplier: 1.0, speedFactor: 1.0, tag: `طقس صافٍ (${weather.tempC}°م)` };
  }
}

/** تحليل شوارع العراق، انحناء المسار، عبور جسور دجلة والسيطرات. */
export function analyzeIraqRoad(from: Point, to: Point, cityId: string, requestedSurface: RoadSurface = "auto"): RoadAnalysis {
  const directKm = haversineKm(from, to);
  const isIntercity = directKm >= 32;
  const crossesTigris = crossesBaghdadTigris(from, to);
  const inBaghdadCore = cityId === "baghdad" && (isBaghdadDenseCore(from) || isBaghdadDenseCore(to));

  let surface: Exclude<RoadSurface, "auto">;
  if (requestedSurface !== "auto") {
    surface = requestedSurface;
  } else if (isIntercity) {
    surface = "arterial";
  } else if (crossesTigris || inBaghdadCore) {
    surface = "urban_dense";
  } else {
    surface = "arterial";
  }

  // معامل تعرج الشوارع الفعلي نسبة للمسافة المستقيمة
  let tortuosity = isIntercity ? 1.18 : 1.26;
  if (surface === "urban_dense") tortuosity = directKm < 6 ? 1.36 : 1.3;
  if (surface === "rough") tortuosity = 1.38;
  if (crossesTigris) tortuosity += 0.06;

  // تأخير الجسور والسيطرات وتقاطعات الشوارع العراقية بالدقائق
  const bridgeDelayMin = crossesTigris ? 9 : 0;
  const checkpointDelayMin = isIntercity ? 10 : surface === "rough" ? 6 : surface === "urban_dense" ? 4 : 2;

  const multiplier =
    surface === "rough" ? 1.16 : surface === "urban_dense" ? (crossesTigris ? 1.1 : 1.05) : 1.0;

  const label =
    surface === "rough"
      ? "شوارع فرعية / وعرة أو أعمال طرق"
      : crossesTigris
        ? "عبور جسر دجلة (الكرخ ↔ الرصافة)"
        : isIntercity
          ? "طريق سريع / بين المحافظات"
          : surface === "urban_dense"
            ? "شوارع وسط المدينة وتقاطعات مزدحمة"
            : "شوارع رئيسية وسريعة";

  return {
    surface,
    label,
    tortuosity: Math.round(tortuosity * 100) / 100,
    multiplier,
    crossesTigris,
    bridgeDelayMin,
    checkpointDelayMin,
    isIntercity,
  };
}

function roundToStep(amount: number, step: number) {
  return Math.max(step, Math.round(amount / step) * step);
}

/**
 * خوارزمية حرفة لحساب كروة مركبات الركاب في العراق.
 * تجمع: المسافة الفعلية عبر الشوارع + زمن الرحلة + ساعات الذروة في بغداد والعراق + طقس العراق + طبيعة الشوارع والجسور.
 */
export function calculatePassengerFare(input: {
  tradeId: string;
  cityId: string;
  from: Point;
  to: Point;
  now?: number;
  weather?: WeatherSnapshot | null;
  roadSurface?: RoadSurface;
}): PassengerFareBreakdown {
  const now = input.now ?? Date.now();
  const tariff = tariffForPassengerTrade(input.tradeId);
  const directKm = Math.max(0.4, haversineKm(input.from, input.to));
  const road = analyzeIraqRoad(input.from, input.to, input.cityId, input.roadSurface ?? "auto");
  const traffic = iraqTrafficProfile(input.cityId, now);
  const weather = input.weather ?? seasonalIraqWeather(input.cityId, now);
  const wImpact = weatherImpact(weather, input.cityId);

  // المسافة التقديرية الفعلية على الشوارع
  const roadKm = Math.round(directKm * road.tortuosity * 10) / 10;

  // السرعة الفعالة تتأثر بالزحام والطقس وطبيعة الطريق
  const roadSpeedFactor = road.isIntercity ? 1.55 : road.surface === "rough" ? 0.68 : road.surface === "urban_dense" ? 0.85 : 1.05;
  const effectiveSpeedKmh = Math.max(10, Math.min(88, traffic.avgSpeedKmh * wImpact.speedFactor * roadSpeedFactor));
  const rawMinutes = (roadKm / effectiveSpeedKmh) * 60 + road.bridgeDelayMin + road.checkpointDelayMin;
  const etaMinutes = Math.max(4, Math.round(rawMinutes));

  // تسعير المسافة المتدرج: أول 25 كم بالتسعيرة القياسية وما بعدها بتخفيض المسافات الطويلة
  const nearKm = Math.min(25, roadKm);
  const farKm = Math.max(0, roadKm - 25);
  const distanceCost = Math.round(nearKm * tariff.perKm + farKm * tariff.perKm * tariff.intercityDiscount);
  const timeCost = Math.round(etaMinutes * tariff.perMin);
  const airportFee =
    input.tradeId === "car-airport" || isNearAirport(input.from) || isNearAirport(input.to)
      ? tariff.airportBonus
      : 0;

  const coreBase = tariff.flagFall + distanceCost + timeCost + airportFee;

  // تطبيق معاملات الخوارزمية (مع سقف واقعي عادل لحماية الزبون والسائق معاً)
  const combinedCap = 1.85;
  const rawCombined = traffic.multiplier * wImpact.multiplier * road.multiplier;
  const cappedFactor = Math.min(combinedCap, rawCombined);
  const totalRaw = coreBase * cappedFactor;

  // تفصيل حصة كل عامل بشكل شفاف للعرض
  const totalExtra = Math.max(0, totalRaw - coreBase);
  const wWeight = Math.max(0, wImpact.multiplier - 1);
  const tWeight = Math.max(0, traffic.multiplier - 1);
  const rWeight = Math.max(0, road.multiplier - 1);
  const sumWeights = wWeight + tWeight + rWeight || 1;

  const trafficSurcharge = Math.round((totalExtra * tWeight) / sumWeights);
  const weatherSurcharge = Math.round((totalExtra * wWeight) / sumWeights);
  const roadSurcharge = Math.max(0, Math.round(totalExtra) - trafficSurcharge - weatherSurcharge);

  const recommended = Math.max(tariff.minFare, roundToStep(totalRaw, tariff.roundStep));
  const eco = Math.max(tariff.minFare, roundToStep(recommended * 0.9, tariff.roundStep));
  const priority = Math.max(recommended + tariff.roundStep, roundToStep(recommended * 1.15, tariff.roundStep));

  const factorsSummary: string[] = [];
  if (traffic.multiplier > 1.02) factorsSummary.push(traffic.label);
  if (wImpact.multiplier > 1.01) factorsSummary.push(wImpact.tag);
  if (road.crossesTigris) factorsSummary.push("عبور جسر دجلة");
  else if (road.surface === "rough") factorsSummary.push("شوارع فرعية/وعرة");
  if (airportFee > 0) factorsSummary.push("مسار المطار");

  return {
    tradeId: input.tradeId,
    directKm: Math.round(directKm * 10) / 10,
    roadKm,
    etaMinutes,
    recommended,
    eco,
    priority,
    flagFallCost: tariff.flagFall,
    distanceCost,
    timeCost,
    weatherMultiplier: wImpact.multiplier,
    weatherSurcharge,
    trafficSurcharge,
    roadSurcharge,
    airportFee,
    traffic,
    weather,
    road,
    factorsSummary,
  };
}

export function formatTripNote(input: {
  fromLabel: string;
  toLabel: string;
  fare: PassengerFareBreakdown;
  userNote?: string;
}) {
  const parts = [
    `الانطلاق: ${input.fromLabel}`,
    `الوجهة: ${input.toLabel}`,
    `المسافة: ${input.fare.roadKm} كم (~${input.fare.etaMinutes} د)`,
    `الكروة الخوارزمية: ${new Intl.NumberFormat("en").format(input.fare.recommended)} د.ع`,
  ];
  if (input.fare.factorsSummary.length > 0) {
    parts.push(`العوامل: ${input.fare.factorsSummary.join(" + ")}`);
  }
  const extra = (input.userNote ?? "").trim();
  if (extra) parts.push(`ملاحظة: ${extra}`);
  return parts.join(" · ").slice(0, 490);
}
