export type ServicePriceTierId = "eco" | "recommended" | "priority";

export type ServicePricePreset = {
  id: ServicePriceTierId;
  label: string;
  hint: string;
  amount: number;
};

export type ServicePriceEstimate = {
  recommended: number;
  presets: ServicePricePreset[];
  multiplier: number;
  reason: string;
  selectedCount: number;
};

export type ParsedOrderDetails = {
  details: Array<{ label: string; value: string }>;
  freeLines: string[];
};

const MEDIUM_CUES = [
  "متوسط",
  "اثنتين",
  "قطعتان",
  "قطعتين",
  "2",
  "٢",
  "صالة",
  "غرفتان",
  "غرفتين",
  "نصف يوم",
  "2 إلى 5",
  "عربتان",
  "20 كيساً",
  "6 قوارير",
  "12 قارورة",
  "أكثر من كيس",
  "أكثر من صينية",
  "شقة",
  "2 إلى 3",
  "نقطتان",
  "جهازان",
];

const LARGE_CUES = [
  "كبير",
  "طابق كامل",
  "بيت كامل",
  "بيت كبير",
  "فيلا",
  "سطح كبير",
  "يوم كامل",
  "يوم",
  "3 فأكثر",
  "3 إلى 5",
  "3 عربات",
  "5 فأكثر",
  "50 كيساً",
  "100 فأكثر",
  "أكثر من 5",
  "أكثر",
  "عزيمة",
  "24 قارورة",
  "أكثر من برميل",
  "بين المحافظات",
  "4 كاميرات",
  "منظومة كاملة",
  "أثاث بيت كامل",
  "طابقين",
];

const COMPLEX_CUES = [
  "هدم",
  "واجهة",
  "تأسيس جديد",
  "تأسيس",
  "تركيب جديد",
  "تبديل كامل",
  "تبديل",
  "عطل",
  "لا تعمل",
  "لا يبرد",
  "تسريب",
  "نعم، الآن",
  "مستعجل",
  "على الطريق",
  "قطعة ثمينة",
  "تعبئة غاز",
  "فك وتركيب",
  "بعد الصبغ",
  "شارع ضيق",
  "طابق علوي",
  "مع عمال تحميل",
  "يحتاج مواد",
];

const LIGHT_CUES = [
  "صغير",
  "قطعة واحدة",
  "قطعة",
  "غرفة واحدة",
  "غرفة",
  "حمام واحد",
  "ساعة",
  "بسيط",
  "فحص فقط",
  "تعديل بسيط",
  "غسل وتنظيف",
];

function roundIqd(amount: number): number {
  const safe = Math.max(1000, Number.isFinite(amount) ? amount : 1000);
  if (safe < 5000) return Math.max(1000, Math.round(safe / 500) * 500);
  if (safe < 50000) return Math.max(1000, Math.round(safe / 1000) * 1000);
  return Math.max(1000, Math.round(safe / 5000) * 5000);
}

function matchesAny(value: string, list: string[]): boolean {
  const clean = value.trim();
  if (!clean) return false;
  return list.some((cue) => clean === cue || clean.includes(cue));
}

export function calculateServicePriceOptions(input: {
  basePrice: number;
  picks: Record<string, string>;
  when?: string;
  urgent?: boolean;
}): ServicePriceEstimate {
  const base = Math.max(1000, roundIqd(input.basePrice || 10000));
  const pickedValues = Object.values(input.picks)
    .map((v) => v.trim())
    .filter(Boolean);
  const selectedCount = pickedValues.length;

  let scopeMultiplier = 1;
  let complexityAdd = 0;
  let scopeLabel = "";

  for (const val of pickedValues) {
    if (matchesAny(val, LARGE_CUES)) {
      scopeMultiplier = Math.max(scopeMultiplier, 1.75);
      scopeLabel = "نطاق كبير";
    } else if (matchesAny(val, MEDIUM_CUES)) {
      scopeMultiplier = Math.max(scopeMultiplier, 1.3);
      if (!scopeLabel) scopeLabel = "نطاق متوسط";
    } else if (matchesAny(val, LIGHT_CUES)) {
      if (!scopeLabel) scopeLabel = "عمل خفيف";
    }

    if (matchesAny(val, COMPLEX_CUES)) {
      complexityAdd = Math.min(0.35, complexityAdd + 0.15);
    }
  }

  const rushAdd = input.urgent || input.when === "now" ? 0.15 : 0;
  const rawMultiplier = Number((scopeMultiplier + complexityAdd + rushAdd).toFixed(2));
  const recommended = roundIqd(base * rawMultiplier);

  const stepDown = recommended >= 20000 ? 5000 : recommended >= 8000 ? 2000 : 1000;
  const rawEco = roundIqd(recommended * 0.85);
  const eco = Math.max(1000, rawEco < recommended ? rawEco : Math.max(1000, recommended - stepDown));

  const stepUp = recommended >= 20000 ? 5000 : recommended >= 8000 ? 3000 : 2000;
  const rawPriority = roundIqd(recommended * 1.25);
  const priority = rawPriority > recommended ? rawPriority : recommended + stepUp;

  const parts: string[] = [];
  if (scopeLabel) parts.push(scopeLabel);
  if (complexityAdd > 0) parts.push("متطلبات إضافية");
  if (rushAdd > 0) parts.push("طلب عاجل");

  const reason =
    selectedCount === 0
      ? "السعر المبدئي للحرفة — حدّد تفاصيل الخدمة ليتكيف السعر بدقة"
      : parts.length > 0
        ? `محسوب تلقائياً حسب التفاصيل (${parts.join(" · ")})`
        : "محسوب حسب تفاصيل الخدمة المختارة ليسهل على الكابتن الموافقة";

  return {
    recommended,
    multiplier: rawMultiplier,
    reason,
    selectedCount,
    presets: [
      {
        id: "eco",
        label: "اقتصادي",
        hint: "بداية تفاوض",
        amount: eco,
      },
      {
        id: "recommended",
        label: "مناسب للكابتن ✓",
        hint: "الأقرب للموافقة",
        amount: recommended,
      },
      {
        id: "priority",
        label: "أولوية سريعة",
        hint: "قبول أسرع",
        amount: priority,
      },
    ],
  };
}

export function parseOrderDetails(note: string): ParsedOrderDetails {
  if (!note || !note.trim()) {
    return { details: [], freeLines: [] };
  }
  const lines = note
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const details: Array<{ label: string; value: string }> = [];
  const freeLines: string[] = [];

  for (const line of lines) {
    if (/^https?:\/\//i.test(line)) {
      freeLines.push(line);
      continue;
    }
    const colonIdx = line.search(/[:：]/);
    if (colonIdx > 0 && colonIdx < 48) {
      const label = line.slice(0, colonIdx).trim();
      const value = line.slice(colonIdx + 1).trim();
      if (label && value) {
        details.push({ label, value });
        continue;
      }
    }
    freeLines.push(line);
  }

  return { details, freeLines };
}
