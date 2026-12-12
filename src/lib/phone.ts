import { sealLocalEnvelope, unsealLocalEnvelope } from "@/lib/local-vault";

export function toIraqiPhone(value: unknown) {
  let digits = String(value ?? "").replace(/\D/g, "");
  if (digits.startsWith("00964")) digits = digits.slice(5);
  else if (digits.startsWith("964")) digits = digits.slice(3);
  if (digits.length === 10 && digits.startsWith("7")) digits = `0${digits}`;
  return /^07\d{9}$/.test(digits) ? digits : "";
}

export function isIraqiPhone(phone: string) {
  return toIraqiPhone(phone).length === 11;
}

export function rememberedCaptainPhone() {
  try {
    const raw = localStorage.getItem("harfaa-captain-number");
    const plain = raw ? unsealLocalEnvelope(raw) : "";
    return (plain || "").replace(/\s/g, "");
  } catch {
    return "";
  }
}

export function rememberCaptainPhone(phone: string) {
  const clean = phone.replace(/\s/g, "");
  try {
    if (isIraqiPhone(clean)) localStorage.setItem("harfaa-captain-number", sealLocalEnvelope(clean));
    else localStorage.removeItem("harfaa-captain-number");
  } catch {
    /* النسخة المنفصلة تبقى اختيارية */
  }
}

export function telHref(phone: string) {
  const clean = phone.replace(/[^\d+]/g, "");
  return isIraqiPhone(clean) || clean.startsWith("+") ? `tel:${clean}` : "";
}

export function hiddenPhoneLabel(phone: string) {
  return isIraqiPhone(phone) ? "مسجّل · الرقم مخفي" : "";
}
