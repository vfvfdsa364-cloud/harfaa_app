export function isIraqiPhone(phone: string) {
  return /^07\d{9}$/.test(phone.replace(/\s/g, ""));
}

export function rememberedCaptainPhone() {
  try {
    return (localStorage.getItem("harfaa-captain-number") || "").replace(/\s/g, "");
  } catch {
    return "";
  }
}

export function rememberCaptainPhone(phone: string) {
  const clean = phone.replace(/\s/g, "");
  try {
    if (isIraqiPhone(clean)) localStorage.setItem("harfaa-captain-number", clean);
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
