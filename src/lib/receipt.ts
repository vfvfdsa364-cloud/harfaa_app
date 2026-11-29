import { APP_FEE_NAME, APP_FEE_RATE } from "@/lib/app-admin";
import { iqd } from "@/lib/format";
import { PAY_METHODS, type Payment } from "@/lib/store";

export function methodLabel(id: Payment["method"]) {
  if (id === "trial") return "اتفاق سابق";
  return PAY_METHODS.find((m) => m.id === id)?.label ?? id;
}

export function receiptWhen(ts: number) {
  return new Intl.DateTimeFormat("ar-IQ", {
    dateStyle: "full",
    timeStyle: "short",
  }).format(ts);
}

export function paymentSplit(pay: Payment) {
  const feeRate = pay.feeRate ?? APP_FEE_RATE;
  const fee = pay.fee ?? Math.round((pay.amount * feeRate) / 100);
  const captainNet = pay.captainNet ?? pay.amount - fee;
  return { feeRate, fee, captainNet };
}

export function receiptRows(pay: Payment) {
  const split = paymentSplit(pay);
  return [
    ["رقم الوصل", pay.id],
    ["التاريخ", receiptWhen(pay.createdAt)],
    ["الزبون", pay.customerName],
    ["هاتف الزبون", pay.customerPhone],
    ["الكابتن", pay.makerName],
    ["هاتف الحرفي", pay.makerPhone],
    ["الحرفة", pay.tradeName],
    ["المكان", `${pay.area}، ${pay.cityName}`],
    ["طريقة الدفع", methodLabel(pay.method)],
    ["مرجع الدفع", pay.reference],
    ["البيان", pay.note || "أجرة الكابتن"],
    ["الحالة", "مدفوع"],
    ["المبلغ", iqd(pay.amount)],
    [APP_FEE_NAME, `تم استقطاع عمولة التطبيق · ${iqd(split.fee)}`],
    ["صافي الكابتن", iqd(split.captainNet)],
  ];
}

export function receiptHtml(pay: Payment) {
  const rows = receiptRows(pay)
    .map(
      ([label, value]) =>
        `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`,
    )
    .join("");
  return `<!doctype html>
<html lang="ar" dir="rtl">
<meta charset="utf-8">
<title>وصل ${escapeHtml(pay.id)}</title>
<style>
  @page { size: A4; margin: 16mm; }
  body { font-family: "IBM Plex Sans Arabic", Tahoma, sans-serif; color: #111; margin: 0; }
  h1 { font-size: 22pt; margin: 0; }
  p { margin: 4px 0 12px; color: #333; }
  table { width: 100%; border-collapse: collapse; border-top: 1px solid #111; }
  th, td { border-bottom: 1px solid #ccc; text-align: right; padding: 8px 0; }
  th { width: 34%; color: #333; font-weight: 600; }
  .sum { margin-top: 8mm; padding-top: 4mm; border-top: 2px solid #111; font-size: 22pt; font-weight: 700; color: #111; }
</style>
<h1>حرفة</h1>
<p>وصل دفع إلكتروني للكابتن</p>
<table>${rows}</table>
<p class="sum">${escapeHtml(iqd(pay.amount))}</p>
</html>`;
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "\u0026amp;")
    .replaceAll("<", "\u0026lt;")
    .replaceAll(">", "\u0026gt;")
    .replaceAll("\"", "\u0026quot;");
}

export function downloadReceipt(pay: Payment) {
  const blob = new Blob([receiptHtml(pay)], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${pay.id}.html`;
  a.click();
  URL.revokeObjectURL(url);
}
