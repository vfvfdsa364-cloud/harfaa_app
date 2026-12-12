/** اسم الخصم. النسبة 10٪ على كل الحرف. */
export const APP_FEE_NAME = "عمولة التطبيق";
export const APP_FEE_RATE = 10;
export const TRIAL_UNTIL = "2027-02-07";
export const TRIAL_NOTICE = "يقتصر دور حرفة على الوساطة. عقد العمل وآثاره بين الزبون والكابتن وحدهما، ولا يكون فريق حرفة رباً للعمل ولا ضامناً ولا طرفاً في العقد.";
export const TRIAL_UNTIL_NOTE = "كل مطالبة عن العمل تُوجَّه إلى الطرف الآخر، من غير إسقاط حق لا يجوز التنازل عنه.";
export const TRIAL_FREE = false;
declare const __HARFAA_BUILD_ID__: string | undefined;

export const APP_VERSION = "1.4.55";
export const APP_BUILD_ID = typeof __HARFAA_BUILD_ID__ === "string" && __HARFAA_BUILD_ID__ ? __HARFAA_BUILD_ID__ : APP_VERSION;

export const APP_RELEASES = [
  { version: "1.4.55", note: "ملفات الهوية برموز ثابتة. الرقم الوطني للكابتن فقط، ويُفتح من المالك مع سجل، ولا يُستخدم في المطابقة." },
  { version: "1.4.54", note: "سحب المالك صار من أرباح العمولة فقط. أرصدة الكباتن والزبائن للاطلاع وغير قابلة للسحب." },
  { version: "1.4.53", note: "الحساب المؤمَّن لا يُستعاد من جهاز آخر إلا إذا كانت بصمة الجهاز نفسه هي الموافق عليها." },
  { version: "1.4.52", note: "الزبون والكابتن يشحنان من زين كاش وآسيا حوالة، ويسحبان رصيدهما إلى زين كاش أو آسيا أو سوبر كي." },
  { version: "1.4.51", note: "خروج مباشر من التطبيق دون طبقات متراكمة، وتحديث تلقائي فوري للتطبيق والموقع عند كل دخول." },
  { version: "1.4.50", note: "مسح بيانات الجهاز لا يُظهر التحذير إذا كان الحساب سليماً، وأيقونة الملف صارت داخل الإعدادات." },
  { version: "1.4.49", note: "الحرفي الموافق عليه في لوحة المالك يظهر للزبون." },
  { version: "1.4.48", note: "عمولة ١٠٪ تظهر على الطلب المكتمل بعد خصمها من المحفظة." },
  { version: "1.4.47", note: "زر الطلب المفتوح ينقل الطلب إلى التنفيذ." },
  { version: "1.4.44", note: "شحن زين كاش يفتح للكابتن المسجّل من جهازه حتى لو انقطعت الجلسة." },
  { version: "1.4.43", note: "الاستمارة المكتملة تُفتح فورًا، ويراجعها فريق حرفة بعد الفتح." },
  { version: "1.4.42", note: "الاستمارة الناقصة تُحفظ على الجهاز وتعود عند الرجوع." },
  { version: "1.4.41", note: "التسجيل صار برقم عراقي فقط، بلا حي أو مدينة، والطلب بموقع الهاتف." },
  { version: "1.4.16", note: "شحن المحفظة عبر زين كاش من صفحة أجور الكابتن." },
  { version: "1.3.0", note: "فصل بيانات الزبون عن الحرفي، وشروط المسؤولية المحدودة." },
  { version: "1.2.0", note: "المحادثة والرسائل الصوتية بين الزبون والكابتن." },
  { version: "1.1.0", note: "الاتفاق، التقييم، وعمولة ١٠٪ داخل التطبيق." },
  { version: "1.0.0", note: "نسخة الزبون ونسخة الكابتن وطلبات الحِرف." },
] as const;

export function appFeeSplit(amount: number, rate = APP_FEE_RATE) {
  const feeRate = Math.min(30, Math.max(0, Math.round(rate)));
  const fee = Math.round((amount * feeRate) / 100);
  return { feeRate, fee, captainNet: amount - fee };
}

export const NOTICE_MS = 24 * 60 * 60 * 1000;

export function noticeVisible(registeredAt: number | null | undefined, now = Date.now()) {
  if (!registeredAt) return true;
  return now - registeredAt < NOTICE_MS;
}

export function trialNoticeActive(now = Date.now()) {
  if (!TRIAL_FREE) return false;
  return now < Date.parse(`${TRIAL_UNTIL}T21:00:00Z`);
}
