import { useState } from "react";
import { tradeById } from "@/data/catalog";
import { cn } from "@/lib/cn";

const FRESH = "?v=6";
const GROUP_PHOTO: Record<string, string> = {
  "بناء وتشطيب": "/trades/build.jpg",
  "حديد ولحام": "/trades/iron.jpg",
  "كهرباء وماء": "/trades/power.jpg",
  "سيارات ومكائن": "/trades/taxi.jpg",
  "معدات ثقيلة": "/trades/heavy.jpg",
  "سائقو شاحنات": "/trades/truck.jpg",
  "سائقو حافلات وسيارات": "/trades/bus.jpg",
  "البيت والخدمات": "/trades/home.jpg",
  "أناقة وطعام": "/trades/grill.jpg",
  "رعاية وتعليم": "/trades/tutor.jpg",
  تقنية: "/trades/tech.jpg",
  "أكل وتموين": "/trades/bread.jpg",
  "توصيل ومواد": "/trades/truck.jpg",
  "مواد بناء ثقيلة": "/trades/build.jpg",
};

export function TradePicture({
  id,
  label,
  className,
}: {
  id: string;
  label?: string;
  className?: string;
}) {
  const trade = tradeById(id);
  const fallback = (trade && GROUP_PHOTO[trade.group]) || "/trades/build.jpg";
  const jpg = `/trades/${id}.jpg${FRESH}`;
  const webp = `/trades/${id}.webp${FRESH}`;
  const [src, setSrc] = useState(webp);
  return (
    <img
      src={src}
      alt={label ?? trade?.name ?? "حرفة"}
      width={160}
      height={160}
      loading="lazy"
      decoding="async"
      onError={() => {
        if (src === webp) setSrc(jpg);
        else if (src !== fallback) setSrc(fallback);
      }}
      className={cn("h-auto w-full max-w-full rounded-2xl object-cover", className)}
    />
  );
}