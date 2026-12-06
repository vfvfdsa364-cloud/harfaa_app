import { isRealPersonName } from "@/lib/real-name";

/** خلل يوقف الفتح أو التسجيل أو الطلبات، بصيغة يقدر المستخدم يصححها من الاستمارة. */
export function formWarn(message: string) {
  const text = String(message ?? "").replace(/\s+/g, " ").trim();
  if (!text || text === "slow") return "";
  if (/^failed to fetch$|^load failed$|^networkerror/i.test(text)) {
    return "⚠️ تعذر الاتصال. فتح التطبيق والتسجيل والطلبات تتوقف حتى يعود الإنترنت.";
  }
  const body = text.replace(/^⚠️\s*/, "");
  return `⚠️ ${body}`;
}

export function captainFormWarn(captain: { name?: string; tradeId?: string; cityId?: string; age?: number | null; phone?: string } | null) {
  if (!captain) return "";
  const gaps: string[] = [];
  if (!isRealPersonName(captain.name ?? "")) gaps.push("الاسم الحقيقي");
  if (!captain.tradeId) gaps.push("الحرفة");
  if (captain.age != null && captain.age < 18) gaps.push("العمر");
  if (!/^07\d{9}$/.test(String(captain.phone ?? "").replace(/\s/g, ""))) gaps.push("رقم الهاتف");
  if (!gaps.length) return "";
  return `⚠️ الاستمارة ناقصة: ${gaps.join(" و")}. عدّلها حتى تُفتح الطلبات.`;
}
