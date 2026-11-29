import { createFileRoute, Link } from "@tanstack/react-router";
import { Download, Printer } from "lucide-react";
import { Shell } from "@/components/shell";
import { iqd } from "@/lib/format";
import { downloadReceipt, methodLabel, receiptRows, receiptWhen } from "@/lib/receipt";
import { useApp } from "@/lib/store";

export const Route = createFileRoute("/receipt/$id")({
  component: ReceiptPage,
});

function ReceiptPage() {
  const { id } = Route.useParams();
  const pay = useApp((s) => s.payments.find((item) => item.id === id));

  if (!pay) {
    return (
      <Shell>
        <p className="text-stone">هذا الإيصال غير موجود على الجهاز.</p>
        <Link to="/" className="mt-3 inline-flex font-semibold text-copper">
          رجوع
        </Link>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="no-print mx-auto mb-4 flex max-w-lg gap-2">
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-copper font-semibold text-on-copper"
        >
          <Printer className="size-5" />
          طباعة الوصل
        </button>
        <button
          type="button"
          onClick={() => downloadReceipt(pay)}
          className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-sand font-semibold"
        >
          <Download className="size-5" />
          تنزيل الوصل
        </button>
      </div>
      <article className="receipt mx-auto max-w-lg rounded-3xl bg-paper p-5 ring-1 ring-line">
        <p className="text-xs font-semibold tracking-[0.16em] text-copper" dir="ltr">
          حرفة
        </p>
        <h1 className="mt-1 text-2xl font-bold">وصل دفع</h1>
        <p className="text-sm text-stone">{receiptWhen(pay.createdAt)}</p>
        <dl className="mt-4 divide-y divide-line">
          {receiptRows(pay).map(([label, value]) => (
            <div key={label} className="flex items-start justify-between gap-4 py-2 text-sm">
              <dt className="text-stone">{label}</dt>
              <dd className="text-end font-semibold" dir="auto">
                {value}
              </dd>
            </div>
          ))}
        </dl>
        <p className="receipt-sum mt-4 text-2xl font-bold">{iqd(pay.amount)}</p>
        <p className="mt-1 text-sm text-stone">
          مدفوع عبر {methodLabel(pay.method)} إلى {pay.makerName}
        </p>
      </article>
    </Shell>
  );
}