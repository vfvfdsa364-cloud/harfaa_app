import { useState } from "react";
import { Star } from "lucide-react";
import { useApp } from "@/lib/store";

const WORDS = ["سيئ", "ضعيف", "مقبول", "جيد", "ممتاز"];

export function RateCaptain({ requestId, name = "", title = "تقييم الكابتن", dark = false }: { requestId: string; name?: string; title?: string; dark?: boolean }) {
  const rateCaptain = useApp((s) => s.rateCaptain);
  const [picked, setPicked] = useState(0);
  const [sent, setSent] = useState(false);
  if (sent) return <p className={dark ? "mt-3 text-sm font-bold text-white" : "mt-3 text-sm font-bold"}>تم تقييم هذه الرحلة: {"★".repeat(picked)}</p>;
  return (
    <div className={dark ? "mt-3 rounded-2xl bg-white/10 p-3" : "mt-3 rounded-2xl bg-sand p-3"}>
      <p className={dark ? "text-sm font-bold text-white" : "text-sm font-bold"}>{title}</p>
      <p className={dark ? "mt-1 text-xs text-white/80" : "mt-1 text-xs text-stone"}>
        {name ? `${name}. ` : ""}مرة واحدة بعد انتهاء العمل، ويدخل في معدله.
      </p>
      <div className="mt-2 flex gap-1">
        {WORDS.map((word, index) => {
          const n = index + 1;
          return (
            <button key={word} type="button" onClick={() => setPicked(n)} aria-label={`${n} ${word}`} className="grid justify-items-center">
              <Star className={n <= picked ? "size-8 fill-[#f0c014] text-[#f0c014]" : dark ? "size-8 text-white/50" : "size-8 text-line"} />
              <span className={dark ? "text-[10px] text-white/80" : "text-[10px] text-stone"}>{word}</span>
            </button>
          );
        })}
      </div>
      <button
        type="button"
        disabled={picked < 1}
        onClick={() => {
          rateCaptain(requestId, picked);
          setSent(true);
        }}
        className={dark ? "mt-2 h-11 rounded-xl bg-white px-4 text-sm font-bold text-[#146c36] disabled:opacity-40" : "mt-2 h-11 rounded-xl bg-[#146c36] px-4 text-sm font-bold text-white disabled:opacity-40"}
      >
        إرسال تقييم الرحلة
      </button>
    </div>
  );
}
