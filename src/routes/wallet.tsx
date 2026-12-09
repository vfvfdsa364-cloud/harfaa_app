import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowDownLeft, ArrowUpRight, ClipboardList, Copy, Plus, Upload, Wallet } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Shell } from "@/components/shell";
import { readCustomerWallet, submitCustomerTopUpReceipt } from "@/lib/customer-wallet";
import { deviceKey } from "@/lib/device-key";
import { CUSTOMER_TOPUP_AMOUNTS } from "@/lib/finance-ledger";
import { iqd } from "@/lib/format";
import { isIraqiPhone } from "@/lib/phone";
import { useApp } from "@/lib/store";
import { startCustomerWalletTopup, walletTopupGate } from "@/lib/zaincash";

export const Route = createFileRoute("/wallet")({
  component: CustomerWalletPage,
});

type WalletState = Awaited<ReturnType<typeof readCustomerWallet>>;

function formatDay(stamp: number) {
  return new Date(stamp).toLocaleString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function CustomerWalletPage() {
  const phone = useApp((s) => s.phone);
  const openGate = useApp((s) => s.openGate);
  const cleanPhone = phone.replace(/\s/g, "");
  const registered = isIraqiPhone(cleanPhone);

  const [wallet, setWallet] = useState<WalletState | null>(null);
  const [loading, setLoading] = useState(false);
  const [payReady, setPayReady] = useState(false);
  const [payTest, setPayTest] = useState(false);
  const [pack, setPack] = useState<number>(15000);
  const [gatewayBusy, setGatewayBusy] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [receiptAmount, setReceiptAmount] = useState("15000");
  const [receiptRef, setReceiptRef] = useState("");
  const [receiptImage, setReceiptImage] = useState("");
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const loadWallet = useCallback(async () => {
    if (!registered) return;
    setLoading(true);
    setError("");
    try {
      const data = await readCustomerWallet({
        data: { phone: cleanPhone, deviceKey: deviceKey("customer") },
      });
      setWallet(data);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر قراءة محفظتك الرقمية.");
    } finally {
      setLoading(false);
    }
  }, [cleanPhone, registered]);

  useEffect(() => {
    void loadWallet();
    void walletTopupGate({ data: {} })
      .then((row) => {
        setPayReady(row.ready);
        setPayTest(row.test);
      })
      .catch(() => setPayReady(false));
  }, [loadWallet]);

  async function handleGatewayTopUp() {
    if (gatewayBusy || !registered) return;
    setGatewayBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await startCustomerWalletTopup({
        data: { amount: pack, deviceKey: deviceKey("customer"), phone: cleanPhone },
      });
      if (result.redirectUrl) {
        const target = result.redirectUrl;
        if (window.top && window.top !== window.self) window.top.location.href = target;
        else window.location.href = target;
        return;
      }
      setNotice(result.message);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر فتح بوابة زين كاش.");
    } finally {
      setGatewayBusy(false);
    }
  }

  function onFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      setError("يُسمح بصور JPG أو PNG أو WEBP فقط.");
      return;
    }
    if (file.size > 4.5 * 1024 * 1024) {
      setError("حجم الصورة يجب أن يكون أقل من 4.5 ميغابايت.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setReceiptImage(reader.result);
    };
    reader.readAsDataURL(file);
  }

  async function handleReceiptSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (receiptBusy || !registered) return;
    const amount = Math.round(Number(receiptAmount.replace(/[^\d]/g, "")) || 0);
    if (amount < 1000) {
      setError("أدخل مبلغ الشحن (1,000 دينار على الأقل).");
      return;
    }
    setReceiptBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await submitCustomerTopUpReceipt({
        data: {
          phone: cleanPhone,
          amount,
          reference: receiptRef.trim(),
          image: receiptImage,
          deviceKey: deviceKey("customer"),
        },
      });
      setNotice(res.message);
      setReceiptRef("");
      setReceiptImage("");
      setReceiptOpen(false);
      await loadWallet();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر إرسال وصل الشحن.");
    } finally {
      setReceiptBusy(false);
    }
  }

  function copyZainNumber() {
    const num = wallet?.zainCashNumber ?? "";
    if (!num) return;
    void navigator.clipboard?.writeText(num).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    });
  }

  return (
    <Shell>
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">محفظتي الرقمية</h1>
          <p className="text-xs text-stone">اشحن عبر زين كاش وادفع أونلاين للكابتن الذي قدّم لك الخدمة.</p>
        </div>
        <Link
          to="/requests"
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-[#10233d] px-3 text-xs font-bold text-white"
        >
          <ClipboardList className="size-4" />
          طلباتي
        </Link>
      </div>

      {!registered ? (
        <section className="mt-4 overflow-hidden rounded-3xl bg-[#10233d] p-5 text-white">
          <p className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1 text-xs font-bold">
            <Wallet className="size-4" />
            محفظة الزبون الرقمية
          </p>
          <p className="mt-4 text-3xl font-bold">٠ د.ع</p>
          <p className="mt-2 text-sm text-white/80">
            سجّل رقم هاتفك كزبون لفتح محفظتك الرقمية وشحنها عبر زين كاش والدفع أونلاين للكابتن.
          </p>
          <button
            type="button"
            onClick={() => openGate()}
            className="mt-4 h-12 rounded-2xl bg-[#ffe14a] px-5 text-sm font-bold text-[#1c1712]"
          >
            تسجيل رقم الزبون
          </button>
        </section>
      ) : (
        <>
          <section className="mt-4 overflow-hidden rounded-[1.6rem] bg-[#10233d] text-white shadow-sm">
            <div className="flex items-start justify-between gap-3 px-5 pb-14 pt-5">
              <div>
                <p className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1 text-xs font-bold">
                  <Wallet className="size-4" />
                  محفظة الزبون الرقمية
                </p>
                <p className="mt-4 text-4xl font-bold tracking-tight">
                  {loading && !wallet ? "…" : iqd(wallet?.balance ?? 0)}
                </p>
                <p className="mt-1 text-xs text-white/75" dir="ltr">{cleanPhone}</p>
              </div>
              <button
                type="button"
                onClick={() => setReceiptOpen((v) => !v)}
                className="flex size-12 items-center justify-center rounded-2xl bg-[#1a4f86]"
                aria-label="شحن المحفظة"
              >
                <Plus className="size-6" />
              </button>
            </div>

            <div className="relative -mt-8 rounded-t-[1.8rem] bg-paper px-4 pb-5 pt-4 text-ink">
              {notice && <p role="status" className="mb-3 rounded-2xl bg-[#146c36] px-3 py-2.5 text-xs font-bold text-white">{notice}</p>}
              {error && <p role="alert" className="mb-3 rounded-2xl bg-[#9f1d1d] px-3 py-2.5 text-xs font-bold text-white">{error}</p>}

              <h2 className="text-base font-bold">شحن محفظة الزبون عبر زين كاش</h2>
              <p className="mt-1 text-xs leading-5 text-stone">
                اختر الفئة واشحن مباشرة عبر بوابة زين كاش، ثم ادفع أونلاين لأي كابتن من صفحة «طلباتي».
              </p>

              <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
                {CUSTOMER_TOPUP_AMOUNTS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => {
                      setPack(value);
                      setReceiptAmount(String(value));
                    }}
                    className={
                      pack === value
                        ? "h-11 rounded-2xl bg-[#10233d] text-xs font-bold text-white"
                        : "h-11 rounded-2xl bg-[#f3f6fa] text-xs font-bold text-[#10233d]"
                    }
                  >
                    {iqd(value)}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={gatewayBusy}
                onClick={() => void handleGatewayTopUp()}
                className="mt-3 flex h-13 w-full items-center justify-center gap-2 rounded-2xl bg-[#ffe14a] text-sm font-bold text-[#1c1712] disabled:opacity-50"
              >
                <img src="/zaincash-mark.svg" alt="" width={112} height={32} className="h-7 w-auto" />
                {gatewayBusy ? "جارٍ التحويل لزين كاش…" : `شحن ${iqd(pack)} عبر زين كاش`}
              </button>
              {payTest && <p className="mt-1 text-center text-xs font-bold text-copper">بيئة دفع تجريبية</p>}
              {!payReady && (
                <p className="mt-1 text-center text-xs text-stone">
                  أو حوّل عبر زين كاش وأرسل رقم العملية ليتم شحن محفظتك من لوحة المالك.
                </p>
              )}

              <button
                type="button"
                onClick={() => setReceiptOpen((v) => !v)}
                className="mt-3 h-11 w-full rounded-2xl bg-white text-xs font-bold text-[#10233d] ring-1 ring-line"
              >
                {receiptOpen ? "إخفاء نموذج تحويل زين كاش المباشر" : "شحن عبر تحويل زين كاش مباشر (برقم العملية)"}
              </button>

              {receiptOpen && (
                <form onSubmit={handleReceiptSubmit} className="mt-3 grid gap-2.5 rounded-2xl bg-white p-3.5 ring-1 ring-line">
                  {wallet?.zainCashNumber && (
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-[#f3f6fa] px-3 py-2">
                      <div>
                        <p className="text-[11px] text-stone">رقم محفظة زين كاش (حرفة)</p>
                        <p dir="ltr" className="text-sm font-bold text-[#10233d]">{wallet.zainCashNumber}</p>
                      </div>
                      <button
                        type="button"
                        onClick={copyZainNumber}
                        className="inline-flex h-9 items-center gap-1 rounded-xl bg-[#10233d] px-3 text-xs font-bold text-white"
                      >
                        <Copy className="size-3.5" />
                        {copied ? "تم النسخ" : "نسخ"}
                      </button>
                    </div>
                  )}

                  <label className="text-xs font-bold">
                    المبلغ المحوّل (دينار عراقي)
                    <input
                      inputMode="numeric"
                      value={receiptAmount}
                      onChange={(e) => setReceiptAmount(e.target.value.replace(/[^\d]/g, "").slice(0, 7))}
                      placeholder="مثلاً 15000"
                      className="mt-1 h-11 w-full rounded-xl bg-sand/30 px-3 text-sm font-bold ring-1 ring-line"
                    />
                  </label>

                  <label className="text-xs font-bold">
                    رقم عملية زين كاش
                    <input
                      dir="ltr"
                      value={receiptRef}
                      onChange={(e) => setReceiptRef(e.target.value.replace(/[^A-Za-z0-9-]/g, "").slice(0, 40))}
                      placeholder="رقم المرجع من إشعار زين كاش"
                      className="mt-1 h-11 w-full rounded-xl bg-sand/30 px-3 text-sm font-bold ring-1 ring-line"
                    />
                  </label>

                  <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-line bg-sand/20 px-3 py-3 text-xs font-bold text-ink">
                    <Upload className="size-4 text-[#1a4f86]" />
                    {receiptImage ? "تم إرفاق صورة الوصل ✓" : "إرفاق صورة وصل التحويل (اختياري)"}
                    <input type="file" accept="image/jpeg,image/png,image/webp" onChange={onFileChange} className="hidden" />
                  </label>

                  <button
                    type="submit"
                    disabled={receiptBusy}
                    className="h-11 rounded-xl bg-[#146c36] text-sm font-bold text-white disabled:opacity-50"
                  >
                    {receiptBusy ? "جاري الإرسال…" : "إرسال الوصل لتأكيد الشحن"}
                  </button>
                </form>
              )}

              {wallet && wallet.receipts.length > 0 && (
                <div className="mt-5">
                  <h3 className="text-sm font-bold">طلبات الشحن اليدوية</h3>
                  <ul className="mt-2 divide-y divide-line rounded-2xl bg-white px-3 ring-1 ring-line">
                    {wallet.receipts.map((row) => (
                      <li key={row.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                        <div>
                          <p className="font-bold">{iqd(row.amount)} · <span dir="ltr">{row.reference}</span></p>
                          <p className="text-[11px] text-stone">{formatDay(row.createdAt)}</p>
                        </div>
                        <span
                          className={
                            row.status === "APPROVED"
                              ? "rounded-lg bg-[#e7f6ee] px-2 py-1 text-[11px] font-bold text-[#146c36]"
                              : row.status === "REJECTED"
                              ? "rounded-lg bg-[#9f1d1d]/10 px-2 py-1 text-[11px] font-bold text-[#9f1d1d]"
                              : "rounded-lg bg-[#fff4e5] px-2 py-1 text-[11px] font-bold text-[#7a5c0a]"
                          }
                        >
                          {row.status === "APPROVED" ? "تم الشحن" : row.status === "REJECTED" ? "مرفوض" : "قيد المراجعة"}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="mt-5">
                <h3 className="text-base font-bold">سجل العمليات المالية</h3>
                {!wallet || wallet.transactions.length === 0 ? (
                  <p className="mt-2 text-xs text-stone">
                    لا توجد حركات بعد. اشحن محفظتك عبر زين كاش ثم ادفع أونلاين للكابتن من صفحة طلباتي.
                  </p>
                ) : (
                  <ul className="mt-2 divide-y divide-line">
                    {wallet.transactions.map((tx) => {
                      const isIn = tx.amount > 0;
                      return (
                        <li key={tx.id} className="flex items-center justify-between gap-3 py-3">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className={
                                isIn
                                  ? "grid size-9 shrink-0 place-items-center rounded-xl bg-[#e7f6ee] text-[#146c36]"
                                  : "grid size-9 shrink-0 place-items-center rounded-xl bg-[#9f1d1d]/10 text-[#9f1d1d]"
                              }
                            >
                              {isIn ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-bold">
                                {tx.kind === "TOPUP" ? "شحن عبر زين كاش" : "دفع أونلاين للكابتن"}
                              </p>
                              <p className="truncate text-[11px] text-stone">
                                {tx.counterPhone ? `الكابتن ${tx.counterPhone} · ` : ""}
                                {formatDay(tx.createdAt)}
                              </p>
                            </div>
                          </div>
                          <span className={isIn ? "shrink-0 text-sm font-bold text-[#146c36]" : "shrink-0 text-sm font-bold text-[#9f1d1d]"}>
                            {isIn ? "+" : "−"} {iqd(Math.abs(tx.amount))}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          </section>
        </>
      )}
    </Shell>
  );
}
