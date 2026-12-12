import { ArrowDownToLine, Check, RefreshCw, Wallet, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  approveCustomerTopUpReceipt,
  readOwnerZainCashTreasury,
  recordOwnerZainCashWithdrawal,
  rejectCustomerTopUpReceipt,
} from "@/lib/customer-wallet";
import { iqd } from "@/lib/format";

type TreasuryData = Awaited<ReturnType<typeof readOwnerZainCashTreasury>>;

const SOURCE_META: Record<string, { label: string; tone: string }> = {
  CAPTAIN_TOPUP: { label: "شحن محفظة كابتن", tone: "bg-[#10233d] text-white" },
  CUSTOMER_TOPUP: { label: "شحن محفظة زبون", tone: "bg-[#1a4f86] text-white" },
  COMMISSION: { label: "استقطاع عمولة", tone: "bg-[#146c36] text-white" },
  WITHDRAWAL: { label: "سحب المالك لزين كاش", tone: "bg-[#a33b12] text-white" },
};

function fmtTime(stamp: number) {
  if (!stamp) return "—";
  return new Date(stamp).toLocaleString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function OwnerZainCashTreasury() {
  const [data, setData] = useState<TreasuryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [destinationPhone, setDestinationPhone] = useState("");
  const [withdrawRef, setWithdrawRef] = useState("");
  const [withdrawNote, setWithdrawNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [receiptBusy, setReceiptBusy] = useState("");
  const withdrawKey = useRef("");

  const load = useCallback(async () => {
    setError("");
    try {
      const next = await readOwnerZainCashTreasury({ data: {} });
      setData(next);
      setDestinationPhone((prev) => prev || next.zainCashNumber);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر تحميل محفظة زين كاش للمالك.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleWithdraw(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !data) return;
    const amount = Math.round(Number(withdrawAmount.replace(/[^\d]/g, "")) || 0);
    if (amount < 1000) {
      setError("أدخل مبلغاً لا يقل عن 1,000 دينار.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    if (!withdrawKey.current) withdrawKey.current = `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    try {
      const res = await recordOwnerZainCashWithdrawal({
        data: {
          amount,
          destinationPhone: destinationPhone.trim() || data.zainCashNumber,
          reference: withdrawRef.trim(),
          note: withdrawNote.trim() || "سحب أرباح العمولة إلى محفظة زين كاش",
          clientKey: withdrawKey.current,
        },
      });
      withdrawKey.current = "";
      setWithdrawAmount("");
      setWithdrawRef("");
      setWithdrawNote("");
      setNotice(`تم تسجيل سحب ${iqd(res.amount)} من أرباح العمولة إلى محفظة زين كاش (${res.destinationPhone}).`);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر تسجيل السحب.");
    } finally {
      setBusy(false);
    }
  }

  async function handleApproveReceipt(id: string) {
    if (receiptBusy) return;
    setReceiptBusy(id);
    setError("");
    setNotice("");
    try {
      const res = await approveCustomerTopUpReceipt({ data: { id } });
      setNotice(`تم شحن محفظة الزبون (${res.phone}) بمبلغ ${iqd(res.amount)} وتحويله إلى خزينة زين كاش.`);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر اعتماد الوصل.");
    } finally {
      setReceiptBusy("");
    }
  }

  async function handleRejectReceipt(id: string) {
    if (receiptBusy) return;
    setReceiptBusy(id);
    setError("");
    setNotice("");
    try {
      await rejectCustomerTopUpReceipt({ data: { id } });
      setNotice("تم رفض وصل شحن الزبون دون إضافة رصيد.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر رفض الوصل.");
    } finally {
      setReceiptBusy("");
    }
  }

  if (loading) {
    return (
      <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
        <p className="text-sm font-bold">جاري تحميل محفظة زين كاش للمالك…</p>
      </section>
    );
  }

  if (!data) {
    return (
      <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
        <p className="text-sm font-bold text-[#9f1d1d]">{error || "تعذر تحميل بيانات المحفظة الموحدة."}</p>
        <button type="button" onClick={() => void load()} className="mt-2 h-10 rounded-xl bg-[#10233d] px-4 text-xs font-bold text-white">
          إعادة المحاولة
        </button>
      </section>
    );
  }

  const pendingReceipts = data.customerReceipts.filter((item) => item.status === "PENDING");

  return (
    <section className="grid gap-3">
      <div className="overflow-hidden rounded-3xl bg-[#10233d] text-white shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3 p-4">
          <div>
            <p className="inline-flex items-center gap-1.5 rounded-xl bg-[#ffe14a] px-2.5 py-1 text-xs font-bold text-[#1c1712]">
              <Wallet className="size-4" />
              محفظة زين كاش للمالك (الخزينة الموحدة)
            </p>
            <p className="mt-3 text-xs text-white/75">أرباح العمولة (متاحة للسحب)</p>
            <p className="mt-1 text-3xl font-bold tracking-tight">{iqd(data.summary.availableToWithdraw)}</p>
            <p className="mt-2 text-xs leading-5 text-white/80">المحفظة تجمع شحنات المستخدمين والعمولات، لكن السحب مسموح من أرباح العمولة فقط. أرصدة المستخدمين تبقى محجوزة لهم.</p>
            <p className="mt-1 text-xs text-white/80">
              رقم محفظة زين كاش:{" "}
              <span dir="ltr" className="font-bold text-[#ffe14a]">{data.zainCashNumber}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-white/15 px-3 text-xs font-bold text-white"
          >
            <RefreshCw className="size-3.5" />
            تحديث
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 bg-white/5 p-3 sm:grid-cols-3">
          <div className="rounded-2xl bg-white/10 p-3">
            <p className="text-[11px] text-white/75">وارد محافظ الكباتن</p>
            <p className="mt-1 text-base font-bold">{iqd(data.summary.captainWalletInflow)}</p>
            <p className="mt-0.5 text-[10px] text-white/65">رصيد الكباتن الحالي: {iqd(data.balances.captainWalletsTotal)}</p>
          </div>
          <div className="rounded-2xl bg-white/10 p-3">
            <p className="text-[11px] text-white/75">وارد محافظ الزبائن</p>
            <p className="mt-1 text-base font-bold">{iqd(data.summary.customerWalletInflow)}</p>
            <p className="mt-0.5 text-[10px] text-white/65">رصيد الزبائن الحالي: {iqd(data.balances.customerWalletsTotal)}</p>
          </div>
          <div className="rounded-2xl bg-white/10 p-3">
            <p className="text-[11px] text-white/75">استقطاعات العمولات</p>
            <p className="mt-1 text-base font-bold text-[#7df2a8]">{iqd(data.summary.commissionsInflow)}</p>
            <p className="mt-0.5 text-[10px] text-white/65">دفعات أونلاين: {data.balances.onlinePaymentsCount}</p>
          </div>
          <div className="rounded-2xl bg-white/10 p-3">
            <p className="text-[11px] text-white/75">إجمالي المحوّل لزين كاش</p>
            <p className="mt-1 text-base font-bold text-[#ffe14a]">{iqd(data.summary.grossZainCashTotal)}</p>
          </div>
          <div className="rounded-2xl bg-white/10 p-3">
            <p className="text-[11px] text-white/75">إجمالي المسحوب سابقاً</p>
            <p className="mt-1 text-base font-bold">{iqd(data.summary.totalWithdrawn)}</p>
          </div>
          <div className="rounded-2xl bg-white/10 p-3">
            <p className="text-[11px] text-white/75">مدفوعات الزبائن أونلاين</p>
            <p className="mt-1 text-base font-bold">{iqd(data.balances.onlinePaymentsTotal)}</p>
          </div>
        </div>
      </div>

      {(data.summary.overdrawn ?? 0) > 0 && (
        <p role="alert" className="rounded-2xl bg-[#9f1d1d] px-4 py-3 text-sm font-bold text-white">
          تنبيه: المسحوب سابقاً أكبر من أرباح العمولة بمقدار {iqd(data.summary.overdrawn)}، وهذا المبلغ من أرصدة المستخدمين.
        </p>
      )}

      <div className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
        <p className="text-sm font-bold">أرصدة المستخدمين (للاطلاع فقط، غير قابلة للسحب)</p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="rounded-2xl bg-sand/10 p-3">
            <p className="text-[11px] text-stone">رصيد الكباتن</p>
            <p className="mt-1 text-sm font-bold">{iqd(data.balances.captainWalletsTotal)}</p>
          </div>
          <div className="rounded-2xl bg-sand/10 p-3">
            <p className="text-[11px] text-stone">رصيد الزبائن</p>
            <p className="mt-1 text-sm font-bold">{iqd(data.balances.customerWalletsTotal)}</p>
          </div>
          <div className="rounded-2xl bg-sand/10 p-3">
            <p className="text-[11px] text-stone">المجموع</p>
            <p className="mt-1 text-sm font-bold">{iqd(data.balances.captainWalletsTotal + data.balances.customerWalletsTotal)}</p>
          </div>
        </div>
      </div>

      {notice && <p role="status" className="rounded-2xl bg-[#146c36] px-4 py-3 text-sm font-bold text-white">{notice}</p>}
      {error && <p role="alert" className="rounded-2xl bg-[#9f1d1d] px-4 py-3 text-sm font-bold text-white">{error}</p>}

      <form onSubmit={handleWithdraw} className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
        <div className="flex items-center gap-2">
          <ArrowDownToLine className="size-5 text-[#146c36]" />
          <h3 className="text-sm font-bold">سحب أرباح العمولة إلى زين كاش</h3>
        </div>
        <p className="mt-1 text-xs leading-5 text-stone">
          السحب من أرباح العمولة فقط. أرصدة الكباتن والزبائن تبقى لهم ولا تدخل في هذا المبلغ.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <label className="text-xs font-bold">
            المبلغ المطلوب سحبه (دينار)
            <input
              inputMode="numeric"
              value={withdrawAmount}
              onChange={(e) => setWithdrawAmount(e.target.value.replace(/[^\d]/g, "").slice(0, 9))}
              placeholder={`الحد المتاح ${data.summary.availableToWithdraw}`}
              className="mt-1 h-11 w-full rounded-xl bg-white px-3 text-sm font-bold ring-1 ring-line"
            />
          </label>
          <label className="text-xs font-bold">
            رقم محفظة زين كاش المستلمة
            <input
              dir="ltr"
              value={destinationPhone}
              onChange={(e) => setDestinationPhone(e.target.value.replace(/[^\d]/g, "").slice(0, 11))}
              placeholder={data.zainCashNumber}
              className="mt-1 h-11 w-full rounded-xl bg-white px-3 text-sm font-bold ring-1 ring-line"
            />
          </label>
          <label className="text-xs font-bold">
            رقم مرجع التحويل (اختياري)
            <input
              dir="ltr"
              value={withdrawRef}
              onChange={(e) => setWithdrawRef(e.target.value.slice(0, 60))}
              placeholder="ZC-..."
              className="mt-1 h-11 w-full rounded-xl bg-white px-3 text-sm ring-1 ring-line"
            />
          </label>
          <label className="text-xs font-bold">
            ملاحظة السحب (اختياري)
            <input
              value={withdrawNote}
              onChange={(e) => setWithdrawNote(e.target.value.slice(0, 140))}
              placeholder="سحب أرباح العمولة"
              className="mt-1 h-11 w-full rounded-xl bg-white px-3 text-sm ring-1 ring-line"
            />
          </label>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={busy || data.summary.availableToWithdraw < 1000}
            className="h-11 flex-1 rounded-2xl bg-[#146c36] px-4 text-sm font-bold text-white disabled:opacity-50"
          >
            {busy ? "جاري تسجيل السحب…" : "تأكيد السحب إلى زين كاش"}
          </button>
          {data.summary.availableToWithdraw >= 1000 && (
            <button
              type="button"
              onClick={() => setWithdrawAmount(String(data.summary.availableToWithdraw))}
              className="h-11 rounded-2xl bg-[#ffe14a] px-4 text-xs font-bold text-[#1c1712]"
            >
              سحب كامل المتاح
            </button>
          )}
        </div>
      </form>

      {pendingReceipts.length > 0 && (
        <div className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
          <h3 className="text-sm font-bold">وصولات شحن محافظ الزبائن بانتظار التأكيد ({pendingReceipts.length})</h3>
          <div className="mt-3 grid gap-2">
            {pendingReceipts.map((row) => (
              <article key={row.id} className="rounded-2xl bg-sand/10 p-3 ring-1 ring-line">
                {row.image ? (
                  <img src={row.image} alt="وصل تحويل زين كاش" className="mb-2 max-h-64 w-full rounded-xl bg-white object-contain" />
                ) : null}
                <p className="text-sm font-bold">{iqd(row.amount)} · زبون <span dir="ltr">{row.phone}</span></p>
                <p dir="ltr" className="text-xs text-stone">رقم العملية: {row.reference}</p>
                <p className="text-[11px] text-stone">{fmtTime(row.createdAt)}</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={Boolean(receiptBusy)}
                    onClick={() => void handleApproveReceipt(row.id)}
                    className="flex h-10 items-center justify-center gap-1 rounded-xl bg-[#146c36] text-xs font-bold text-white disabled:opacity-50"
                  >
                    <Check className="size-4" />
                    تأكيد وشحن المحفظة
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(receiptBusy)}
                    onClick={() => void handleRejectReceipt(row.id)}
                    className="flex h-10 items-center justify-center gap-1 rounded-xl bg-[#9f1d1d] text-xs font-bold text-white disabled:opacity-50"
                  >
                    <X className="size-4" />
                    رفض الوصل
                  </button>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
        <h3 className="text-sm font-bold">سجل سحوبات المالك من زين كاش</h3>
        {data.withdrawals.length === 0 ? (
          <p className="mt-2 text-xs text-stone">لم تُسجّل أي عملية سحب بعد.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {data.withdrawals.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                <div>
                  <p className="font-bold text-[#a33b12]">− {iqd(row.amount)} · <span dir="ltr">{row.destinationPhone}</span></p>
                  <p className="text-stone">{row.note || "سحب زين كاش"}{row.reference ? ` · ${row.reference}` : ""}</p>
                </div>
                <span className="shrink-0 text-[11px] text-stone">{fmtTime(row.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
        <h3 className="text-sm font-bold">حركات خزينة زين كاش الموحدة (الكباتن + الزبائن + العمولات)</h3>
        {data.ledger.length === 0 ? (
          <p className="mt-2 text-xs text-stone">لا توجد حركات مالية مسجلة بعد.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {data.ledger.slice(0, 25).map((row) => {
              const meta = SOURCE_META[row.source] ?? { label: row.source, tone: "bg-sand text-ink" };
              const isOut = row.source === "WITHDRAWAL";
              return (
                <li key={row.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${meta.tone}`}>
                      {row.source === "WITHDRAWAL" && row.note.startsWith("سحب أرباح العمولة") ? "سحب من أرباح العمولة إلى زين كاش" : meta.label}
                    </span>
                      <span dir="ltr" className="font-bold">{row.phone}</span>
                    </div>
                    {row.note ? <p className="mt-1 truncate text-stone">{row.note}</p> : null}
                  </div>
                  <div className="shrink-0 text-end">
                    <p className={isOut ? "font-bold text-[#a33b12]" : "font-bold text-[#146c36]"}>
                      {isOut ? "−" : "+"} {iqd(row.amount)}
                    </p>
                    <p className="text-[10px] text-stone">{fmtTime(row.createdAt)}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
