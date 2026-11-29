import * as Dialog from "@radix-ui/react-dialog";
import { useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { GateExit } from "@/components/exit-mark";
import { appFeeSplit } from "@/lib/app-admin";
import { iqd } from "@/lib/format";
import { isIraqiPhone } from "@/lib/phone";
import { PAY_METHODS, maskPayRef, useApp, type PayMethod } from "@/lib/store";
import { cn } from "@/lib/cn";
import type { Maker } from "@/data/catalog";

export function PayDialog({
  open,
  onOpenChange,
  maker,
  tradeName,
  cityName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  maker: Maker;
  tradeName: string;
  cityName: string;
}) {
  const customerName = useApp((s) => s.customerName);
  const customerPhone = useApp((s) => s.phone);
  const addPayment = useApp((s) => s.addPayment);
  const navigate = useNavigate();
  const [amount, setAmount] = useState(String(maker.price));
  const feeRate = useApp((s) => s.feeRate);
  const fee = appFeeSplit(Number(amount.replace(/[^\d]/g, "")) || 0, feeRate).fee;
  const [method, setMethod] = useState<PayMethod>("qi");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  function submit(e: FormEvent) {
    e.preventDefault();
    const value = Number(amount.replace(/[^\d]/g, ""));
    const ref = reference.replace(/\s/g, "");
    if (!Number.isFinite(value) || value < 1000) {
      setError("اكتب المبلغ بالدينار، ألف على الأقل.");
      return;
    }
    if (method === "qi") {
      if (ref && !/^\d{4,16}$/.test(ref)) {
        setError("رقم العملية أرقام فقط.");
        return;
      }
    } else if (!isIraqiPhone(ref)) {
      setError("رقم المحفظة عراقي من 11 خانة ويبدأ بـ 07.");
      return;
    }
    const id = addPayment({
      makerId: maker.id,
      makerName: maker.name,
      makerPhone: maker.phone,
      tradeName,
      cityName,
      area: maker.area,
      customerName,
      customerPhone,
      amount: value,
      method,
      reference: maskPayRef(method, ref),
      note: note.trim(),
    });
    onOpenChange(false);
    void navigate({ to: "/receipt/$id", params: { id } });
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content className="sheet-max fixed inset-x-0 bottom-0 z-50 overflow-y-auto rounded-t-3xl bg-paper p-5 text-ink shadow-xl sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-full sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl">
          <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-line sm:hidden" />
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="text-lg font-bold">ادفع للكابتن</Dialog.Title>
              <Dialog.Description className="text-sm text-stone">
                {maker.name} · يبدأ من {iqd(maker.price)}
              </Dialog.Description>
            </div>
            <GateExit />
          </div>
          <form onSubmit={submit} className="grid gap-3">
            <label className="grid gap-1.5 text-sm font-medium">
              المبلغ بالدينار
              <input
                value={amount}
                inputMode="numeric"
                onChange={(e) => setAmount(e.target.value)}
                className="h-12 rounded-xl bg-sand px-3 font-normal outline-none ring-1 ring-line"
              />
            </label>
            <div className="rounded-2xl bg-white p-3 ring-1 ring-line">
              <p className="mb-1 text-end text-sm font-bold">طريقة الدفع</p>
              {PAY_METHODS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setMethod(item.id);
                    setReference("");
                  }}
                  className="flex w-full items-center justify-between gap-3 border-b border-line py-3 text-start last:border-0"
                >
                  <span className={cn("font-bold", method === item.id ? "text-ink" : "text-stone")}>{item.label}</span>
                  <span className={method === item.id ? "size-5 rounded-full border-[6px] border-[#146c36]" : "size-5 rounded-full border-2 border-stone/50"} />
                </button>
              ))}
              <p className="pt-2 text-xs leading-5 text-stone">لا يُحفظ رقم بطاقة على الهاتف. الوصل يذكر طريقة الدفع فقط.</p>
            </div>
            <label className="grid gap-1.5 text-sm font-medium">
              {method === "qi" ? "رقم عملية كي، إذا عندك" : "رقم المحفظة"}
              <input
                value={reference}
                inputMode="numeric"
                onChange={(e) => setReference(e.target.value)}
                placeholder={method === "qi" ? "اختياري" : "07xxxxxxxxx"}
                className="h-12 rounded-xl bg-sand px-3 font-normal outline-none ring-1 ring-line"
              />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              بيان الفاتورة
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="مثلاً: تصليح باب حديد"
                className="h-12 rounded-xl bg-sand px-3 font-normal outline-none ring-1 ring-line"
              />
            </label>
            {error && <p role="alert" className="text-sm font-medium text-copper-deep">{error}</p>}
            <p className="text-sm text-stone">تم استقطاع عمولة التطبيق: {iqd(fee)}</p>
            <button type="submit" className="h-12 rounded-xl bg-[#146c36] font-semibold text-white">
              تأكيد الدفع
            </button>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
