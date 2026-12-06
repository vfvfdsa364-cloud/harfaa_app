const FAKE = ["اساسيات", "أساسيات", "اساس", "تجريب", "اختبار", "كابتن", "زبون", "حرفة", "test", "demo", "user"];

/** اسم كابتن حقيقي: اسمان عربيان على الأقل، بلا أرقام ولا كلمة تجريبية. */
export function isRealPersonName(value: string) {
  const name = String(value ?? "").replace(/\s+/g, " ").trim();
  const parts = name.split(" ").filter(Boolean);
  if (parts.length < 2 || parts.length > 4) return false;
  if (/[0-9٠-٩]/.test(name)) return false;
  if (!parts.every((part) => /^[\u0600-\u06FF]{2,12}$/.test(part))) return false;
  const flat = name.replace(/\s/g, "");
  if (FAKE.some((word) => flat.includes(word) || name.toLowerCase().includes(word))) return false;
  return true;
}

export function assertRealPersonName(value: string) {
  const name = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!isRealPersonName(name)) throw new Error("اكتب الاسم الحقيقي: اسمان عربيان على الأقل، من غير أرقام أو كلمة تجريبية.");
  return name;
}
