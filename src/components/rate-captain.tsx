import { useState, type CSSProperties } from "react";
import { Star } from "lucide-react";
import { cn } from "@/lib/cn";
import { playSuccess, primeAudio } from "@/lib/chime";
import {
  RATING_LEVELS,
  RATING_SPARKLES,
  ratingLevelFor,
  ratingTagsFor,
  saveRatingHighlights,
  type RatingTarget,
} from "@/lib/rating-ux";
import { useApp } from "@/lib/store";

export function InteractiveStarRow({
  value,
  onChange,
  dark = false,
  compact = false,
}: {
  value: number;
  onChange: (stars: number) => void;
  dark?: boolean;
  compact?: boolean;
}) {
  const [hovered, setHovered] = useState(0);
  const [pulseKey, setPulseKey] = useState(0);
  const active = hovered || value;

  return (
    <div
      className="grid grid-cols-5 gap-1.5"
      onMouseLeave={() => setHovered(0)}
      role="radiogroup"
      aria-label="تقييم بالنجوم من 1 إلى 5"
    >
      {RATING_LEVELS.map((level, index) => {
        const n = level.score;
        const lit = n <= active;
        const chosen = n === value;
        return (
          <button
            key={level.score}
            type="button"
            role="radio"
            aria-checked={chosen}
            aria-label={`${n} ${level.word}`}
            onMouseEnter={() => setHovered(n)}
            onFocus={() => setHovered(n)}
            onBlur={() => setHovered(0)}
            onClick={() => {
              onChange(n);
              setPulseKey((k) => k + 1);
            }}
            className={cn(
              "harfaa-tap relative flex min-h-12 flex-col items-center justify-center gap-1 rounded-2xl px-1 py-2 transition-colors",
              lit
                ? dark
                  ? "bg-white/15"
                  : "bg-[#fff8db]/90 ring-1 ring-[#f0c014]/55"
                : dark
                  ? "bg-white/5 hover:bg-white/10"
                  : "bg-white hover:bg-[#f4f8fc] ring-1 ring-[#8eb4d4]/45",
            )}
          >
            {chosen && (
              <span
                key={`ring-${pulseKey}-${n}`}
                aria-hidden="true"
                className="harfaa-star-ring pointer-events-none absolute top-2 size-8 rounded-full border-2 border-[#f0c014]"
              />
            )}
            <Star
              key={lit ? `star-${pulseKey}-${n}` : `idle-${n}`}
              style={{ animationDelay: lit ? `${index * 36}ms` : undefined }}
              className={cn(
                compact ? "size-7" : "size-8",
                "transition-transform duration-200",
                lit
                  ? "harfaa-star-pop fill-[#f0c014] text-[#f0c014] drop-shadow-[0_2px_6px_rgba(240,192,20,0.45)]"
                  : dark
                    ? "text-white/45"
                    : "text-[#8eb4d4]",
              )}
            />
            <span
              className={cn(
                "text-[10px] font-bold leading-tight",
                lit
                  ? dark
                    ? "text-[#f0c014]"
                    : "text-[#10233d]"
                  : dark
                    ? "text-white/75"
                    : "text-[#4e5d6e]",
              )}
            >
              {level.word}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function RateCaptain({
  requestId,
  name = "",
  title = "تقييم الكابتن",
  dark = false,
  target = "captain",
}: {
  requestId: string;
  name?: string;
  title?: string;
  dark?: boolean;
  target?: RatingTarget;
}) {
  const rateCaptain = useApp((s) => s.rateCaptain);
  const [picked, setPicked] = useState(0);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [sent, setSent] = useState(false);

  const level = ratingLevelFor(picked);
  const availableTags = ratingTagsFor(picked, target);

  function pickStars(next: number) {
    const prevHigh = picked >= 4;
    const nextHigh = next >= 4;
    setPicked(next);
    if (picked > 0 && prevHigh !== nextHigh) {
      setSelectedTags([]);
    }
  }

  function toggleTag(tag: string) {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag].slice(0, 4),
    );
  }

  function submitRating() {
    if (picked < 1) return;
    if (selectedTags.length > 0) {
      saveRatingHighlights(requestId, selectedTags);
    }
    rateCaptain(requestId, picked);
    if (picked >= 4) {
      void primeAudio();
      playSuccess();
    }
    setSent(true);
  }

  if (sent) {
    const celebrated = picked >= 4;
    return (
      <div
        className={cn(
          "harfaa-fade-up relative mt-3 overflow-hidden rounded-3xl p-4 text-center",
          dark
            ? "bg-white/12 text-white ring-1 ring-white/20"
            : "bg-[#e8f7ee] text-[#10233d] ring-1 ring-[#146c36]/25",
        )}
      >
        <div className="relative mx-auto flex size-14 items-center justify-center">
          {celebrated &&
            RATING_SPARKLES.map((sparkle) => (
              <span
                key={sparkle.id}
                aria-hidden="true"
                style={
                  {
                    "--tx": sparkle.tx,
                    "--ty": sparkle.ty,
                    animationDelay: sparkle.delay,
                    backgroundColor: sparkle.color,
                    width: `${sparkle.size}px`,
                    height: `${sparkle.size}px`,
                  } as CSSProperties
                }
                className="harfaa-sparkle pointer-events-none absolute rounded-full"
              />
            ))}
          <span className="flex size-12 items-center justify-center rounded-full bg-[#146c36] text-white shadow-[0_6px_18px_rgba(20,108,54,0.3)]">
            <svg viewBox="0 0 32 32" className="size-7" fill="none" aria-hidden="true">
              <path
                d="M7 16.5L13.2 22.5L25 10"
                stroke="currentColor"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="harfaa-check-draw"
              />
            </svg>
          </span>
        </div>

        <p className={cn("mt-2.5 text-base font-extrabold", dark ? "text-white" : "text-[#146c36]")}>
          شكراً لتقييمك{name ? ` · ${name}` : ""}
        </p>

        <div className="mt-1.5 flex items-center justify-center gap-1" aria-label={`التقييم ${picked} من 5`}>
          {RATING_LEVELS.map((item, idx) => (
            <Star
              key={item.score}
              style={{ animationDelay: `${idx * 45}ms` }}
              className={cn(
                "size-5",
                item.score <= picked
                  ? "harfaa-star-pop fill-[#f0c014] text-[#f0c014]"
                  : dark
                    ? "text-white/25"
                    : "text-[#8eb4d4]/60",
              )}
            />
          ))}
        </div>

        <p className={cn("mt-1.5 text-xs font-semibold", dark ? "text-white/80" : "text-[#3d6b52]")}>
          تم حفظ تقييم الرحلة ({level?.word ?? `${picked} نجوم`}) ونزلت المكافأة للطرفين.
        </p>

        {selectedTags.length > 0 && (
          <p className={cn("mt-2 text-xs font-medium", dark ? "text-[#f0c014]" : "text-[#10233d]")}>
            {selectedTags.join(" · ")}
          </p>
        )}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "harfaa-fade-up mt-3 rounded-3xl p-4 text-start",
        dark
          ? "bg-white/10 text-white ring-1 ring-white/15"
          : "bg-[#f4f8fc] text-[#10233d] ring-1 ring-[#8eb4d4]",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className={cn("text-sm font-extrabold", dark ? "text-white" : "text-[#10233d]")}>{title}</p>
          <p className={cn("mt-0.5 text-xs", dark ? "text-white/80" : "text-[#4e5d6e]")}>
            {name ? `${name} · ` : ""}تقييمك يرفع جودة الخدمة ويمنح مكافأة للطرفين.
          </p>
        </div>
        {picked > 0 && (
          <span
            key={`score-${picked}`}
            className="harfaa-chip-in shrink-0 text-sm font-black tabular-nums text-[#7a5c0a]"
          >
            {picked}/5
          </span>
        )}
      </div>

      {/* شريط التقدم الذهبي السلس */}
      <div
        aria-hidden="true"
        className={cn("mt-3 h-1.5 w-full overflow-hidden rounded-full", dark ? "bg-white/15" : "bg-[#dbe8f4]")}
      >
        <div
          className="h-full origin-right rounded-full bg-gradient-to-l from-[#f0c014] to-[#146c36] transition-transform duration-300 ease-out"
          style={{ transform: `scaleX(${picked / 5})` }}
        />
      </div>

      <div className="mt-3">
        <InteractiveStarRow value={picked} onChange={pickStars} dark={dark} />
      </div>

      {level && (
        <div key={`mood-${level.score}`} className="harfaa-chip-in mt-3 grid gap-2.5">
          <p
            className={cn(
              "text-xs font-bold leading-5",
              dark ? "text-white/90" : level.celebratory ? "text-[#146c36]" : "text-[#7a5c0a]",
            )}
          >
            {level.prompt}
          </p>

          {availableTags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {availableTags.map((tag, idx) => {
                const on = selectedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={on}
                    style={{ animationDelay: `${idx * 35}ms` }}
                    onClick={() => toggleTag(tag)}
                    className={cn(
                      "harfaa-chip-in harfaa-tap min-h-10 rounded-xl px-3 py-1.5 text-xs font-bold transition-colors",
                      on
                        ? "bg-[#146c36] text-white shadow-xs"
                        : dark
                          ? "bg-white/10 text-white ring-1 ring-white/20 hover:bg-white/15"
                          : "bg-white text-[#10233d] ring-1 ring-[#8eb4d4] hover:bg-[#e7f1fa]",
                    )}
                  >
                    {on ? `✓ ${tag}` : tag}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      <button
        type="button"
        disabled={picked < 1}
        onClick={submitRating}
        className={cn(
          "harfaa-tap mt-3.5 h-12 w-full rounded-2xl px-4 text-sm font-extrabold transition-all disabled:opacity-40",
          dark
            ? "bg-white text-[#146c36] shadow-sm"
            : "bg-[#146c36] text-white shadow-[0_6px_18px_rgba(20,108,54,0.22)]",
        )}
      >
        {picked > 0 ? `إرسال التقييم (${level?.word ?? picked})` : "اختر عدد النجوم أولاً"}
      </button>
    </div>
  );
}
