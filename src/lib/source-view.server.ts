import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import snapshot from "@/lib/source-snapshot.server.json";

const SKIP = /(\.test\.ts$|\/app-data\/|\/auth\/|routeTree\.gen\.ts$|zaincash-merchant\.server\.ts$|native-push\.server\.ts$|push-dispatch\.server\.ts$)/;

function redact(text: string) {
  return text
    .replace(/scrypt\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+/g, "scrypt$[محذوف]")
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "[رابط قاعدة البيانات]")
    .replace(/(api[_-]?key|secret|password|private[_-]?key|token)\s*[:=]\s*["'][^"']+["']/gi, "$1: \"[محذوف]\"")
    .replace(/process\.env\.(SESSION_SECRET|ZAINCASH_[A-Z0-9_]+|ASIAPAY_[A-Z0-9_]+|CARD_GATEWAY_[A-Z0-9_]+|SMS_API_[A-Z0-9_]+|OWNER_INITIAL_PIN|REVIEW_PASSWORD|DATABASE_URL|VAPID_[A-Z0-9_]+|FCM_[A-Z0-9_]+|APNS_[A-Z0-9_]+|BETTER_AUTH_[A-Z0-9_]+|GROK_AUTH_[A-Z0-9_]+)/g, "process.env.[محذوف]");
}

