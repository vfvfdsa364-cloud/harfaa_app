import { inspectionBill } from "@/lib/bill";
import { iqd } from "@/lib/format";

export function VisitBill({ tradeId, quote }: { tradeId?: string; quote: number }) {
  const bill = inspectionBill(tradeId, quote);
  if (!bill.visit) {
    return <p className="due-flash rounded-2xl px-3 py-2 text-base font-bold">السعر المتفق عليه: {iqd(bill.amount)}</p>;
  }
  return (
    <div className="grid gap-1 rounded-2xl bg-[#e7f6ee] px-3 py-2 text-sm text-[#146c36]">
      <p className="due-flash rounded-xl px-3 py-1.5 text-base font-bold">السعر المتفق عليه: {iqd(bill.amount)}</p>
      <p>كشفية المعاينة {iqd(bill.off)} مشمولة في السعر، وليست زيادة.</p>
    </div>
  );
}
