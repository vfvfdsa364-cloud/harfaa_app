import { Link } from "@tanstack/react-router";
import { BadgeCheck, Bookmark, Star } from "lucide-react";
import { cityById, tradeById, type Maker } from "@/data/catalog";
import { ExitMark } from "@/components/exit-mark";
import { TradeMark } from "@/components/trade-mark";
import { arNum, initials, iqd } from "@/lib/format";
import { cn } from "@/lib/cn";
import { useApp } from "@/lib/store";

const TONES = ["bg-copper-soft text-copper-deep", "bg-palm-soft text-palm", "bg-sand text-ink ring-1 ring-line"];

export function Monogram({ name, large = false }: { name: string; large?: boolean }) {
  let h = 0;
  for (const ch of name) h = (h + ch.charCodeAt(0)) % TONES.length;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-2xl font-bold",
        large ? "size-20 text-2xl" : "size-12 text-base",
        TONES[h],
      )}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

export function Stars({ value }: { value: number }) {
  const full = Math.round(value);
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`التقييم ${arNum(value, 1)} من 5`}>
      {Array.from({ length: 5 }, (_, i) => (
        <Star key={i} className={cn("size-3.5", i < full ? "fill-copper text-copper" : "text-line")} />
      ))}
    </span>
  );
}

export function Availability({ available }: { available: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex h-7 items-center rounded-full px-2.5 text-xs font-semibold",
        available ? "bg-palm-soft text-palm" : "bg-sand text-stone",
      )}
    >
      {available ? "متاح" : "مشغول"}
    </span>
  );
}

export function MakerCard({ maker }: { maker: Maker }) {
  const trade = tradeById(maker.tradeId);
  const city = cityById(maker.cityId);
  const saved = useApp((s) => s.saved.includes(maker.id));
  const toggle = useApp((s) => s.toggleSaved);
  const hidden = useApp((s) => s.hidden);
  const hideCard = useApp((s) => s.hideCard);
  if (!trade || !city || hidden.includes(maker.id)) return null;

  return (
    <article className="harfaa-card relative rounded-3xl bg-paper p-4 ring-1 ring-line transition-colors hover:ring-copper">
      <ExitMark label="إغلاق البطاقة" onClick={() => hideCard(maker.id)} className="absolute top-3 end-16 z-10 size-9" />
      <button
        type="button"
        aria-pressed={saved}
        aria-label={saved ? "إزالة من المحفوظ" : "حفظ الكابتن"}
        onClick={() => toggle(maker.id)}
        className="harfaa-tap absolute top-3 end-3 z-10 flex size-11 items-center justify-center rounded-full bg-sand text-ink"
      >
        <Bookmark className={cn("size-5 transition-transform", saved && "harfaa-star-pop fill-copper text-copper")} />
      </button>
      <Link to="/m/$id" params={{ id: maker.id }} className="block">
        <div className="flex gap-3 pe-28">
          <TradeMark id={trade.id} icon={trade.icon} />
          <div className="min-w-0">
            <h3 className="truncate font-bold">{maker.name}</h3>
            <p className="truncate text-sm text-stone">
              {trade.name} · {maker.area}، {city.name}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <Stars value={maker.rating} />
              <span className="font-semibold">{arNum(maker.rating, 1)}</span>
              <span className="text-stone">({arNum(maker.reviews)})</span>
              {maker.verified && (
                <span className="inline-flex items-center gap-1 text-palm">
                  <BadgeCheck className="size-4" />
                  ثقة
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-3">
          <p className="text-sm">
            من <span className="font-bold">{iqd(maker.price)}</span>
            <span className="text-stone"> / {trade.unit}</span>
          </p>
          <Availability available={maker.available} />
        </div>
      </Link>
    </article>
  );
}
