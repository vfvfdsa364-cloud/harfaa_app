import { asDinar } from "./format.ts";

const BAGHDAD_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;
const CASH_COMMISSION_RATE = 0.1;
const ARABIC_DAYS = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"] as const;
const SHORT_ARABIC_DAYS = ["أحد", "إثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"] as const;

export type EarnJobInput = {
  id: string;
  requestId?: string;
  status: string;
  earned?: number | null;
  quote?: number | null;
  createdAt: number;
  syncedAt?: number;
  finishedAt?: number | null;
  confirmedAt?: number | null;
};

export type EarnPaymentInput = {
  id: string;
  requestId?: string;
  makerPhone?: string;
  makerName?: string;
  amount: number;
  method: string;
  note: string;
  fee: number;
  feeRate: number;
  captainNet: number;
  feeDeducted: boolean;
  createdAt: number;
};

export type EarningsBucket = {
  key: string;
  label: string;
  shortLabel: string;
  rangeLabel: string;
  gross: number;
  fee: number;
  net: number;
  jobsCount: number;
  isCurrent: boolean;
};

export type EarningsPeriodReport = {
  mode: "daily" | "weekly";
  buckets: EarningsBucket[];
  currentNet: number;
  currentGross: number;
  currentFee: number;
  currentJobs: number;
  previousNet: number;
  deltaPct: number | null;
  totalNet: number;
  totalGross: number;
  totalFee: number;
  totalJobs: number;
  avgPerJob: number;
  netSharePct: number;
  bestBucket: EarningsBucket | null;
};

export function jobAmount(job: { earned?: number | null; quote?: number | null }) {
  const earned = asDinar(job.earned ?? 0);
  if (earned > 0) return earned;
  return asDinar(job.quote ?? 0);
}

export function waivedPayment(pay: Pick<EarnPaymentInput, "method" | "note">) {
  return pay.method === "trial" || pay.note.includes("مجانية") || pay.note.includes("لم تُستقطع");
}

export function feeOfJob(amount: number, pay?: EarnPaymentInput) {
  if (pay && waivedPayment(pay)) return 0;
  const recorded = pay ? (pay.fee ?? Math.round((pay.amount * (pay.feeRate ?? 10)) / 100)) : 0;
  if (recorded > 0) return recorded;
  return Math.round(Math.max(0, Math.round(amount)) * CASH_COMMISSION_RATE);
}

function baghdadDayNum(ts: number) {
  return Math.floor((ts + BAGHDAD_OFFSET_MS) / DAY_MS);
}

function dateFromDayNum(dayNum: number) {
  return new Date(dayNum * DAY_MS);
}

