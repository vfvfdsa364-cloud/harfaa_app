import { Link } from "@tanstack/react-router";
import { CheckCircle2, CreditCard, Wallet } from "lucide-react";
import { useState } from "react";
import { payCaptainOnline, readCustomerWallet } from "@/lib/customer-wallet";
import { deviceKey } from "@/lib/device-key";
import { iqd } from "@/lib/format";
import { useApp } from "@/lib/store";

export function OrderOnlinePay({
  orderId,
  captainName,
  captainPhone,
  suggestedAmount,
  paidOnline,
  paidOnlineAmount,
}: {
  orderId: string;
  captainName: string;
  captainPhone: string;
  suggestedAmount: number;
  paidOnline?: boolean;
  paidOnlineAmount?: number;
}) {
  const customerPhone = useApp((s) => s.phone);
  const [open, setOpen] = useState(false);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [amountInput, setAmountInput] = useState(() => (suggestedAmount >= 1000 ? String(Math.round(suggestedAmount)) : ""));
  const [loadingBalance, setLoadingBalance] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [paidNow, setPaidNow] = useState<number | null>(null);

  if (!captainPhone || !/^07\d{9}$/.test(captainPhone.replace(/\s/g, ""))) {
    return null;
  }

  const alreadyPaidAmount = paidNow ?? (paidOnline ? paidOnlineAmount || suggestedAmount : null);
  if (paidOnline || paidNow !== null) {
    return (
      <div className="mt-3 flex items-center justify-between gap-2 rounded-2xl bg-[#e7f6ee] px-3 py-2.5 text-[#146c36] ring-1 ring-[#146c36]/30">
        <span className="flex items-center gap-2 text-xs font-bold">
          <CheckCircle2 className="size-4 shrink-0" />
          تم الدفع أونلاين للكابتن من محفظتك الرقمية
        </span>
        {alreadyPaidAmount && alreadyPaidAmount > 0 ? (
          <span className="shrink-0 text-xs font-bold">{iqd(alreadyPaidAmount)}</span>
        ) : null}
      </div>
    );
  }

  async function toggleOpen() {
    const next = !open;
    setOpen(next);
    setError("");
    if (next && suggestedAmount >= 1000 && !amountInput) {
      setAmountInput(String(Math.round(suggestedAmount)));
    }
    if (next && walletBalance === null) {
      const cleanPhone = customerPhone.replace(/\s/g, "");
      if (!/^07\d{9}$/.test(cleanPhone)) return;
      setLoadingBalance(true);
      try {
        const wallet = await readCustomerWallet({
          data: { phone: cleanPhone, deviceKey: deviceKey("customer") },
        });
        setWalletBalance(wallet.balance);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "تعذر قراءة رصيد محفظتك.");
      } finally {
        setLoadingBalance(false);
      }
    }
  }

  async function submitPay() {
    if (busy) return;
    const cleanPhone = customerPhone.replace(/\s/g, "");
    if (!/^07\d{9}$/.test(cleanPhone)) {
      setError("سجّل رقم هاتفك أولاً لاستخدام المحفظة الرقمية.");
      return;
    }
    const parsedAmount = Math.round(Number(amountInput.replace(/[^\d]/g, "")) || 0);
    if (parsedAmount < 1000) {
      setError("أدخل مبلغ الخدمة (1,000 دينار على الأقل).");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await payCaptainOnline({
        data: {
          jobId: orderId,
          amount: parsedAmount,
          phone: cleanPhone,
          deviceKey: deviceKey("customer"),
        },
      });
      setWalletBalance(res.customerBalance);
      setPaidNow(res.grossAmount);
      setOpen(false);
      useApp.setState((state) => ({
        requests: state.requests.map((item) =>
          item.id === orderId
            ? {
                ...item,
                paidOnline: true,
                paidOnlineAmount: res.grossAmount,
                paidOnlineNet: res.captainNet,
                paidOnlineFee: res.commission,
                paidOnlineAt: res.paidAt,
              }
            : item,
        ),
      }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر إتمام الدفع أونلاين.");
    } finally {
      setBusy(false);
    }
  }

  const parsedAmount = Math.round(Number(amountInput.replace(/[^\d]/g, "")) || 0);
  const lowBalance = walletBalance !== null && parsedAmount > 0 && walletBalance < parsedAmount;

  return (
    <div className="mt-3 rounded-2xl bg-[#f3f6fa] p-3 ring-1 ring-[#10233d]/15">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-bold text-[#10233d]">
            <CreditCard className="size-4 shrink-0 text-[#1a4f86]" />
            الدفع أونلاين للكابتن
          </p>
          <p className="mt-0.5 text-[11px] text-stone">
            ادفع من محفظتك الرقمية مباشرة إلى محفظة {captainName || "الكابتن"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void toggleOpen()}
          className="h-9 shrink-0 rounded-xl bg-[#10233d] px-3 text-xs font-bold text-white"
        >
          {open ? "إغلاق" : "ادفع أونلاين"}
        </button>
      </div>

      {open && (
        <div className="mt-3 grid gap-2 border-t border-line pt-3">
          <div className="flex items-center justify-between rounded-xl bg-white px-3 py-2 text-xs ring-1 ring-line">
            <span className="flex items-center gap-1.5 text-stone">
              <Wallet className="size-3.5 text-[#10233d]" />
              رصيد محفظتك الرقمية
            </span>
            <span className="font-bold text-[#10233d]">
              {loadingBalance ? "جاري الفحص…" : walletBalance !== null ? iqd(walletBalance) : "—"}
            </span>
          </div>

          <label className="text-xs font-bold text-ink">
            المبلغ المدفوع للكابتن (بالدينار العراقي)
            <input
              inputMode="numeric"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value.replace(/[^\d]/g, "").slice(0, 7))}
              placeholder="مثلاً 25000"
              className="mt-1 h-11 w-full rounded-xl bg-white px-3 text-sm font-bold ring-1 ring-line"
            />
          </label>

          {lowBalance && (
            <div className="rounded-xl bg-[#fff4e5] px-3 py-2 text-xs font-bold text-[#9f1d1d]">
              رصيد محفظتك لا يكفي لهذا المبلغ.{" "}
              <Link to="/wallet" className="underline text-[#10233d]">
                اشحن محفظتك عبر زين كاش الآن
              </Link>
            </div>
          )}

          {error && <p className="text-xs font-bold text-[#9f1d1d]">{error}</p>}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy || parsedAmount < 1000 || lowBalance}
              onClick={() => void submitPay()}
              className="h-11 rounded-xl bg-[#146c36] text-xs font-bold text-white disabled:opacity-50"
            >
              {busy ? "جاري التحويل…" : `تأكيد دفع ${parsedAmount >= 1000 ? iqd(parsedAmount) : ""}`}
            </button>
            <Link
              to="/wallet"
              className="flex h-11 items-center justify-center rounded-xl bg-[#ffe14a] text-xs font-bold text-[#1c1712]"
            >
              شحن المحفظة
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
