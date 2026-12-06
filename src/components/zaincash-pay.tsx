import { useEffect, useState } from "react";
import { listZaincashPayments, startZaincashPayment, verifyZaincashPayment, walletTopupGate, zaincashGate } from "@/lib/zaincash";
import { asiaHawalaGate } from "@/lib/asiapay";
import { iqd } from "@/lib/format";

const STATUS_LABEL: Record<string, string> = {
  SUCCESS: "تم الدفع بنجاح",
  FAILED: "تعذر إتمام الدفع",
  CANCELLED: "أُلغي الدفع",
  PENDING: "العملية قيد المراجعة",
  CREATED: "بانتظار الدفع",
  REVIEW: "العملية قيد المراجعة",
};

export function AsiaHawalaLine() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void asiaHawalaGate({ data: {} })
      .then((row) => setReady(row.ready))
      .catch(() => setReady(false));
  }, []);
  return (
    <p className="mt-3 text-xs leading-5 text-stone">
      آسيا حوالة: {ready ? "مفاتيح التاجر وصلت، والتحويل لا يُضاف إلى الرصيد إلا بعد تأكيد البوابة." : "بانتظار مفاتيح التاجر. لا يتحرك أي رصيد قبلها، وبيع البطاقات يبقى كما هو."}
    </p>
  );
}

export function ZaincashVerify() {
  const [rows, setRows] = useState<Array<{ id: string; orderId: string; amount: number; status: string; phone: string; transactionId: string; createdAt: number }>>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [gate, setGate] = useState<"open" | "closed" | "check">("check");

  async function load() {
    const list = await listZaincashPayments({ data: {} });
    setRows(list);
  }

  useEffect(() => {
    const pull = () => void load().catch(() => setNote("تعذر قراءة عمليات زين كاش"));
    pull();
    void walletTopupGate({ data: {} }).then((row) => setGate(row.ready ? "open" : "closed")).catch(() => setGate("closed"));
    const timer = window.setInterval(pull, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  async function verify(id: string) {
    if (busy) return;
    setBusy(id);
    setNote("");
    try {
      const result = await verifyZaincashPayment({ data: { id } });
      setNote(result.message);
      await load();
    } catch (error) {
      setNote(error instanceof Error ? error.message : "تعذر إتمام الدفع");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="mt-3 grid gap-2">
      <p className="text-xs font-bold">{gate === "open" ? "بوابة زين كاش مفتوحة. الشحن لأي كابتن موافق عليه، ولا يتوقف على اعتماد الجهاز." : gate === "closed" ? "بوابة زين كاش غير جاهزة على السيرفر." : "جار فحص بوابة زين كاش."}</p>
      <p className="text-xs leading-5 text-stone">لا يُعتمد المبلغ إلا إذا نجح استعلام زين كاش وطابق المبلغ المسجّل. عند النجاح يُضاف الرصيد إلى محفظة الكابتن الذي دفع. التحقيق الذي توقف يُحذف من اللوحة بعد ساعة.</p>
      {rows.length === 0 ? <p className="text-xs text-stone">لا توجد عملية زين كاش بعد.</p> : rows.map((row) => (
        <article key={row.id} className="rounded-2xl bg-sand/10 p-3">
          <p className="text-sm font-bold">{iqd(row.amount)} · {STATUS_LABEL[row.status] ?? "العملية قيد المراجعة"}</p>
          <p dir="ltr" className="text-xs font-bold">{row.phone}</p>
          <p className="text-[11px] text-stone">{new Date(row.createdAt).toLocaleString("en-GB")}</p>
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => void verify(row.id)}
            className="mt-2 h-10 w-full rounded-xl bg-[#146c36] text-xs font-bold text-white disabled:opacity-60"
          >
            {busy === row.id ? "جار التحقق" : "تحقق من زين كاش"}
          </button>
        </article>
      ))}
      {note && <p role="status" className="text-center text-sm font-bold text-ink">{note}</p>}
    </div>
  );
}

export function ZaincashTestPay() {
  const [show, setShow] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void zaincashGate({ data: {} })
      .then((row) => {
        if (alive) setShow(Boolean(row.show));
      })
      .catch(() => {
        if (alive) setShow(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  if (!show) return null;

  async function pay() {
    if (busy) return;
    setBusy(true);
    setNote("");
    try {
      const result = await startZaincashPayment({ data: {} });
      if (result.redirectUrl) {
        const target = result.redirectUrl;
        try {
          if (window.top && window.top !== window.self) window.top.location.href = target;
          else window.location.href = target;
        } catch {
          window.location.href = target;
        }
        return;
      }
      setNote(result.message);
    } catch (err) {
      setNote(err instanceof Error ? err.message : "تعذر إتمام الدفع");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3">
      <button
        type="button"
        disabled={busy}
        onClick={() => void pay()}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#ffe14a] text-sm font-bold text-ink disabled:opacity-60"
      >
        <img src="/zaincash-mark.svg" alt="" width={112} height={32} className="h-7 w-auto" />
        ادفع عبر زين كاش
      </button>
      {note && <p role="status" className="mt-2 text-center text-sm font-bold text-ink">{note}</p>}
    </div>
  );
}
