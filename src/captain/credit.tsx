import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { CreditCard } from "lucide-react";
import { VOUCHER_AMOUNTS, WELCOME_CREDIT, requestsClosed } from "@/lib/credit";
import { iqd } from "@/lib/format";
import { playSuccess, primeAudio } from "@/lib/chime";
import { deviceKey } from "@/lib/device-key";
import { readWallet, redeemVoucher } from "@/lib/wallet";
import { useApp } from "@/lib/store";

export function CaptainCredit({ phone, tradeId }: { phone: string; tradeId: string }) {
  const trialOpen = useApp((s) => s.trialOpen);
  const [open, setOpen] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (trialOpen !== false) return;
    void readWallet({ data: { phone, deviceKey: deviceKey() } })
      .then((row) => setBalance(row.balance))
      .catch(() => setNote("تعذر قراءة الرصيد."));
  }, [phone, trialOpen]);

  if (trialOpen !== false) return null;

  async function redeem() {
    void primeAudio();
    setBusy(true);
    setNote("");
    try {
      const row = await redeemVoucher({ data: { phone, code, deviceKey: deviceKey() } });
      setBalance(row.balance);
      setCode("");
      playSuccess();
      setNote(`شُحن ${iqd(row.added)}.`);
    } catch (error) {
      setNote(error instanceof Error ? error.message : "البطاقة لم تُقبل.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-3 rounded-3xl bg-[#10283f] p-4 text-white">
      <button type="button" onClick={() => setOpen((value) => !value)} className="flex w-full items-center gap-3 text-start">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-[#f0c014] text-[#1c1712]">
          <CreditCard className="size-6" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-bold">نظام الدفع</span>
          <span className="block text-xs text-white/70">{balance == null ? "جارٍ القراءة…" : `الرصيد ${iqd(balance)}`}</span>
        </span>
      </button>
      {open && (
        <div className="mt-3 grid gap-3 text-sm">
          <p className="leading-6 text-white/80">
            رصيد البداية {iqd(WELCOME_CREDIT)} يُمنح مرة واحدة. الزبون يدفع الأجرة نقداً. عند بدء العمل تُحجز عمولة التطبيق ١٠٪ فقط، وترجع إذا أُلغي الطلب.
          </p>
          <p className="leading-6 text-white/70">
            إذا نفد الرصيد اشترِ بطاقة حرفة من الأسواق أو المكتبات، ثم أدخل الرمز.
          </p>
          <p className="text-xs text-white/60">الفئات: {VOUCHER_AMOUNTS.map((amount) => iqd(amount)).join(" · ")}</p>
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="HRF-XXXX-XXXX" className="h-12 rounded-xl bg-white px-3 font-bold tracking-wide text-[#10233d] outline-none" dir="ltr" />
          <button type="button" disabled={busy || code.length < 12} onClick={() => void redeem()} className="h-12 rounded-xl bg-[#146c36] font-bold disabled:opacity-50">
            {busy ? "جارٍ الشحن…" : "شحن الرصيد"}
          </button>
          {note && <p className="font-bold text-[#f0c014]">{note}</p>}
          <Link to="/refund" className="text-xs font-bold text-[#f0c014] underline">سياسة رد الأموال</Link>
        </div>
      )}
    </section>
  );
}

export function CardShop({ phone }: { phone: string }) {
  const trialOpen = useApp((s) => s.trialOpen);
  const stored = useApp((s) => s.captain?.wallet ?? 0);
  const [balance, setBalance] = useState(stored);
  const [amount, setAmount] = useState<number | null>(null);
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const empty = balance <= 0;
  const trialOn = useApp((s) => s.trialOpen !== false);
  const closed = requestsClosed(balance, trialOn);

  useEffect(() => {
    if (trialOpen !== false) return;
    void readWallet({ data: { phone, deviceKey: deviceKey() } })
      .then((row) => {
        setBalance(row.balance);
        useApp.setState((state) => ({
          captain: state.captain ? { ...state.captain, wallet: row.balance } : state.captain,
        }));
      })
      .catch(() => undefined);
  }, [phone, trialOpen]);

  if (trialOpen !== false) return null;

  async function redeem() {
    void primeAudio();
    setBusy(true);
    setNote("");
    try {
      const row = await redeemVoucher({ data: { phone, code, deviceKey: deviceKey() } });
      setBalance(row.balance);
      useApp.setState((state) => ({
        captain: state.captain ? { ...state.captain, wallet: row.balance } : state.captain,
      }));
      setCode("");
      setAmount(null);
      playSuccess();
      setNote(closed ? `أُضيف ${iqd(row.added)}. عادت الطلبات.` : `أُضيف ${iqd(row.added)}.`);
    } catch (error) {
      setNote(error instanceof Error ? error.message : "الرمز لم يُقبل.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className={`mt-3 rounded-3xl text-white ${empty ? "bg-[#9f1d1d]" : "bg-[#146c36]"}`}>
      <summary className="flex cursor-pointer list-none items-center gap-3 p-4 [&::-webkit-details-marker]:hidden">
        <span className={`flex size-12 items-center justify-center rounded-2xl ${empty ? "bg-[#7a1212]" : "bg-[#0d4a24]"}`}>
          <CreditCard className="size-6" />
        </span>
        <span>
          <span className="block font-bold">{empty ? "الرصيد صفر" : `الرصيد ${iqd(balance)}`}</span>
          <span className="block text-xs text-white/80">{closed ? "الطلبات واقفة حتى تشحن." : "اضغط لفتح الفئات"}</span>
        </span>
      </summary>
      <div className="px-4 pb-4">
      <div className="grid grid-cols-3 gap-2">
        {VOUCHER_AMOUNTS.map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => {
              setAmount(value);
              setNote("");
            }}
            className={`rounded-2xl px-3 py-4 text-center font-bold ${amount === value ? "bg-white text-[#1c1712]" : "bg-black/25"}`}
          >
            {iqd(value)}
          </button>
        ))}
      </div>
      {amount != null && (
        <div className="mt-3 grid gap-2">
          <p className="text-sm leading-6">اكتب رمز بطاقة حرفة الذي اشتريته.</p>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="HRF-XXXX-XXXX"
            className="h-12 rounded-xl bg-white px-3 font-bold tracking-wide text-[#10233d] outline-none"
            dir="ltr"
          />
          <button type="button" disabled={busy || code.length < 12} onClick={() => void redeem()} className="h-12 rounded-xl bg-[#f0c014] font-bold text-[#1c1712] disabled:opacity-50">
            {busy ? "جارٍ الشحن…" : "اشحن"}
          </button>
        </div>
      )}
      {note && <p className="mt-2 text-sm font-bold">{note}</p>}
      </div>
    </details>
  );
}

export function ZainTopUp() {
  return (
    <section className="mt-3 rounded-2xl bg-paper px-4 py-4 ring-1 ring-line">
      <p className="text-sm font-bold">شحن زين كاش</p>
      <p className="mt-1 text-xs leading-5 text-stone">الشحن من محفظة الكابتن فقط. تختار المبلغ، تدفع في زين كاش، والرصيد يزيد بعد تأكيد البوابة. كتابة رقم العملية لا تشحن الرصيد.</p>
      <Link to="/captain/earn" className="mt-3 inline-flex h-12 items-center rounded-xl bg-[#146c36] px-4 text-sm font-bold text-white">افتح المحفظة</Link>
    </section>
  );
}
