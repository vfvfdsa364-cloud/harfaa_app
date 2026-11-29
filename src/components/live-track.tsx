import { useEffect, useState } from "react";
import { WazeFrame } from "@/components/waze-frame";
import { distanceLabel, kmBetween, wazeEmbed, wazeFollow, wazeNav, type Point } from "@/lib/geo";
import { deliveryTrade, orderStatusLabel, orderStatusTone, passengerTrade } from "@/lib/order-status";

export function LiveTrack({
  tradeId,
  status,
  stage,
  captain,
  place,
  updatedAt,
}: {
  tradeId?: string;
  status?: string;
  stage?: string;
  captain: Point | null;
  place: Point | null;
  updatedAt?: number;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  if (!passengerTrade(tradeId) && !deliveryTrade(tradeId)) return null;
  const who = deliveryTrade(tradeId) ? "الموصّل" : "السائق";
  const age = updatedAt ? Math.max(0, Math.round((now - updatedAt) / 1000)) : null;
  const fresh = age != null && age < 20;
  const km = captain && place ? kmBetween(captain, place) : null;
  const link = captain && place ? wazeFollow(captain, place) : captain ? wazeNav(captain) : place ? wazeNav(place) : "";
  return (
    <div className="grid gap-2 rounded-2xl bg-[#10233d] p-3 text-start text-white">
      <div className="flex items-center justify-between gap-2">
        <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${orderStatusTone({ status, stage, tradeId })}`}>{orderStatusLabel({ status, stage, tradeId })}</span>
        <span className="text-xs font-bold text-white/80">{fresh ? "مباشر" : age != null ? `قبل ${age} ث` : "بانتظار الموقع"}</span>
      </div>
      <p className="text-sm font-bold">{km != null ? `يبعد ${who} ${distanceLabel(km)} عن الوجهة` : `بانتظار موقع ${who}`}</p>
      {link ? (
        <a href={link} target="_blank" rel="noreferrer" className="flex h-11 items-center justify-center rounded-xl bg-[#146c36] text-sm font-bold">
          تتبع {who} على ويز
        </a>
      ) : null}
      {captain ? <WazeFrame title="موقع السائق" src={wazeEmbed(captain)} label="اعرض موقع السائق" /> : null}
    </div>
  );
}
