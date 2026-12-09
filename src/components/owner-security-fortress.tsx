import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { HarfaaShieldSealIcon } from "@/components/artisan-icons";
import { cn } from "@/lib/cn";

const STORAGE_KEY = "harfaa-supply-chain-checklist-v1";

type SupplyItem = {
  id: string;
  platform: "GitHub" | "Vercel" | "Grok" | "Google AI Studio";
  title: string;
  detail: string;
};

const SUPPLY_CHAIN_ITEMS: SupplyItem[] = [
  {
    id: "gh-2fa",
    platform: "GitHub",
    title: "تفعيل المصادقة الثنائية (2FA / Passkey)",
    detail: "تأمين حساب GitHub بتطبيق مصادقة أو Passkey بدلاً من الرسائل النصية فقط.",
  },
  {
    id: "gh-branch",
    platform: "GitHub",
    title: "حماية الفرع الرئيسي (Branch Protection)",
    detail: "منع الرفع القسري (Force Push) والحذف العرضي على الفرع الرئيسي للمشروع.",
  },
  {
    id: "gh-secrets",
    platform: "GitHub",
    title: "تفعيل Secret Scanning و Dependabot",
    detail: "منع تسرب المفاتيح في المستودع واستلام تنبيهات تحديث الحزم الأمنية أسبوعياً.",
  },
  {
    id: "vc-2fa",
    platform: "Vercel",
    title: "تفعيل 2FA و Deployment Protection",
    detail: "قفل روابط المعاينة (Preview URLs) ومنع وصول غير المصرح لهم إلى لوحة النشر.",
  },
  {
    id: "vc-env",
    platform: "Vercel",
    title: "عزل المتغيرات السرية داخل Environment Variables",
    detail: "حفظ DATABASE_URL و SESSION_SECRET و ZAINCASH_* في بيئة الإنتاج المشفرة فقط.",
  },
  {
    id: "vc-tokens",
    platform: "Vercel",
    title: "مراجعة الـ Tokens والربط الخارجي",
    detail: "إلغاء أي Token قديم غير مستخدم ومراجعة سجل النشاط شهرياً.",
  },
  {
    id: "gr-2fa",
    platform: "Grok",
    title: "تأمين حساب Grok وبريده بالمصادقة الثنائية",
    detail: "قفل الحساب بكلمة مرور فريدة ومصادقة ثنائية ومراجعة الجلسات النشطة.",
  },
  {
    id: "gr-secrets",
    platform: "Grok",
    title: "عدم مشاركة مفاتيح الإنتاج أو كلمات السر",
    detail: "إبقاء كلمات السر وأسرار الدفع وقواعد البيانات خارج المحادثات تماماً.",
  },
  {
    id: "ga-2fa",
    platform: "Google AI Studio",
    title: "حماية حساب Google بالتحقق بخطوتين / Passkey",
    detail: "تفعيل التحقق بخطوتين ومراجعة الأجهزة المتصلة بحساب Google المرتبط.",
  },
  {
    id: "ga-keys",
    platform: "Google AI Studio",
    title: "تقييد مفاتيح API وتدويرها دورياً",
    detail: "تحديد صلاحيات كل مفتاح وعدم لصق أي مفتاح خاص داخل ملفات الواجهة.",
  },
];

const ACTIVE_SHIELDS = [
  {
    title: "إخفاء بصمة الخادم والكود",
    detail: "تعطيل خرائط المصدر (sourcemap: false) وحذف ترويسات Server / X-Powered-By وحجب ملفات الإعدادات.",
  },
  {
    title: "درع المسارات وأدوات الاختراق",
    detail: "حظر فوري لطلبات الفحص الآلية (sqlmap / nuclei / ffuf / nikto) ومسارات .env و .git و migrations.",
  },
  {
    title: "ترويسات أمان صارمة",
    detail: "تفعيل CSP مع Nonce، و HSTS Preload، و X-Frame-Options: DENY، و COOP/CORP، ومنع أرشفة لوحة المالك.",
  },
  {
    title: "حماية الهوية والمال والجلسات",
    detail: "التحقق من الصلاحيات على الخادم، وتحديد معدل الطلبات، وحفظ الرقم الوطني وبيانات المحافظ بسرية تامة.",
  },
];

export function OwnerSecurityFortress() {
  const [checked, setChecked] = useState<Record<string, boolean>>({});

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, boolean>;
        if (parsed && typeof parsed === "object") setChecked(parsed);
      }
    } catch {
      /* ignore storage read errors */
    }
  }, []);

  function toggle(id: string) {
    setChecked((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore storage write errors */
      }
      return next;
    });
  }

  const doneCount = SUPPLY_CHAIN_ITEMS.filter((item) => checked[item.id]).length;

  return (
    <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-[#10233d] text-[#f0c014]">
            <HarfaaShieldSealIcon className="size-5" />
          </span>
          <div>
            <h2 className="text-sm font-bold">درع حرفة وحماية سلسلة المشروع</h2>
            <p className="mt-0.5 text-xs leading-5 text-stone">
              طبقات الحماية البرمجية الفعّالة داخل الخادم + قائمة قفل الحسابات الخارجية المرتبطة بالمشروع.
            </p>
          </div>
        </div>
        <span className="shrink-0 text-xs font-bold tabular-nums text-[#146c36]">
          {doneCount}/{SUPPLY_CHAIN_ITEMS.length}
        </span>
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {ACTIVE_SHIELDS.map((item) => (
          <div key={item.title} className="rounded-2xl bg-sand/50 p-3 ring-1 ring-line/70">
            <p className="text-xs font-bold text-[#146c36]">{item.title}</p>
            <p className="mt-1 text-xs leading-5 text-stone">{item.detail}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 border-t border-line pt-3">
        <p className="text-xs font-bold text-ink">
          قائمة حماية سلسلة الحسابات (GitHub · Vercel · Grok · Google AI Studio)
        </p>
        <p className="mt-0.5 text-[11px] leading-5 text-stone">
          لأسباب أمنية لا يدخل التطبيق إلى حساباتك الخارجية؛ طبّق كل خطوة في إعدادات المنصة المعنية ثم ضع علامة تم لمتابعة جاهزية مشروعك.
        </p>

        <ul className="mt-3 grid gap-2">
          {SUPPLY_CHAIN_ITEMS.map((item) => {
            const isDone = Boolean(checked[item.id]);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => toggle(item.id)}
                  className={cn(
                    "flex w-full items-start gap-3 rounded-2xl px-3 py-2.5 text-start ring-1 transition-colors",
                    isDone
                      ? "bg-[#146c36]/10 ring-[#146c36]/30"
                      : "bg-sand/40 ring-line hover:bg-sand/70",
                  )}
                >
                  <span
                    className={cn(
                      "mt-0.5 grid size-5 shrink-0 place-items-center rounded-md ring-1",
                      isDone
                        ? "bg-[#146c36] text-white ring-[#146c36]"
                        : "bg-white text-transparent ring-line",
                    )}
                  >
                    <Check className="size-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-bold text-ink">
                      <span className="text-[#123a66]">{item.platform}</span>
                      {" · "}
                      {item.title}
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-5 text-stone">
                      {item.detail}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
