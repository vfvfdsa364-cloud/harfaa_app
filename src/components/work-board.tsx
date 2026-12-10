import { Link } from "@tanstack/react-router";
import { WorkMeter } from "@/components/work-meter";

export function WorkBoard({
  startedAt,
  quote,
  unit,
  pausedMs = 0,
  pausedAt = 0,
  cityId = "",
  control = false,
  waiting = false,
  meter = true,
  onPause,
  onFinish,
}: {
  startedAt: number;
  quote: number;
  unit: string;
  pausedMs?: number;
  pausedAt?: number;
  cityId?: string;
  control?: boolean;
  waiting?: boolean;
  meter?: boolean;
  onPause?: () => void;
  onFinish?: () => void;
}) {
  const paused = pausedAt > 0;
  return (
    <section className="mt-3 rounded-3xl bg-paper p-4 ring-1 ring-line">
      <p className="text-lg font-bold">تأكيد العمل</p>
      {meter && <p className="mt-1 text-sm text-stone">{paused ? "العمل متوقف مؤقتاً. العداد واقف." : "الكابتن يقوم بعمله الآن. العداد يمشي عند الطرفين."}</p>}
      {meter && <WorkMeter startedAt={startedAt} quote={quote} unit={unit} pausedMs={pausedMs} pausedAt={pausedAt} cityId={cityId} />}
      {control && !waiting ? (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" onClick={onPause} className="h-12 rounded-xl bg-[#f0c014] text-sm font-bold text-[#1c1712]">
            {paused ? "استئناف" : "إيقاف مؤقت"}
          </button>
          <button type="button" onClick={onFinish} className="h-12 rounded-xl bg-[#146c36] text-sm font-bold text-white">
            إنهاء العمل
          </button>
        </div>
      ) : (
        <p className="mt-3 text-center text-sm font-bold">{waiting ? "بانتظار موافقة الطرف الثاني. بعدها ينتهي كل شيء ويبدأ التقييم." : meter ? "العداد نفسه عند الكابتن" : ""}</p>
      )}
    </section>
  );
}

export function HomeReturn({ to, label }: { to: "/" | "/captain"; label: string }) {
  return (
    <Link replace to={to} className="mt-3 flex h-12 items-center justify-center rounded-xl bg-[#10233d] text-sm font-bold text-white">
      {label}
    </Link>
  );
}
