import { useState } from "react";
import { useApp } from "@/lib/store";

const REASONS = ["السعر غير المتفق", "تأخر أو لم يحضر", "العمل ما اكتمل", "سلوك غير لائق"];

export function Dispute({
  id,
  role,
  status,
  by,
  reason,
  state,
  startLabel,
}: {
  id: string;
  role: "customer" | "captain";
  status: string;
  by?: "customer" | "captain";
  reason?: string;
  state?: "" | "open" | "agreed" | "admin";
  startLabel?: string;
}) {
  const [picked, setPicked] = useState("");
  const [opened, setOpened] = useState(!startLabel);
  if (status !== "done" && status !== "cancelled") return null;
  if (state === "agreed") {
    return <p className="mt-3 rounded-2xl bg-[#e7f6ee] px-3 py-3 text-sm font-bold text-[#146c36]">حُسم النزاع بينكما. المبلغ والتقييم ما يتغيران.</p>;
  }
  if (state === "admin") {
    return <p className="mt-3 rounded-2xl bg-[#fff4e5] px-3 py-3 text-sm font-bold text-[#1c1712]">ما اتفقتما. النزاع عند إدارة حرفة. security@harfaa.com</p>;
  }
  if (state === "open" && by && by !== role) {
    return (
      <div className="mt-3 grid gap-2 rounded-2xl bg-sand p-3">
        <p className="text-sm font-bold">نزاع من الطرف الآخر: {reason}</p>
        <button type="button" onClick={() => useApp.getState().answerDispute(id, true, role)} className="h-11 rounded-xl bg-[#146c36] text-sm font-bold text-white">
          أوافق ويُغلق النزاع
        </button>
        <button type="button" onClick={() => useApp.getState().answerDispute(id, false, role)} className="h-11 rounded-xl bg-[#1c1712] text-sm font-bold text-white">
          أرفض ويذهب للإدارة
        </button>
      </div>
    );
  }
  if (state === "open") {
    return <p className="mt-3 rounded-2xl bg-sand px-3 py-3 text-sm font-bold">نزاعك وصل: {reason}. بانتظار رد الطرف الآخر.</p>;
  }
  if (!opened) {
    return (
      <button type="button" onClick={() => setOpened(true)} className="mt-3 h-12 w-full rounded-xl bg-white text-sm font-bold text-[#9f1d1d] ring-1 ring-[#9f1d1d]">
        {startLabel}
      </button>
    );
  }
  return (
    <div className="mt-3 grid gap-2">
      <p className="text-sm font-bold">حل النزاع بينكما أولاً</p>
      <div className="flex flex-wrap gap-2">
        {REASONS.map((item) => (
          <button key={item} type="button" onClick={() => setPicked(item)} className={picked === item ? "h-10 rounded-full bg-[#1c1712] px-3 text-xs font-bold text-white" : "h-10 rounded-full bg-sand px-3 text-xs font-bold"}>
            {item}
          </button>
        ))}
      </div>
      <button type="button" disabled={!picked} onClick={() => useApp.getState().openDispute(id, picked, role)} className="h-11 rounded-xl bg-[#9f1d1d] text-sm font-bold text-white disabled:opacity-40">
        فتح النزاع
      </button>
    </div>
  );
}