function formatDayKey(dayNum: number) {
  const d = dateFromDayNum(dayNum);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatShortDate(dayNum: number) {
  const d = dateFromDayNum(dayNum);
  return `${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
}

function weekStartDayNum(dayNum: number) {
  const dow = dateFromDayNum(dayNum).getUTCDay();
  return dayNum - ((dow + 1) % 7);
}

function jobTimestamp(job: EarnJobInput, pay?: EarnPaymentInput) {
  const raw = job.confirmedAt || job.finishedAt || pay?.createdAt || job.syncedAt || job.createdAt;
  return Number.isFinite(raw) && raw > 0 ? raw : job.createdAt;
}

function matchPayment(job: EarnJobInput, payments: EarnPaymentInput[], doneCount: number) {
  if (job.requestId) {
    const exact = payments.find((item) => item.requestId === job.requestId);
    if (exact) return exact;
  }
  if (doneCount === 1 && payments.length === 1 && !payments[0].requestId) {
    return payments[0];
  }
  return undefined;
}

function summarize(mode: "daily" | "weekly", buckets: EarningsBucket[]): EarningsPeriodReport {
  const totalGross = buckets.reduce((sum, item) => sum + item.gross, 0);
  const totalFee = buckets.reduce((sum, item) => sum + item.fee, 0);
  const totalNet = buckets.reduce((sum, item) => sum + item.net, 0);
  const totalJobs = buckets.reduce((sum, item) => sum + item.jobsCount, 0);
  const current = buckets[buckets.length - 1];
  const previous = buckets[buckets.length - 2];
  const currentNet = current?.net ?? 0;
  const currentGross = current?.gross ?? 0;
  const currentFee = current?.fee ?? 0;
  const currentJobs = current?.jobsCount ?? 0;
  const previousNet = previous?.net ?? 0;
  const deltaPct = previousNet > 0 ? Math.round(((currentNet - previousNet) / previousNet) * 100) : null;
  const avgPerJob = totalJobs > 0 ? Math.round(totalNet / totalJobs) : 0;
  const netSharePct = totalGross > 0 ? Math.round((totalNet / totalGross) * 100) : 100;
  let bestBucket: EarningsBucket | null = null;
  for (const item of buckets) {
    if (item.net > 0 && (!bestBucket || item.net > bestBucket.net)) bestBucket = item;
  }
  return {
    mode,
    buckets,
    currentNet,
    currentGross,
    currentFee,
    currentJobs,
    previousNet,
    deltaPct,
    totalNet,
    totalGross,
    totalFee,
    totalJobs,
    avgPerJob,
    netSharePct,
    bestBucket,
  };
}

export function buildDailyReport(
  jobs: EarnJobInput[],
  payments: EarnPaymentInput[],
  now = Date.now(),
  days = 7,
): EarningsPeriodReport {
  const span = Math.max(1, Math.min(14, Math.round(days)));
  const todayNum = baghdadDayNum(now);
  const startNum = todayNum - (span - 1);
  const buckets: EarningsBucket[] = [];
  const index = new Map<number, EarningsBucket>();

  for (let i = 0; i < span; i += 1) {
    const dayNum = startNum + i;
    const dow = dateFromDayNum(dayNum).getUTCDay();
    const isToday = dayNum === todayNum;
    const isYesterday = dayNum === todayNum - 1;
    const shortDate = formatShortDate(dayNum);
    const bucket: EarningsBucket = {
      key: formatDayKey(dayNum),
      label: isToday ? "اليوم" : isYesterday ? "أمس" : ARABIC_DAYS[dow],
      shortLabel: isToday ? "اليوم" : SHORT_ARABIC_DAYS[dow],
      rangeLabel: `${ARABIC_DAYS[dow]} · ${shortDate}`,
      gross: 0,
      fee: 0,
      net: 0,
      jobsCount: 0,
      isCurrent: isToday,
    };
    buckets.push(bucket);
    index.set(dayNum, bucket);
  }

  const done = jobs.filter((job) => job.status === "done");
  for (const job of done) {
    const pay = matchPayment(job, payments, done.length);
    const ts = jobTimestamp(job, pay);
    const bucket = index.get(baghdadDayNum(ts));
    if (!bucket) continue;
    const gross = jobAmount(job);
    const fee = feeOfJob(gross, pay);
    const net = Math.max(0, gross - fee);
    bucket.gross += gross;
    bucket.fee += fee;
    bucket.net += net;
    bucket.jobsCount += 1;
  }

  return summarize("daily", buckets);
}

export function buildWeeklyReport(
  jobs: EarnJobInput[],
  payments: EarnPaymentInput[],
  now = Date.now(),
  weeks = 6,
): EarningsPeriodReport {
  const span = Math.max(1, Math.min(12, Math.round(weeks)));
  const currentWeekStart = weekStartDayNum(baghdadDayNum(now));
  const firstWeekStart = currentWeekStart - (span - 1) * 7;
  const buckets: EarningsBucket[] = [];
  const index = new Map<number, EarningsBucket>();

  for (let i = 0; i < span; i += 1) {
    const startNum = firstWeekStart + i * 7;
    const endNum = startNum + 6;
    const isCurrent = startNum === currentWeekStart;
    const isPrev = startNum === currentWeekStart - 7;
    const range = `${formatShortDate(startNum)} – ${formatShortDate(endNum)}`;
    const bucket: EarningsBucket = {
      key: formatDayKey(startNum),
      label: isCurrent ? "هذا الأسبوع" : isPrev ? "الأسبوع الماضي" : `أسبوع ${formatShortDate(startNum)}`,
      shortLabel: isCurrent ? "الحالي" : formatShortDate(startNum),
      rangeLabel: range,
      gross: 0,
      fee: 0,
      net: 0,
      jobsCount: 0,
      isCurrent,
    };
    buckets.push(bucket);
    index.set(startNum, bucket);
  }

  const done = jobs.filter((job) => job.status === "done");
  for (const job of done) {
    const pay = matchPayment(job, payments, done.length);
    const ts = jobTimestamp(job, pay);
    const bucket = index.get(weekStartDayNum(baghdadDayNum(ts)));
    if (!bucket) continue;
    const gross = jobAmount(job);
    const fee = feeOfJob(gross, pay);
    const net = Math.max(0, gross - fee);
    bucket.gross += gross;
    bucket.fee += fee;
    bucket.net += net;
    bucket.jobsCount += 1;
  }

  return summarize("weekly", buckets);
}

export function compactDinar(value: number) {
  const n = Math.max(0, Math.round(value));
  if (n === 0) return "0";
  if (n >= 1_000_000) {
    const millions = Math.round((n / 1_000_000) * 10) / 10;
    return `${millions} م`;
  }
  if (n >= 1000) {
    const thousands = Math.round((n / 1000) * 10) / 10;
    return `${thousands} ألف`;
  }
  return String(n);
}

export function niceCeiling(maxValue: number) {
  if (maxValue <= 0) return 50_000;
  const raw = maxValue * 1.15;
  const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
  const normalized = raw / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10;
  return Math.max(10_000, Math.ceil((step * magnitude) / 5000) * 5000);
}
