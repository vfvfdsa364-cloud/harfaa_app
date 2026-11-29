import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { confirmAsiaTopup } from "@/lib/asiapay";

export const Route = createFileRoute("/pay/asia/success")({
  validateSearch: (search: Record<string, unknown>) => ({
    orderId: typeof search.orderId === "string" ? search.orderId : typeof search.merch_order_id === "string" ? search.merch_order_id : "",
  }),
  component: AsiaReturn,
  head: () => ({ meta: [{ title: "نتيجة الدفع · حرفة" }, { name: "robots", content: "noindex, nofollow" }] }),
});

function deviceKey() {
  try {
    return localStorage.getItem("harfaa-device-key") ?? "";
  } catch {
    return "";
  }
}

function AsiaReturn() {
  const { orderId } = Route.useSearch();
  const [message, setMessage] = useState("العملية قيد المراجعة");

  useEffect(() => {
    if (window.top && window.top !== window.self) {
      window.top.location.href = window.location.href;
      return;
    }
    let alive = true;
    void confirmAsiaTopup({ data: { orderId, deviceKey: deviceKey() } })
      .then((row) => {
        if (alive) setMessage(row.message);
      })
      .catch(() => {
        if (alive) setMessage("تعذر إتمام الدفع");
      });
    return () => {
      alive = false;
    };
  }, [orderId]);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center bg-[#f4efe4] px-5 text-center text-[#1c1712]">
      <p className="text-sm font-bold text-[#146c36]">حرفة</p>
      <h1 className="mt-3 text-2xl font-bold">{message}</h1>
      <p className="mt-2 text-sm text-[#7a5c0a]">لا يُعتمد الدفع إلا بعد مطابقة استعلام البوابة مع سجل السيرفر.</p>
      <Link to="/captain/earn" className="mt-6 text-sm font-bold text-[#a33b12]">العودة إلى المحفظة</Link>
    </main>
  );
}
