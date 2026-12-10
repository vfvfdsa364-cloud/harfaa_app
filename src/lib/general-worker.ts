export const GENERAL_WORKER_TRADE_ID = "general-worker";

export type GeneralWorkerMode = "daily" | "hourly" | "lump";

export type GeneralWorkerModeInfo = {
  id: GeneralWorkerMode;
  label: string;
  shortHint: string;
  byTime: boolean;
  unitRate: number;
};

export const GENERAL_WORKER_MODES: readonly GeneralWorkerModeInfo[] = [
  {
    id: "daily",
    label: "يومية",
    shortHint: "أجر يومي لكل عامل",
    byTime: true,
    unitRate: 25000,
  },
  {
    id: "hourly",
    label: "ساعات",
    shortHint: "أجر بالساعة لكل عامل",
    byTime: true,
    unitRate: 5000,
  },
  {
    id: "lump",
    label: "قطعية",
    shortHint: "مبلغ مقطوع بدون عداد وقت",
    byTime: false,
    unitRate: 20000,
  },
] as const;

export const GENERAL_WORKER_MIN_COUNT = 1;
export const GENERAL_WORKER_MAX_COUNT = 10;
export const GENERAL_WORKER_QUICK_COUNTS = [1, 2, 3, 4, 5] as const;

export const GENERAL_WORKER_MIN_HOURS = 1;
export const GENERAL_WORKER_MAX_HOURS = 12;
export const GENERAL_WORKER_QUICK_HOURS = [2, 3, 4, 6, 8] as const;

export type GeneralWorkerPreset = {
  label: string;
  amount: number;
};

export type GeneralWorkerQuote = {
  mode: GeneralWorkerMode;
  modeLabel: string;
  workers: number;
  workersLabel: string;
  hours: number;
  hoursLabel: string;
  byTime: boolean;
  unitRate: number;
  recommended: number;
  presets: GeneralWorkerPreset[];
  billingSummary: string;
};

export function isGeneralWorkerTrade(tradeId?: string | null): boolean {
  return tradeId === GENERAL_WORKER_TRADE_ID;
}

export function clampWorkers(count: number): number {
  const n = Math.round(Number(count) || GENERAL_WORKER_MIN_COUNT);
  return Math.min(GENERAL_WORKER_MAX_COUNT, Math.max(GENERAL_WORKER_MIN_COUNT, n));
}

export function clampHours(hours: number): number {
  const h = Math.round(Number(hours) || 3);
  return Math.min(GENERAL_WORKER_MAX_HOURS, Math.max(GENERAL_WORKER_MIN_HOURS, h));
}

export function formatWorkerCount(count: number): string {
  const n = clampWorkers(count);
  if (n === 1) return "عامل واحد";
  if (n === 2) return "عاملان";
  if (n >= 3 && n <= 10) return `${n} عمال`;
  return `${n} عاملاً`;
}

export function formatHoursCount(hours: number): string {
  const h = clampHours(hours);
  if (h === 1) return "ساعة واحدة";
  if (h === 2) return "ساعتان";
  if (h >= 3 && h <= 10) return `${h} ساعات`;
  return `${h} ساعة`;
}

function round1k(amount: number): number {
  return Math.max(1000, Math.round(amount / 1000) * 1000);
}

export function calculateGeneralWorkerQuote(input: {
  mode: GeneralWorkerMode;
  workers: number;
  hours?: number;
}): GeneralWorkerQuote {
  const modeInfo =
    GENERAL_WORKER_MODES.find((item) => item.id === input.mode) ?? GENERAL_WORKER_MODES[0];
  const workers = clampWorkers(input.workers);
  const hours = clampHours(input.hours ?? 3);
  const workersLabel = formatWorkerCount(workers);
  const hoursLabel = formatHoursCount(hours);

  if (modeInfo.id === "daily") {
    const recommended = round1k(workers * modeInfo.unitRate);
    const low = round1k(Math.max(workers * 15000, recommended - workers * 5000));
    const high = round1k(recommended + workers * 5000);
    return {
      mode: "daily",
      modeLabel: modeInfo.label,
      workers,
      workersLabel,
      hours,
      hoursLabel,
      byTime: true,
      unitRate: modeInfo.unitRate,
      recommended,
      presets: [
        { label: "اقتصادي", amount: low },
        { label: "يومية مقترحة ✓", amount: recommended },
        { label: "عمل شاق", amount: high },
      ],
      billingSummary: `يومية × ${workersLabel} (عداد يومي)`,
    };
  }

  if (modeInfo.id === "hourly") {
    const recommended = round1k(workers * hours * modeInfo.unitRate);
    const low = round1k(Math.max(workers * hours * 3000, recommended * 0.85));
    const high = round1k(Math.max(recommended + 2000, recommended * 1.2));
    return {
      mode: "hourly",
      modeLabel: modeInfo.label,
      workers,
      workersLabel,
      hours,
      hoursLabel,
      byTime: true,
      unitRate: modeInfo.unitRate,
      recommended,
      presets: [
        { label: "اقتصادي", amount: low },
        { label: "بالساعات ✓", amount: recommended },
        { label: "أولوية", amount: high },
      ],
      billingSummary: `${hoursLabel} × ${workersLabel} (عداد بالساعة)`,
    };
  }

  const recommended = round1k(workers * modeInfo.unitRate);
  const light = round1k(Math.max(workers * 10000, recommended * 0.75));
  const heavy = round1k(recommended * 1.5);
  return {
    mode: "lump",
    modeLabel: modeInfo.label,
    workers,
    workersLabel,
    hours,
    hoursLabel,
    byTime: false,
    unitRate: modeInfo.unitRate,
    recommended,
    presets: [
      { label: "عمل خفيف", amount: light },
      { label: "قطعية مقترحة ✓", amount: recommended },
      { label: "عمل كبير", amount: heavy },
    ],
    billingSummary: `قطعية ثابتة لـ ${workersLabel} بدون عداد وقت`,
  };
}

export function formatGeneralWorkerNote(input: {
  quote: GeneralWorkerQuote;
  userNote?: string;
}): string {
  const { quote } = input;
  const parts: string[] = [];
  if (quote.mode === "daily") {
    parts.push("نظام العمل: يومية");
  } else if (quote.mode === "hourly") {
    parts.push(`نظام العمل: ساعات (${quote.hoursLabel})`);
  } else {
    parts.push("نظام العمل: قطعية (مبلغ ثابت بدون وقت)");
  }
  parts.push(`العدد المطلوب: ${quote.workersLabel}`);
  const header = parts.join(" · ");
  const cleanUser = (input.userNote ?? "").trim();
  const full = cleanUser ? `${header}\n${cleanUser}` : header;
  return full.slice(0, 500);
}
