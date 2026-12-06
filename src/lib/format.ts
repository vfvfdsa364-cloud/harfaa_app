export function arNum(n: number, digits = 0) {
  return new Intl.NumberFormat("ar-IQ", {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(n);
}

/** سعر انحفظ بثلاثة أصفار زيادة، مثل 50,000,000 بدل 50,000. */
export function asDinar(n: number) {
  const value = Math.round(Number(n) || 0);
  if (!Number.isFinite(value) || value < 0) return 0;
  if (value >= 10_000_000 && value % 1000 === 0) return Math.round(value / 1000);
  return value;
}

export function iqd(n: number) {
  const digits = new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(asDinar(n));
  return `${digits} د.ع`;
}

export function yearsLabel(n: number) {
  if (n === 1) return "سنة";
  if (n === 2) return "سنتان";
  if (n >= 3 && n <= 10) return `${arNum(n)} سنوات`;
  return `${arNum(n)} سنة`;
}

export function captainsLabel(n: number) {
  if (n === 0) return "لا يوجد حرفيون";
  if (n === 1) return "كابتن واحد";
  if (n === 2) return "كابتنان";
  if (n >= 3 && n <= 10) return `${arNum(n)} كباتن`;
  return `${arNum(n)} كابتن`;
}

export function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("");
}

export function norm(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ");
}

export function timeAgo(ts: number) {
  const minutes = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (minutes < 1) return "الآن";
  if (minutes < 60) return `قبل ${arNum(minutes)} د`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `قبل ${arNum(hours)} س`;
  return `قبل ${arNum(Math.round(hours / 24))} ي`;
}

export function dealChoices(quote: number, _hardship = false) {
  const asked = Math.max(0, Math.round(quote));
  let less = Math.round((asked * 0.9) / 500) * 500;
  if (less >= asked) less = Math.max(1000, asked - 5000);
  let more = Math.round((asked * 1.1) / 500) * 500;
  if (more <= asked) more = asked + 5000;
  return [
    { label: "كما طلب الكابتن", amount: asked },
    { label: "أقل", amount: less },
    { label: "أعلى", amount: more },
  ];
}

export function billUnit(unit: string, byTime?: boolean | null) {
  const timed = /ساعة|يوم/.test(unit);
  if (!timed) return unit || "زيارة";
  if (byTime === false) return "زيارة";
  return unit;
}

export function timedBill(unit: string, byTime?: boolean | null) {
  return /ساعة|يوم/.test(billUnit(unit, byTime));
}

export function priceOffers(base: number, distanceKm = 0) {
  const visit = Math.max(5000, Math.round(base));
  const km = Math.min(40, Math.max(0, distanceKm));
  const extraKm = Math.max(0, km - 3);
  const perKm = Math.max(500, Math.round(visit * 0.035));
  const travel = Math.min(Math.round(visit * 0.6), Math.round(extraKm * perKm));
  const standard = Math.max(5000, Math.round((visit + travel) / 500) * 500);
  const medium = Math.max(standard + 1000, Math.round((standard * 1.2) / 500) * 500);
  const heavy = Math.max(medium + 1000, Math.round((standard * 1.45) / 500) * 500);
  return [
    { label: "السعر القياسي", amount: standard },
    { label: "عمل متوسط وجهد", amount: medium },
    { label: "عطل معقد أو مستعجل", amount: heavy },
  ];
}

function clockOf(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function baghdadLoad(now = Date.now()) {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Baghdad" }).format(now));
  const rush = (hour >= 7 && hour < 10) || (hour >= 13 && hour < 16) || (hour >= 19 && hour < 22);
  const traffic = rush ? 1.35 : 1.15;
  const harsh = 1.1;
  return { rush, traffic, harsh, factor: Math.round(traffic * harsh * 100) / 100 };
}

export function meterDue(quote: number, unit: string, startedAt: number, now = Date.now(), pausedMs = 0, pausedAt = 0, cityId = "") {
  const held = pausedAt > 0 ? Math.max(0, now - pausedAt) : 0;
  const sec = Math.max(0, Math.floor((now - startedAt - pausedMs - held) / 1000));
  const hourly = /ساعة/.test(unit);
  const daily = /يوم/.test(unit);
  const timed = hourly || daily;
  const span = hourly ? 3600 : 86400;
  const billed = sec;
  const load = hourly && cityId === "baghdad" ? baghdadLoad(now) : null;
  const factor = load?.factor ?? 1;
  const raw = timed ? (Math.max(0, quote) * billed * factor) / span : quote;
  const step = raw >= 250 ? 250 : 50;
  const stepped = Math.round(raw / step) * step;
  const money = timed ? Math.max(0, stepped) : quote;
  return { sec, clock: clockOf(sec), money, timed, rate: quote, per: hourly ? "ساعة" : daily ? "يوم" : unit || "زيارة", factor, rush: Boolean(load?.rush) };
}
