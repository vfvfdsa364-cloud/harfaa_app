import { Navigation } from "lucide-react";

export function WazeGo({ href, compact = false }: { href: string; compact?: boolean }) {
  if (compact) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        className="inline-flex h-10 items-center gap-2 rounded-full bg-[#146c36] px-3 text-sm font-bold text-white"
        aria-label="توجه إلى الزبون عبر ويز"
      >
        <Navigation className="size-4" />
        ويز
      </a>
    );
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex flex-col items-center gap-2"
      aria-label="توجه إلى الزبون عبر ويز"
    >
      <span className="flex size-20 items-center justify-center rounded-[1.45rem] bg-[#146c36] text-white shadow-[0_14px_28px_-12px_rgba(20,108,54,0.95)] ring-2 ring-white">
        <Navigation className="size-10" strokeWidth={2.4} />
      </span>
      <span className="text-sm font-bold text-[#146c36]">توجه عبر ويز</span>
    </a>
  );
}
