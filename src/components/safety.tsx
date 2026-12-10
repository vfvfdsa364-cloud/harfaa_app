import * as Dialog from "@radix-ui/react-dialog";
import { Phone, ShieldCheck, X } from "lucide-react";
import { APP_VERSION } from "@/lib/app-admin";
import { waHref } from "@/lib/whatsapp";

export function SafetyMark({ className = "size-14" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <path d="M32 4 54 12v18c0 14.2-8.8 24.6-22 30C18.8 54.6 10 44.2 10 30V12L32 4z" fill="#123a66" />
      <path d="M32 10 48 16v13.2c0 10.6-6.4 18.4-16 22.6-9.6-4.2-16-12-16-22.6V16L32 10z" fill="#1a4f86" />
      <path d="m22 32 7 7 14-16" fill="none" stroke="#f0c014" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function SafetyCard({ role }: { role: "customer" | "captain" }) {
  const edition = role === "captain" ? "نسخة الكابتن" : "نسخة الزبون";
  return (
    <details className="overflow-hidden rounded-[1.6rem] bg-paper text-ink ring-1 ring-white/10">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 bg-[#123a66] px-4 py-3 text-white">
        <span className="flex items-center gap-3">
          <SafetyMark className="size-10" />
          <span>
            <span className="block text-base font-bold">أمان ومساعدة</span>
            <span className="block text-xs text-white/75">{edition} · {APP_VERSION}</span>
          </span>
        </span>
        <span className="text-xs font-semibold text-[#f0c014]">افتح</span>
      </summary>
      <div className="px-4 py-3.5">
        <h3 className="font-semibold">المساعدة</h3>
        <ul className="mt-2 grid gap-1.5 text-sm leading-6 text-stone">
          {role === "captain" ? (
            <>
              <li>اقبل الطلب الذي يناسب حرفتك ومحافظتك فقط.</li>
              <li>لا تبدأ العمل قبل اتفاق المبلغ مع الزبون.</li>
              <li>بعد انتهاء العمل تُحذف بيانات الزبون من طلبك.</li>
            </>
          ) : (
            <>
              <li>اختر الحرفة، صف الشغل، ثم أرسل الطلب.</li>
              <li>لا تؤكد المبلغ قبل أن يناسبك عرض الحرفي.</li>
              <li>التقييم بعد انتهاء العمل يرفع الكابتن الجيد.</li>
            </>
          )}
        </ul>
        <a
          href={waHref(null, `مساعدة من فريق حرفة. أستخدم ${edition} إصدار ${APP_VERSION}`)}
          target="_blank"
          rel="noreferrer"
          className="mt-3 inline-flex h-11 items-center rounded-xl bg-[#1a4f86] px-4 text-sm font-semibold text-white"
        >
          مساعدة فريق حرفة
        </a>
      </div>
      <div className="border-t border-line/50 px-4 py-3.5">
        <h3 className="font-semibold">طلب الطوارئ</h3>
        <p className="mt-1 text-sm text-stone">للخطر المباشر فقط. الزر يتصل بـ ٩١١.</p>
        <a href="tel:911" className="mt-3 flex h-12 items-center justify-center gap-2 rounded-2xl bg-[#c62828] text-base font-bold text-white">
          <Phone className="size-5" />
          اتصل ٩١١
        </a>
      </div>
    </details>
  );
}

export function SafetyButton({
  role,
  onOpenChange,
  tabIndex,
}: {
  role: "customer" | "captain";
  onOpenChange?: (open: boolean) => void;
  tabIndex?: number;
}) {
  return (
    <Dialog.Root onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          tabIndex={tabIndex}
          aria-label="الأمان والمساعدة"
          className="harfaa-tap flex size-10 items-center justify-center rounded-full bg-[#123a66] text-white sm:size-11"
        >
          <ShieldCheck className="size-5" />
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="harfaa-backdrop-in fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]" />
        <Dialog.Content className="harfaa-sheet-in sheet-max fixed inset-x-0 bottom-0 z-50 overflow-y-auto rounded-t-3xl bg-paper p-4 text-ink shadow-xl">
          <div className="mb-3 flex items-center justify-between">
            <Dialog.Title className="font-bold">الأمان والمساعدة</Dialog.Title>
            <Dialog.Close aria-label="إغلاق" className="harfaa-tap flex size-10 items-center justify-center rounded-full bg-[#f0c014] text-[#1c1712]">
              <X className="size-5" />
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">مساعدة التطبيق وطلب الطوارئ ٩١١</Dialog.Description>
          <SafetyCard role={role} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
