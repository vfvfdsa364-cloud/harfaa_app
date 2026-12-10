export type RatingTarget = "captain" | "customer";

export type RatingLevel = {
  score: 1 | 2 | 3 | 4 | 5;
  word: string;
  prompt: string;
  celebratory: boolean;
  accent: string;
  surface: string;
};

export const RATING_LEVELS: readonly RatingLevel[] = [
  {
    score: 1,
    word: "سيئ",
    prompt: "نعتذر عن هذه التجربة — حدّد السبب لنعالجه سريعاً",
    celebratory: false,
    accent: "#c62828",
    surface: "#fdeceb",
  },
  {
    score: 2,
    word: "ضعيف",
    prompt: "رأيك يساعدنا على رفع الجودة — ما الذي يحتاج تحسيناً؟",
    celebratory: false,
    accent: "#b45309",
    surface: "#fff4e5",
  },
  {
    score: 3,
    word: "مقبول",
    prompt: "خدمة مقبولة — شاركنا ملاحظتك لتطوير الأداء",
    celebratory: false,
    accent: "#7a5c0a",
    surface: "#fff8db",
  },
  {
    score: 4,
    word: "جيد جداً",
    prompt: "تجربة رائعة! ما أكثر ما أعجبك في الخدمة؟",
    celebratory: true,
    accent: "#146c36",
    surface: "#e8f7ee",
  },
  {
    score: 5,
    word: "ممتاز",
    prompt: "تقييم كامل! شكر خاص يرفع معدل ومكافأة الطرفين",
    celebratory: true,
    accent: "#146c36",
    surface: "#e8f7ee",
  },
] as const;

export const RATING_TAGS_CAPTAIN_HIGH = [
  "دقيق بالموعد",
  "شغل نظيف ومرتب",
  "أخلاق وتعامل راقي",
  "سعر عادل",
] as const;

export const RATING_TAGS_CAPTAIN_LOW = [
  "تأخير بالوصول",
  "جودة تحتاج تحسين",
  "اختلاف بالسعر",
  "تواصل يحتاج متابعة",
] as const;

export const RATING_TAGS_CUSTOMER_HIGH = [
  "تعامل راقي",
  "وصف دقيق للموقع",
  "دفع سريع وواضح",
  "تقدير للوقت",
] as const;

export const RATING_TAGS_CUSTOMER_LOW = [
  "تأخير بالاستقبال",
  "الموقع غير واضح",
  "اختلاف بالاتفاق",
  "صعوبة بالتواصل",
] as const;

export type RatingSparkle = {
  id: number;
  tx: string;
  ty: string;
  delay: string;
  color: string;
  size: number;
};

export const RATING_SPARKLES: readonly RatingSparkle[] = [
  { id: 1, tx: "-34px", ty: "-28px", delay: "0ms", color: "#f0c014", size: 7 },
  { id: 2, tx: "34px", ty: "-26px", delay: "40ms", color: "#f0c014", size: 7 },
  { id: 3, tx: "-44px", ty: "2px", delay: "70ms", color: "#146c36", size: 6 },
  { id: 4, tx: "44px", ty: "4px", delay: "95ms", color: "#146c36", size: 6 },
  { id: 5, tx: "-22px", ty: "-38px", delay: "55ms", color: "#f59e0b", size: 5 },
  { id: 6, tx: "22px", ty: "-38px", delay: "85ms", color: "#f59e0b", size: 5 },
  { id: 7, tx: "-24px", ty: "24px", delay: "110ms", color: "#f0c014", size: 5 },
  { id: 8, tx: "26px", ty: "22px", delay: "130ms", color: "#128a3e", size: 5 },
] as const;

export function ratingLevelFor(stars: number): RatingLevel | null {
  const n = Math.round(stars);
  if (n < 1 || n > 5) return null;
  return RATING_LEVELS[n - 1] ?? null;
}

export function ratingTagsFor(stars: number, target: RatingTarget = "captain"): readonly string[] {
  if (stars < 1) return [];
  if (target === "customer") {
    return stars >= 4 ? RATING_TAGS_CUSTOMER_HIGH : RATING_TAGS_CUSTOMER_LOW;
  }
  return stars >= 4 ? RATING_TAGS_CAPTAIN_HIGH : RATING_TAGS_CAPTAIN_LOW;
}

const STORAGE_KEY = "harfaa_rating_tags_v1";

function readStorageMap(): Record<string, string[]> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    return parsed as Record<string, string[]>;
  } catch {
    return {};
  }
}

export function saveRatingHighlights(requestId: string, tags: string[]): void {
  if (typeof window === "undefined" || !requestId) return;
  const clean = Array.from(new Set(tags.map((item) => item.trim()).filter(Boolean))).slice(0, 4);
  if (clean.length === 0) return;
  try {
    const map = readStorageMap();
    map[requestId] = clean;
    const keys = Object.keys(map);
    if (keys.length > 60) {
      for (const oldKey of keys.slice(0, keys.length - 60)) {
        delete map[oldKey];
      }
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota or private-mode restrictions safely.
  }
}

export function loadRatingHighlights(requestId: string): string[] {
  if (!requestId) return [];
  const list = readStorageMap()[requestId];
  return Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : [];
}
