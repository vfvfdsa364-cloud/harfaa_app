import type { LucideIcon } from "lucide-react";
import { tradeTone } from "@/data/tones";
import { cn } from "@/lib/cn";

const BOX = {
  sm: "size-9 rounded-xl",
  md: "size-12 rounded-2xl",
  lg: "size-16 rounded-3xl",
} as const;

const GLYPH = {
  sm: "size-4",
  md: "size-6",
  lg: "size-8",
} as const;

export function TradeMark({
  id,
  icon: Icon,
  size = "md",
  className,
}: {
  id: string;
  icon: LucideIcon;
  size?: keyof typeof BOX;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center shadow-[0_10px_18px_-12px_rgba(28,23,18,0.85)] ring-1 ring-white/30",
        BOX[size],
        tradeTone(id),
        className,
      )}
    >
      <Icon className={GLYPH[size]} strokeWidth={2.15} />
    </span>
  );
}
