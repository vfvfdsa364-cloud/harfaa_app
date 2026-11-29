import { tradeById, cityPoint } from "@/data/catalog";
import { iqd } from "@/lib/format";
import { wazeFollow, wazeNav } from "@/lib/geo";
import { shopVisit } from "@/lib/visit";
import { WHEN_OPTIONS, useApp } from "@/lib/store";
import type { ChatRole } from "@/lib/chat-message";

export function JobChat({ jobId, role }: { jobId: string; role: ChatRole }) {
  return <DealBanner jobId={jobId} role={role} />;
}

function DealBanner({ jobId, role }: { jobId: string; role: ChatRole }) {
  const request = useApp((s) => s.requests.find((item) => item.id === jobId));
  const job = useApp((s) => s.captainJobs.find((item) => item.requestId === jobId));
  const confirmYes = useApp((s) => s.confirmYes);
  const quote = request?.quote ?? job?.quote ?? null;
  const area = request?.area || job?.area || "";
  const whenId = request?.when || job?.when;
  const when = WHEN_OPTIONS.find((item) => item.id === whenId)?.label ?? "";
  const trade = tradeById(request?.tradeId || job?.tradeId || "");
  const stage = request?.stage || job?.stage || "";
  const status = request?.status || job?.status || "";
  const cityId = request?.cityId || job?.cityId || "baghdad";
  const lat = request?.lat ?? job?.lat ?? null;
  const lng = request?.lng ?? job?.lng ?? null;
  const place = lat != null && lng != null ? { lat, lng } : cityPoint(cityId);
  const shop = shopVisit(trade?.id || "", request?.meet ?? job?.meet);
  const shopPoint = request?.captainLat != null && request?.captainLng != null ? { lat: request.captainLat, lng: request.captainLng } : job?.captainLat != null && job?.captainLng != null ? { lat: job.captainLat, lng: job.captainLng } : null;
  const sealed = ["go", "arrived", "pay", "work"].includes(stage) || ["arrived", "working", "done"].includes(status);
  if (!sealed && quote == null) return null;
  const captainGo = role === "captain" && sealed && !shop;
  function openCustomerDeal() {
    if (job && !["go", "arrived", "pay", "work"].includes(job.stage ?? "")) confirmYes(job.id);
    window.location.assign(wazeNav(place));
  }
  return (
    <div className={sealed ? "mt-3 rounded-2xl bg-[#146c36] px-3 py-3 text-white" : "mt-3 rounded-2xl bg-[#e7f1fa] px-3 py-3 text-[#123a66]"}>
      <p className="text-lg font-bold">{sealed ? "نعم 👍 تم الاتفاق" : "تفاصيل الاتفاق"}</p>
      {quote != null && <p className="mt-1 text-sm">المبلغ {iqd(quote)}</p>}
      {trade && <p className="text-sm">الحرفة {trade.name}</p>}
      {area && <p className="text-sm">المكان {area}</p>}
      {when && <p className="text-sm">الوقت {when}</p>}
      {captainGo && (
        <button type="button" onClick={openCustomerDeal} className="mt-3 flex h-12 w-full items-center justify-center rounded-xl bg-white text-sm font-bold text-[#146c36]">
          نعم تم الاتفاق · افتح ويز
        </button>
      )}
      {sealed && shop && role === "customer" && shopPoint && (
        <a href={wazeNav(shopPoint)} className="mt-3 flex h-12 items-center justify-center rounded-xl bg-white text-sm font-bold text-[#146c36]">توجه إلى المحل عبر ويز</a>
      )}
      {sealed && !shop && role === "customer" && shopPoint && (
        <a href={wazeFollow(shopPoint, place)} className="mt-3 flex h-12 items-center justify-center rounded-xl bg-white text-sm font-bold text-[#146c36]">شاهد الكابتن على ويز</a>
      )}
    </div>
  );
}
