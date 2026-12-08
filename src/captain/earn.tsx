import { useEffect } from "react";
import { Link } from "@tanstack/react-router";
import { HarfaWallet } from "@/components/harfa-wallet";
import { Shell } from "@/components/shell";
import { cashCommission } from "@/lib/credit";
import { iqd, timeAgo } from "@/lib/format";
import { paymentSplit } from "@/lib/receipt";
import { useApp, type Payment } from "@/lib/store";

function jobAmount(job: { earned?: number | null; quote?: number | null }) {
  const earned = Math.round(job.earned ?? 0);
  if (earned > 0) return earned;
  return Math.max(0, Math.round(job.quote ?? 0));
}

function waived(pay: Payment) {
  return pay.method === "trial" || pay.note.includes("مجانية") || pay.note.includes("لم تُستقطع");
}

function feeOf(amount: number, pay?: Payment) {
  if (pay && waived(pay)) return 0;
  const recorded = pay ? paymentSplit(pay).fee : 0;
  if (recorded > 0) return recorded;
  return cashCommission(amount);
}

export function CaptainEarn() {
  const captain = useApp((s) => s.captain);
  const jobs = useApp((s) => s.captainJobs);
  const payments = useApp((s) => s.payments);
  const done = jobs.filter((job) => job.status === "done");
  const mine = captain ? payments.filter((pay) => pay.makerPhone === captain.phone || pay.makerName === captain.name) : [];
  const agreed = done.reduce((sum, job) => sum + jobAmount(job), 0);
  const fee = done.reduce((sum, job) => {
    const pay = mine.find((item) => item.requestId === job.requestId);
    return sum + feeOf(jobAmount(job), pay);
  }, 0);
  const paid = Math.max(0, agreed - fee);

  useEffect(() => {
    if (!captain) return;
    const finished = jobs.filter((job) => job.status === "done");
    let changed = false;
    const next = payments.map((pay) => {
      if (pay.makerPhone !== captain.phone && pay.makerName !== captain.name) return pay;
      if (waived(pay) || pay.fee > 0) return pay;
      const linked = finished.find((item) => item.requestId && item.requestId === pay.requestId);
      const only = !pay.requestId && finished.length === 1 ? finished[0] : undefined;
      const job = linked ?? only;
      if (!job) return pay;
      const amount = jobAmount(job) || Math.max(0, Math.round(pay.amount));
      const cut = cashCommission(amount);
      if (cut <= 0) return pay;
      changed = true;
      return {
        ...pay,
        amount,
        fee: cut,
        feeRate: 10,
        captainNet: Math.max(0, amount - cut),
        feeDeducted: true,
      };
    });
    if (changed) useApp.setState({ payments: next });
  }, [captain, jobs, payments]);

  if (!captain) {
    return (
      <Shell>
        <Link to="/captain" className="font-semibold text-copper">
          سجّل حرفتك أولاً
        </Link>
      </Shell>
    );
  }

  return (
    <Shell>
      <HarfaWallet />
      <h1 className="mt-6 text-2xl font-bold">المستحقات والأرباح</h1>
      <p className="mt-1 text-sm text-stone">ما اكتمل من الشغل، وما بقي للكابتن بعد العمولة. إحداثيات الذهاب إلى بيت الزبون تُحفظ عشرة أيام ثم تُحذف.</p>
      <div className="mt-5 grid grid-cols-2 gap-2">
        <div className="rounded-3xl bg-paper p-4 ring-1 ring-line">
          <p className="text-sm text-stone">مستحق الشغل</p>
          <p className="mt-1 text-xl font-bold">{iqd(agreed)}</p>
        </div>
        <div className="rounded-3xl bg-paper p-4 ring-1 ring-line">
          <p className="text-sm text-stone">صافي الأرباح</p>
          <p className="mt-1 text-xl font-bold">{iqd(paid)}</p>
        </div>
        <div className="rounded-3xl bg-paper p-4 ring-1 ring-line">
          <p className="text-sm text-stone">العمولة المستقطعة</p>
          <p className="mt-1 text-xl font-bold">{iqd(fee)}</p>
        </div>
        <div className="rounded-3xl bg-paper p-4 ring-1 ring-line">
          <p className="text-sm text-stone">رصيد المحفظة</p>
          <p className="mt-1 text-xl font-bold">{iqd(captain.wallet ?? 0)}</p>
        </div>
      </div>
      <h2 className="mt-6 font-bold">الطلبات المكتملة</h2>
      <ul className="mt-3 grid gap-2">
        {done.length === 0 && <li className="text-sm text-stone">ما اكتمل شغل بعد.</li>}
        {done.map((job) => (
          <li key={job.id}>
            <Link to="/captain/j/$id" params={{ id: job.id }} className="flex items-center justify-between gap-3 rounded-2xl bg-paper px-4 py-3 ring-1 ring-line">
              <span>
                <span className="block font-semibold">{job.customerName}</span>
                <span className="text-xs text-stone">{timeAgo(job.createdAt)}</span>
              </span>
              <span className="font-bold">{iqd(jobAmount(job))}</span>
            </Link>
          </li>
        ))}
      </ul>
      <h2 className="mt-6 font-bold">الوصولات</h2>
      <ul className="mt-3 grid gap-2">
        {mine.length === 0 && <li className="text-sm text-stone">لا يوجد إيصال باسمك بعد.</li>}
        {mine.map((pay) => {
          const cut = feeOf(pay.amount, pay);
          const net = waived(pay) ? pay.amount : Math.max(0, pay.amount - cut);
          return (
            <li key={pay.id}>
              <Link to="/receipt/$id" params={{ id: pay.id }} className="flex items-center justify-between gap-3 rounded-2xl bg-paper px-4 py-3 ring-1 ring-line">
                <span>
                  <span className="block font-semibold">{pay.customerName}</span>
                  <span className="text-xs text-stone">
                    تم استقطاع عمولة التطبيق: {iqd(cut)}
                  </span>
                </span>
                <span className="font-bold">{iqd(net)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Shell>
  );
}
