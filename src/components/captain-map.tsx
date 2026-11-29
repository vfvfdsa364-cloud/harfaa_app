import { MapPin, Navigation } from "lucide-react";
import { useState } from "react";
import { ExitMark } from "@/components/exit-mark";
import { type Maker } from "@/data/catalog";
import { distanceLabel, kmBetween, wazeEmbed, wazeFollow } from "@/lib/geo";
import { WazeFrame } from "@/components/waze-frame";
import { useApp } from "@/lib/store";

export function CaptainMap({ maker }: { maker: Maker }) {
  const here = useApp((s) => s.here);
  const locating = useApp((s) => s.locating);
  const locateError = useApp((s) => s.locateError);
  const locate = useApp((s) => s.locate);
  const [gone, setGone] = useState(false);
  const km = here ? kmBetween(here, maker) : null;

  async function measure() {
    const point = await locate(true);
    if (!point) return;
    window.open(wazeFollow(point, maker), "_blank", "noopener,noreferrer");
  }

  if (gone) return null;

  return (
    <section className="overflow-hidden rounded-3xl bg-paper ring-1 ring-line">
      <div className="flex items-start justify-between gap-3 px-4 py-3">
        <div>
          <p className="inline-flex items-center gap-1.5 text-sm font-semibold">
            <MapPin className="size-4 text-copper" />
            موقع الكابتن على ويز
          </p>
          <p className="mt-1 text-sm text-stone">
            {maker.area}
            {km != null ? ` · المسافة من موقعك ${distanceLabel(km)}` : " · المسافة تنتظر موقعك الحقيقي"}
          </p>
        </div>
        <ExitMark label="إغلاق الخريطة" onClick={() => setGone(true)} />
      </div>
      {locateError && <p className="px-4 pb-2 text-xs text-stone">{locateError}</p>}
      <WazeFrame title={`موقع ${maker.name} على ويز`} label="اعرض الخريطة داخل التطبيق" src={here ? wazeEmbed(here) : wazeEmbed(maker)} />
      <button
        type="button"
        onClick={() => void measure()}
        disabled={locating}
        className="flex h-12 w-full items-center justify-center gap-2 text-sm font-semibold text-copper disabled:opacity-60"
      >
        <Navigation className="size-4" />
        {locating ? "نجيب موقعك…" : "افتح الطريق على ويز"}
      </button>
    </section>
  );
}