function fromDisk() {
  const root = process.cwd();
  const files: { path: string; text: string }[] = [];
  function walk(dir: string) {
    for (const name of readdirSync(dir)) {
      const abs = join(dir, name);
      const rel = relative(root, abs).replaceAll("\\", "/");
      if (SKIP.test(`/${rel}`) || /secret|credential|\.env|snapshot\.server\.json|zaincash-merchant|native-push\.server|push-dispatch\.server/i.test(rel)) continue;
      const info = statSync(abs);
      if (info.isDirectory()) {
        if (name === "node_modules" || name === "app-data" || name === "auth") continue;
        walk(abs);
        continue;
      }
      if (!/\.(ts|tsx|css|js|webmanifest)$/.test(name)) continue;
      files.push({ path: rel, text: redact(readFileSync(abs, "utf8")) });
    }
  }
  walk(join(root, "src"));
  for (const extra of ["public/sw.js", "public/manifest.webmanifest"]) {
    try {
      files.push({ path: extra, text: redact(readFileSync(join(root, extra), "utf8")) });
    } catch {
      /* الملف غير موجود على هذا الخادم */
    }
  }
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

function library() {
  try {
    const live = fromDisk();
    if (live.length > 5) return live;
  } catch {
    /* النسخة المدمجة */
  }
  return (snapshot as { path: string; text: string }[]).map((file) => ({ path: file.path, text: redact(file.text) }));
}

function dutyOf(path: string) {
  const named: Record<string, string> = {
    "public/manifest.webmanifest": "تعريف التطبيق للجوال: الاسم، الأيقونة، واتجاه الشاشة.",
    "public/sw.js": "عامل الخدمة. يُبقي التطبيق يعمل ويصلّه التنبيه حتى لو أُغلقت الشاشة.",
    "src/styles.css": "ألوان التطبيق وشكل الحقول والأزرار في الوضع الفاتح والداكن.",
    "src/router.tsx": "يربط الصفحات ببعضها ويشغّل التطبيق.",
    "src/web-push.d.ts": "تعريف أنواع التنبيه حتى يفهمها المحرر.",
    "src/captain/credit.tsx": "رصيد الكابتن وشحن بطاقة حرفة.",
    "src/captain/earn.tsx": "أرباح الكابتن وما دخل حسابه.",
    "src/captain/home.tsx": "الصفحة الأولى لنسخة الكابتن: الرادار والطلبات.",
    "src/captain/index.ts": "يجمع أجزاء نسخة الكابتن في مكان واحد.",
    "src/captain/job-card.tsx": "بطاقة الطلب كما يراها الكابتن.",
    "src/captain/job.tsx": "تفاصيل طلب واحد عند الكابتن: الاتفاق والذهاب والعمل.",
    "src/captain/jobs.tsx": "قائمة طلبات الكابتن.",
    "src/captain/radar.tsx": "رادار البحث الذي يدور حتى يصل طلب.",
    "src/captain/register.tsx": "تسجيل الكابتن: الهاتف والمهنة والخبرة والعنوان.",
    "src/captain/waze-go.tsx": "زر التوجه إلى الزبون عبر ويز بعد الاتفاق.",
    "src/components/captain-alarm.tsx": "رنة الطلب الجديد عند الكابتن.",
    "src/components/captain-map.tsx": "خريطة موقع الكابتن والزبون.",
    "src/components/chunk-guard.tsx": "إذا انقطع تحميل جزء من التطبيق يعيد المحاولة.",
    "src/components/exit-mark.tsx": "زر الخروج × من البطاقات والنوافذ.",
    "src/components/hydrate.tsx": "يسترجع بيانات الهاتف المحفوظة عند فتح التطبيق.",
    "src/components/job-chat.tsx": "المحادثة بين الزبون والكابتن، ومنها الرسالة الصوتية.",
    "src/components/legal-page.tsx": "شكل صفحات الشروط والخصوصية ورد الأموال.",
    "src/components/maker-card.tsx": "بطاقة الحرفي داخل شبكة المهن.",
    "src/components/owner-fee-alarm.tsx": "تنبيه فريق حرفة إذا وصلت عمولة.",
    "src/components/pay-dialog.tsx": "نافذة الدفع والوصل.",
    "src/components/preferences.tsx": "يحفظ إعدادات الصوت والخط والوضع على الهاتف.",
    "src/components/preview-host-bridge.tsx": "يربط المعاينة داخل المنصة، وليس شاشة الزبون.",
    "src/components/rate-captain.tsx": "نجوم تقييم الكابتن بعد انتهاء العمل.",
    "src/components/register-dialog.tsx": "تسجيل الزبون برقمه وموافقته على الشروط.",
    "src/components/request-dialog.tsx": "إرسال الطلب واختيار المبلغ وتأكيد الاتفاق.",
    "src/components/safety.tsx": "زر الأمان والطوارئ ٩١١.",
    "src/components/shell.tsx": "إطار التطبيق: الرأس والقائمة السفلية ونسخة الزبون أو الكابتن.",
    "src/components/trade-mark.tsx": "أيقونة المهنة الصغيرة.",
    "src/components/trade-picture.tsx": "صورة توضيحية للمهنة.",
    "src/components/vehicle-papers.tsx": "مستمسكات المركبة والمعدة الثقيلة وإرسالها للإدارة.",
    "src/data/briefs.ts": "أسئلة كل حرفة حتى يفهم الكابتن طلب الزبون.",
    "src/data/catalog.ts": "كل المهن والمحافظات والمناطق وأسعارها.",
    "src/data/tones.ts": "نغمات الأزرار والرنة.",
    "src/lib/account.ts": "بيانات الحساب المشتركة.",
    "src/lib/admin-phone.server.ts": "يخفي هاتف الإدارة عن الزبون والكابتن.",
    "src/lib/app-admin.ts": "رقم إصدار التطبيق وحساب كي.",
    "src/lib/app-lock.ts": "قفل التطبيق أو فتحه بأمر فريق حرفة.",
    "src/lib/ban-reasons.ts": "أسباب حظر المستخدم.",
    "src/lib/bans.server.ts": "تنفيذ الحظر ورفعه على الخادم.",
    "src/lib/brand.tsx": "شعار نسخة الزبون وشعار نسخة الكابتن.",
    "src/lib/chat-message.ts": "شكل الرسالة النصية والصوتية وحفظها.",
    "src/lib/chime.ts": "تشغيل النغمات والرنة المزعجة.",
    "src/lib/cn.ts": "دمج تنسيقات الشكل.",
    "src/lib/control.ts": "أوامر لوحة فريق حرفة: الملخص والحظر والبرمجيات.",
    "src/lib/credit.ts": "فئات بطاقات الرصيد ونسبة الاستقطاع.",
    "src/lib/db.ts": "الاتصال بقاعدة البيانات.",
    "src/lib/env.server.ts": "قراءة مفاتيح الخادم من دون إظهارها.",
    "src/lib/error-component.tsx": "صفحة تظهر إذا تعطل جزء من التطبيق.",
    "src/lib/format.ts": "كتابة المبالغ والأرقام بالعربية.",
    "src/lib/fresh-load.ts": "تحديث الصفحة إذا تغيّرت النسخة.",
    "src/lib/geo.ts": "الموقع والمسافة وفتح ويز فقط.",
    "src/lib/i18n.ts": "نصوص العربية والإنجليزية والكردية.",
    "src/lib/job-chat.ts": "إرسال المحادثة بين الهاتفين.",
    "src/lib/live-jobs.ts": "نقل الطلب الحي من هاتف الزبون إلى هاتف الكابتن.",
    "src/lib/members.ts": "سجل أرقام من سجّل في التطبيق.",
    "src/lib/notice.ts": "رسالة تنبيه قصيرة داخل التطبيق.",
    "src/lib/owner-guard.server.ts": "يفحص الرقم السري ويقفل اللوحة بعد خمس محاولات.",
    "src/lib/pdf-sheet.ts": "صنع ملف PDF للمستمسكات والوصل.",
    "src/lib/phone.ts": "التحقق من رقم الهاتف العراقي وزر الاتصال.",
    "src/lib/preview-embedder-origin.ts": "عنوان المعاينة داخل المنصة.",
    "src/lib/preview-host-bridge.ts": "جسر المعاينة، لا يراه المستخدم.",
    "src/lib/preview-path-prefix.ts": "مسار المعاينة إذا فُتح التطبيق داخل إطار.",
    "src/lib/push-server.ts": "إرسال التنبيه إلى هاتف الكابتن.",
    "src/lib/receipt.ts": "تفاصيل وصل الدفع.",
    "src/lib/review-demo.ts": "حساب تجريبي لفريق مراجعة المتجر.",
    "src/lib/share.ts": "مشاركة رابط التطبيق.",
    "src/lib/source-view.server.ts": "يجلب البرمجيات إلى لوحة فريق حرفة ويشرحها.",
    "src/lib/store.ts": "ذاكرة التطبيق: الحساب والطلبات والموقع والإعدادات.",
    "src/lib/vehicle.ts": "حفظ مستمسكات المركبة على الخادم.",
    "src/lib/wake-push.ts": "إيقاظ هاتف الكابتن عند وصول طلب.",
    "src/lib/wallet.ts": "الرصيد وخصم النسبة وطباعة البطاقات.",
    "src/lib/whatsapp.ts": "فتح محادثة واتساب من دون إرسال الطلب تلقائياً.",
    "src/routes/__root.tsx": "هيكل الصفحة: اللغة، الأمان، وتسجيل عامل الخدمة.",
    "src/routes/c.$id.tsx": "صفحة مهنة واحدة وأسئلة الزبون عنها.",
    "src/routes/captain.earn.tsx": "صفحة أرباح الكابتن.",
    "src/routes/captain.index.tsx": "مدخل نسخة الكابتن.",
    "src/routes/captain.j.$id.tsx": "صفحة طلب بعينه عند الكابتن.",
    "src/routes/captain.jobs.tsx": "صفحة قائمة الطلبات عند الكابتن.",
    "src/routes/captain.tsx": "غلاف مسارات نسخة الكابتن.",
    "src/routes/index.tsx": "الصفحة الرئيسية لنسخة الزبون والمهن.",
    "src/routes/m.$id.tsx": "صفحة حرفي واحد.",
    "src/routes/owner.tsx": "لوحة فريق حرفة نفسها.",
    "src/routes/privacy.tsx": "سياسة الخصوصية.",
    "src/routes/receipt.$id.tsx": "صفحة الوصل للطباعة والتنزيل.",
    "src/routes/refund.tsx": "سياسة رد الأموال.",
    "src/routes/requests.tsx": "طلبات الزبون وحالة الاتفاق ومسار الكابتن.",
    "src/routes/review.tsx": "دخول حساب المراجعة.",
    "src/routes/saved.tsx": "المهن التي فضّلها الزبون.",
    "src/routes/settings.tsx": "الإعدادات للنسختين.",
    "src/routes/terms.tsx": "شروط الاستخدام وحدود المسؤولية.",
  };
  return named[path] ?? "جزء من برمجية حرفة.";
}

function faultsOf(files: { path: string; text: string }[]) {
  const paths = new Set(files.map((file) => file.path));
  const linked = new Set<string>();
  const exts = ["", ".ts", ".tsx", ".js", "/index.ts", "/index.tsx"];
  for (const file of files) {
    if (file.path === "src/lib/source-view.server.ts") continue;
    for (const match of file.text.matchAll(/(?:from|import)\s*\(?["']([^"']+)["']/g)) {
      const spec = match[1];
      const raw = spec.startsWith("@/")
        ? `src/${spec.slice(2)}`
        : spec.startsWith(".")
          ? join(dirname(file.path), spec).replaceAll("\\", "/")
          : "";
      if (!raw) continue;
      for (const ext of exts) {
        const candidate = `${raw}${ext}`;
        if (paths.has(candidate)) linked.add(candidate);
      }
    }
  }
  const out = new Map<string, string>();
  for (const file of files) {
    if (!file.text.trim()) {
      out.set(file.path, "الملف فارغ ولا يؤدي عملاً.");
      continue;
    }
    if (file.path.endsWith(".webmanifest")) {
      try {
        JSON.parse(file.text);
      } catch {
        out.set(file.path, "تعريف التطبيق غير صالح. الجوال قد يرفض التثبيت.");
      }
      continue;
    }
    const entry = file.path.startsWith("src/routes/") || file.path === "src/router.tsx" || file.path === "src/styles.css" || file.path === "public/sw.js" || file.path.endsWith(".d.ts");
    if (!entry && !linked.has(file.path)) out.set(file.path, "غير مربوط بأي شاشة. موجود في الملفات ولا يعمل.");
  }
  return out;
}

export function readSource(path: string): { files?: { path: string; bytes: number; duty: string; fault: string }[]; path?: string; text?: string; duty?: string; fault?: string } {
  const files = library();
  const faults = faultsOf(files);
  const clean = path.replaceAll("\\", "/").replace(/^\/+/, "");
  if (!clean) {
    return {
      files: files
        .map((file) => ({
          path: file.path,
          bytes: file.text.length,
          duty: dutyOf(file.path),
          fault: faults.get(file.path) ?? "",
        }))
        .sort((a, b) => Number(Boolean(b.fault)) - Number(Boolean(a.fault)) || a.duty.localeCompare(b.duty, "ar")),
    };
  }
  const hit = files.find((file) => file.path === clean);
  if (!hit) throw new Error("الملف غير موجود");
  return { path: hit.path, text: hit.text, duty: dutyOf(hit.path), fault: faults.get(hit.path) ?? "" };
}
