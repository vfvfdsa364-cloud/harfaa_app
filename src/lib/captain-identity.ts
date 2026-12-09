const FAKE_WORDS = [
  "اساسيات",
  "أساسيات",
  "اساس",
  "تجريب",
  "تجريبي",
  "اختبار",
  "كابتن",
  "زبون",
  "حرفة",
  "حرفه",
  "فلان",
  "مجهول",
  "بدون",
  "غير",
  "مستخدم",
  "test",
  "demo",
  "user",
  "admin",
];

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

export function normalizeDigits(raw: string): string {
  let out = "";
  for (const ch of String(raw ?? "")) {
    const ar = ARABIC_DIGITS.indexOf(ch);
    if (ar >= 0) {
      out += String(ar);
      continue;
    }
    const fa = PERSIAN_DIGITS.indexOf(ch);
    if (fa >= 0) {
      out += String(fa);
      continue;
    }
    if (ch >= "0" && ch <= "9") out += ch;
  }
  return out;
}

export function cleanFullName(raw: string): string {
  return String(raw ?? "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

/**
 * Validates that a captain's full name is explicit (at least 3 real Arabic words, no digits,
 * no fake placeholder words, and no trivial word repetition).
 */
export function validateExplicitFullName(raw: string): { ok: boolean; clean: string; issue: string } {
  const clean = cleanFullName(raw);
  if (!clean) {
    return { ok: false, clean, issue: "الاسم الصريح مفقود." };
  }
  if (/[0-9٠-٩۰-۹]/.test(clean)) {
    return { ok: false, clean, issue: "الاسم الصريح يحتوي على أرقام." };
  }
  const parts = clean.split(" ").filter(Boolean);
  if (parts.length < 3 || parts.length > 5) {
    return { ok: false, clean, issue: "الاسم الصريح يجب أن يكون ثلاثياً على الأقل (مثلاً: علي حسن كريم)." };
  }
  if (!parts.every((part) => /^[\u0600-\u06FF]{2,14}$/.test(part))) {
    return { ok: false, clean, issue: "الاسم الصريح يجب أن يُكتب بأحرف عربية واضحة بدون رموز أو اختصارات." };
  }
  const uniqueParts = new Set(parts);
  if (uniqueParts.size < 2) {
    return { ok: false, clean, issue: "الاسم الصريح مكرر وغير واضح." };
  }
  const flat = clean.replace(/\s/g, "").toLowerCase();
  if (FAKE_WORDS.some((word) => flat.includes(word) || clean.toLowerCase().includes(word))) {
    return { ok: false, clean, issue: "الاسم الصريح يحتوي على كلمة غير حقيقية أو تجريبية." };
  }
  return { ok: true, clean, issue: "" };
}

/**
 * Validates the Iraqi Unified National ID number (12 numeric digits, rejecting trivial fake sequences).
 */
export function validateIraqiNationalId(raw: string): { ok: boolean; clean: string; issue: string } {
  const clean = normalizeDigits(raw);
  if (!clean) {
    return { ok: false, clean, issue: "الرقم الوطني مفقود." };
  }
  if (!/^\d{12}$/.test(clean)) {
    return { ok: false, clean, issue: "الرقم الوطني العراقي يجب أن يتكون من ١٢ رقماً بالضبط." };
  }
  const distinct = new Set(clean.split(""));
  if (distinct.size < 4) {
    return { ok: false, clean, issue: "الرقم الوطني يحتوي على تكرار غير منطقي ويحتاج للفحص." };
  }
  if ("01234567890123456789".includes(clean) || "98765432109876543210".includes(clean)) {
    return { ok: false, clean, issue: "الرقم الوطني تسلسلي غير صحيح ويحتاج للفحص." };
  }
  return { ok: true, clean, issue: "" };
}

export type CaptainIdentityStatus = "AUTO_APPROVED" | "NEEDS_REVIEW" | "APPROVED" | "REJECTED";

export type CaptainIdentityEvaluation = {
  status: "AUTO_APPROVED" | "NEEDS_REVIEW";
  issues: string[];
  cleanFullName: string;
  cleanNationalId: string;
};

/**
 * Evaluates a captain's identity form.
 * - If all required fields are complete, explicit, and valid (and National ID is not duplicated),
 *   the system auto-approves it (`AUTO_APPROVED`).
 * - If anything is missing, unclear, or defective, it routes to `NEEDS_REVIEW` for manual inspection
 *   and final owner approval in the Owner Panel.
 */
export function evaluateCaptainIdentityForm(input: {
  fullName: string;
  nationalId: string;
  tradeId: string;
  cityId: string;
  address: string;
  age: number | null;
  duplicateNationalId?: boolean;
}): CaptainIdentityEvaluation {
  const issues: string[] = [];

  const nameCheck = validateExplicitFullName(input.fullName);
  if (!nameCheck.ok) issues.push(nameCheck.issue);

  const idCheck = validateIraqiNationalId(input.nationalId);
  if (!idCheck.ok) issues.push(idCheck.issue);

  if (input.duplicateNationalId) {
    issues.push("الرقم الوطني مسجّل مسبقاً لحساب آخر ويحتاج فحص الإدارة.");
  }

  if (!String(input.tradeId ?? "").trim()) {
    issues.push("الحرفة غير محددة.");
  }
  if (!String(input.cityId ?? "").trim()) {
    issues.push("المحافظة غير محددة.");
  }
  if (String(input.address ?? "").trim().length < 3) {
    issues.push("العنوان التفصيلي ناقص أو غير واضح.");
  }
  const age = input.age == null ? NaN : Number(input.age);
  if (!Number.isFinite(age) || age < 18 || age > 80) {
    issues.push("العمر يجب أن يكون بين ١٨ و ٨٠ سنة.");
  }

  return {
    status: issues.length === 0 ? "AUTO_APPROVED" : "NEEDS_REVIEW",
    issues,
    cleanFullName: nameCheck.clean,
    cleanNationalId: idCheck.clean,
  };
}

export function maskNationalId(raw: string): string {
  const clean = normalizeDigits(raw);
  if (clean.length < 6) return clean ? "••••••" : "—";
  return `${clean.slice(0, 3)}••••••${clean.slice(-3)}`;
}
