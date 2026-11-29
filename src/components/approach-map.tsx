import { useEffect, useState } from "react";
import { distanceLabel, kmBetween, wazeEmbed, wazeFollow, type Point } from "@/lib/geo";
import { WazeFrame } from "@/components/waze-frame";

export function ApproachMap({
  captain,
  place,
  updatedAt,
  onDark = false,
}: {
  captain: Point | null;
  place: Point;
  updatedAt?: number;
  onDark?: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let timer = 0;
    const arm = () => {
      window.clearInterval(timer);
      if (document.visibilityState === "hidden") return;
      timer = window.setInterval(() => setNow(Date.now()), 1000);
    };
    arm();
    document.addEventListener("visibilitychange", arm);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", arm);
    };
  }, []);

  const ink = onDark ? "text-white" : "text-ink";
  const muted = onDark ? "text-white/80" : "text-stone";
  if (!captain) {
    return (
      <div className={onDark ? "mt-3 rounded-2xl bg-black/20 px-3 py-3 text-sm" : "mt-3 rounded-2xl bg-[#e7f1fa] px-3 py-3 text-sm text-[#123a66]"}>
        بانتظار موقع الكابتن على ويز. اتركوا التطبيق مفتوحاً على الجهازين.
      </div>
    );
  }

  const km = kmBetween(captain, place);
  const age = updatedAt ? Math.max(0, Math.round((now - updatedAt) / 1000)) : null;
  const fresh = age != null && age < 12;

  return (
    <div className="mt-3 text-start">
      <p className={`text-sm font-bold ${ink}`}>الكابتن في الطريق على ويز</p>
      <p className={`mt-1 text-sm ${muted}`}>
        المسافة {distanceLabel(km)}. {fresh ? "خريطة ويز تتحدث الآن." : age != null ? `آخر موقع قبل ${age} ث.` : "بانتظار تحديث الموقع."}
      </p>
      <a
        href={wazeFollow(captain, place)}
        target="_blank"
        rel="noreferrer"
        className={
          onDark
            ? "mt-2 flex h-12 items-center justify-center rounded-xl bg-white font-bold text-[#146c36]"
            : "mt-2 flex h-12 items-center justify-center rounded-xl bg-[#146c36] font-bold text-white"
        }
      >
        شاهد الكابتن على ويز
      </a>
      <WazeFrame title="موقع الكابتن على ويز" src={wazeEmbed(captain)} label="اعرض الخريطة داخل التطبيق" />
      <p className={`mt-2 text-xs ${muted}`}>الزر يفتح ويز مباشرة. الخريطة داخل التطبيق لا تُحمَّل إلا إذا طلبتها، حتى يبقى الاتصال خفيفاً.</p>
    </div>
  );
}
