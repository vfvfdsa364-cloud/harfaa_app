import * as Dialog from "@radix-ui/react-dialog";
import { Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { iqd } from "@/lib/format";
import { isIraqiPhone } from "@/lib/phone";
import { useApp } from "@/lib/store";
import { claimAccountSession } from "@/lib/account";
import { saveMember } from "@/lib/members";
import { loadInternalWallet } from "@/lib/wallet";
import { startWalletTopup, walletTopupGate } from "@/lib/zaincash";
import { captainDeviceKey } from "@/lib/device-key";

type Card = { id: string; number: string; amount: number; createdAt: number; expiresAt: number };
type Topup = { amount: number; reference: string; createdAt: number };
const PACKS = [5000, 10000, 15000, 20000, 25000];

function dinar(value: number) {
  return iqd(value).replace(" د.ع", " دينار");
}

function day(stamp: number) {
  return new Date(stamp).toLocaleDateString("en-GB");
}

export function HarfaWallet() {
  const role = useApp((s) => s.role);
  const captain = useApp((s) => s.captain);
  const openGate = useApp((s) => s.openGate);
  const own = captain?.phone ?? "";
  const registered = role === "captain" && isIraqiPhone(own);
  const local = captain?.wallet ?? 0;
  const [balance, setBalance] = useState(local);
  const [pending, setPending] = useState(0);
  const [cards, setCards] = useState<Card[]>([]);
  const [topups, setTopups] = useState<Topup[]>([]);
  const [open, setOpen] = useState(false);
  const [pack, setPack] = useState(10000);
  const [payReady, setPayReady] = useState(false);
  const [payTest, setPayTest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [link, setLink] = useState<"check" | "ok" | "wait">("check");
  const [slip, setSlip] = useState<Card | null>(null);

  useEffect(() => {
    if (!registered) return;
    const phone = own.replace(/\s/g, "");
    let alive = true;
    void (async () => {
      const key = await captainDeviceKey(phone);
      if (!alive) return;
      if (!key) {
        setLink("wait");
        setNote("تعذر تثبيت هذا الجهاز.");
        return;
      }
      try {
        const wallet = await loadInternalWallet({ data: { phone, deviceKey: key } });
        if (!alive || !wallet) return;
        setLink("ok");
        setBalance(wallet.balance);
        setPending(wallet.pending);
        setCards(wallet.cards);
        setTopups(wallet.topups ?? []);
        if (role === "captain") {
          useApp.setState((state) => ({ captain: state.captain ? { ...state.captain, wallet: wallet.balance } : state.captain }));
        }
      } catch (error) {
        if (!alive) return;
        setLink("wait");
        setNote(error instanceof Error ? error.message : "تعذر فتح المحفظة.");
      }
    })();
    return () => {
      alive = false;
    };
  }, [own, registered, role]);

  function openPay() {
    setSlip(null);
    setNote("");
    setOpen(true);
    void walletTopupGate({ data: {} })
      .then((row) => {
        setPayReady(row.ready);
        setPayTest(row.test);
      })
      .catch(() => setPayReady(false));
  }

  async function pay() {
    if (busy) return;
    setBusy(true);
    setNote("");
    try {
      const phone = own.replace(/\s/g, "");
      const profile = useApp.getState().captain;
      if (!profile || !isIraqiPhone(phone)) {
        setNote("سجّل دخول الكابتن أولاً");
        return;
      }
      const key = await captainDeviceKey(phone);
      if (!key) {
        setNote("تعذر تثبيت هذا الجهاز.");
        return;
      }
      let result;
      try {
        result = await startWalletTopup({ data: { amount: pack, deviceKey: key, phone } });
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (message !== "سجّل دخول الكابتن أولاً") throw error;
        await saveMember({
          data: { phone, name: profile.name, role: "captain", tradeId: profile.tradeId, cityId: profile.cityId, deviceKey: key },
        }).catch(() => undefined);
        const claimed = await claimAccountSession({ data: { phone, deviceKey: key } });
        if (!claimed.ok) {
          setNote(claimed.reason === "rate" ? "محاولات كثيرة. انتظر عشر دقائق ثم أعد الشحن." : "سجّل حساب الكابتن أولاً حتى تُفتح بوابة زين كاش.");
          return;
        }
        result = await startWalletTopup({ data: { amount: pack, deviceKey: key, phone } });
      }
      if (result.redirectUrl) {
        const target = result.redirectUrl;
        if (window.top && window.top !== window.self) window.top.location.href = target;
        else window.location.href = target;
        return;
      }
      setNote(result.message);
    } catch (error) {
      setNote(error instanceof Error ? error.message : "تعذر إتمام الدفع");
    } finally {
      setBusy(false);
    }
  }

  if (role !== "captain") return null;
  if (!registered) {
    return (
      <section className="mt-3 overflow-hidden rounded-[1.6rem] bg-[#10233d] text-white">
        <div className="p-5">
          <p className="inline-flex rounded-xl bg-white/15 px-3 py-1 text-sm font-bold">محفظة الكابتن</p>
          <p className="mt-4 text-3xl font-bold">٠ دينار</p>
          <p className="mt-2 text-sm text-white/75">مكافأة ٥٠٬٠٠٠ دينار للكابتن فقط، بعد تسجيل الحرفة.</p>
          <button type="button" onClick={() => openGate()} className="mt-4 h-12 rounded-2xl bg-white px-4 font-bold text-[#10233d]">
            تسجيل الكابتن
          </button>
        </div>
      </section>
    );
  }

  if (link !== "ok") {
    return (
      <section className="mt-3 overflow-hidden rounded-[1.6rem] bg-[#10233d] p-5 text-white">
        <p className="inline-flex rounded-xl bg-white/15 px-3 py-1 text-sm font-bold">محفظة الكابتن</p>
        <p className="mt-4 text-lg font-bold">{note || "تعذر فتح المحفظة"}</p>
        <p className="mt-2 text-sm text-white/75">الشحن يفتح بعد تسجيل الكابتن. بوابة زين كاش لا تتوقف على اعتماد الجهاز.</p>
      </section>
    );
  }

  return (
    <section className="mt-3 overflow-hidden rounded-[1.6rem] bg-[#10233d] text-white">
      <div className="flex items-start justify-between gap-3 px-5 pb-16 pt-5">
        <div>
          <p className="inline-flex rounded-xl bg-white/15 px-3 py-1 text-sm font-bold">رصيدك</p>
          <p className="mt-4 text-4xl font-bold tracking-tight">{dinar(balance)}</p>
          <p className="mt-1 text-xs text-white/70">مكافأة ٥٠٬٠٠٠ دينار للكابتن مرة واحدة</p>
        </div>
        <button type="button" onClick={openPay} className="flex size-14 items-center justify-center rounded-2xl bg-[#1a4f86]" aria-label="تعبئة الرصيد">
          <Plus className="size-7" />
        </button>
      </div>
      <div className="relative -mt-10 rounded-t-[1.8rem] bg-paper px-4 pb-4 pt-4 text-ink">
        <div className="flex items-center justify-between rounded-2xl bg-white px-4 py-4 shadow-sm ring-1 ring-line">
          <span className="text-sm font-bold">الرصيد الصالح للاستخدام</span>
          <span className="text-end">
            <span className="block text-lg font-bold">{dinar(Math.max(0, balance))}</span>
            {pending > 0 && <span className="block text-xs text-stone">معلق {dinar(pending)}</span>}
          </span>
        </div>
        <h3 className="mt-5 text-xl font-bold">قائمة العمليات المالية</h3>
        {topups.length === 0 && cards.length === 0 ? (
          <p className="mt-4 text-sm text-stone">لا توجد عملية بعد. اضغط + واشحن عبر زين كاش.</p>
        ) : (
          <ul>
            {topups.map((row) => (
              <li key={row.reference} className="border-b border-line py-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm text-stone">{day(row.createdAt)}</span>
                  <span className="font-bold text-[#146c36]">{dinar(row.amount)} · شحن</span>
                </div>
                <p className="mt-2 text-sm text-stone">أُضيف بعد تأكيد زين كاش</p>
              </li>
            ))}
            {cards.map((card) => (
              <li key={card.id}>
                <button type="button" onClick={() => { setSlip(card); setOpen(true); }} className="w-full border-b border-line py-4 text-start">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm text-stone">{day(card.createdAt)}</span>
                    <span className="flex items-center gap-2 font-bold text-[#146c36]">
                      {dinar(card.amount)}
                      <span className="rounded-xl bg-[#146c36] px-2 py-1 text-xs text-white">اضافة</span>
                    </span>
                  </div>
                  <p className="mt-2 text-sm leading-6 text-stone">أُضيف إلى رصيدك من بطاقة حرفة</p>
                  <p className="text-sm text-stone" dir="ltr">{card.number}</p>
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs leading-5 text-stone">رصيد داخلي داخل حرفة. لا يُسحب نقداً. الشحن عبر زين كاش، ولا يزيد الرصيد قبل تأكيد البوابة.</p>
      </div>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 max-h-[92vh] overflow-y-auto rounded-t-3xl bg-paper text-ink">
            {slip ? (
              <div className="p-4">
                <Dialog.Title className="text-center text-xl font-bold">تفاصيل البطاقة</Dialog.Title>
                <article className="mt-4 rounded-3xl bg-white p-4 ring-1 ring-line">
                  <p className="text-sm text-stone">بطاقة حرفة داخلية</p>
                  <p className="mt-1 text-2xl font-bold">{dinar(slip.amount)}</p>
                  <p className="mt-3 text-sm" dir="ltr">{slip.number}</p>
                  <p className="mt-3 text-sm"><span className="text-stone">الحالة </span>مكتمل</p>
                  <p className="mt-1 text-sm" dir="ltr">{slip.id}</p>
                  <p className="mt-1 text-sm">الشراء {day(slip.createdAt)}</p>
                  <p className="mt-1 text-sm">النفاذ {day(slip.expiresAt)}</p>
                </article>
                <p className="mt-3 text-sm leading-6 text-stone">طريقة الاستخدام: الرصيد صار داخل محفظة حرفة. هذا رقم بطاقة حرفة فقط.</p>
                <Dialog.Close className="mt-4 h-12 w-full rounded-2xl bg-[#1a4f86] font-bold text-white">اغلاق</Dialog.Close>
              </div>
            ) : (
              <>
                <div className="bg-[#10233d] px-4 pb-6 pt-4 text-white">
                  <div className="flex items-center justify-between">
                    <Dialog.Title className="mx-auto text-lg font-bold">رصيدك</Dialog.Title>
                    <Dialog.Close className="flex size-9 items-center justify-center" aria-label="إغلاق"><X className="size-5" /></Dialog.Close>
                  </div>
                  <p className="mt-4 text-center text-3xl font-bold">{dinar(balance)}</p>
                </div>
                <h3 className="px-4 pt-4 text-2xl font-bold">اشحن رصيدك</h3>
                <div className="grid gap-3 p-4">
                  <div className="grid grid-cols-2 gap-2">
                    {PACKS.map((value) => (
                      <button key={value} type="button" onClick={() => setPack(value)} className={pack === value ? "h-12 rounded-2xl bg-[#10233d] font-bold text-white" : "h-12 rounded-2xl bg-[#f3f6fa] font-bold text-[#10233d]"}>
                        {dinar(value)}
                      </button>
                    ))}
                  </div>
                  <button type="button" disabled={busy || !payReady} onClick={() => void pay()} className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-[#ffe14a] font-bold text-ink disabled:opacity-50">
                    <img src="/zaincash-mark.svg" alt="" width={112} height={32} className="h-7 w-auto" />
                    {busy ? "جارٍ التحويل…" : "اشحن عبر زين كاش"}
                  </button>
                  {payTest && <p className="text-center text-xs font-bold text-copper">بيئة دفع تجريبية</p>}
                  {!payReady && <p className="text-center text-xs text-stone">بوابة زين كاش غير جاهزة على السيرفر.</p>}
                  <p className="text-center text-xs leading-5 text-stone">المبلغ يُحسب على السيرفر. الرصيد يزيد فقط إذا نجح دفع زين كاش وطابق المبلغ وهذا الحساب. بيع بطاقات حرفة يبقى متاحاً. آسيا حوالة تُفتح عند وصول مفاتيحها، ومن دونها لا يتحرك رصيد.</p>
                  {note && <p className="text-sm font-bold text-[#9f1d1d]">{note}</p>}
                </div>
              </>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
