import { iqd } from "@/lib/format";

/** عدّادان يبدآن بعد تأكيد الزبون. المبلغ ووحدة الحرفة ثابتان، لا يمشيان مع الساعة. */
export function CraftCounters({
  quote,
  unit,
  running,
}: {
  quote: number;
  unit: string;
  running: boolean;
}) {
  const craft = unit.trim() || "زيارة";
  return (
    <div className="grid grid-cols-2 gap-2">
      <div className="rounded-2xl bg-[#10233d] px-3 py-3 text-white">
        <p className="text-xs text-white/70">عداد الاتفاق</p>
        <p className="mt-1 text-xl font-bold">{iqd(quote)}</p>
        <p className="mt-1 text-xs text-white/75">{running ? "يعمل" : "بانتظار التأكيد"}</p>
      </div>
      <div className="rounded-2xl bg-[#146c36] px-3 py-3 text-white">
        <p className="text-xs text-white/75">عداد الحرفة</p>
        <p className="mt-1 text-xl font-bold">{craft}</p>
        <p className="mt-1 text-xs text-white/80">{running ? "جارٍ التنفيذ" : "لم يبدأ"}</p>
      </div>
      <p className="col-span-2 text-center text-xs font-bold text-[#146c36]">لا يُحسب العدادان على الوقت. الحرفة قد لا تكون بالساعة.</p>
    </div>
  );
}
