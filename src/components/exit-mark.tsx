import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";

const markClass = "flex size-11 shrink-0 items-center justify-center rounded-full bg-gold text-on-gold shadow-sm";

export function ExitMark({
  label = "خروج",
  onClick,
  className,
}: {
  label?: string;
  onClick?: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      data-exit=""
      onClick={onClick}
      className={cn(markClass, className)}
    >
      <X className="size-5" strokeWidth={2.4} />
    </button>
  );
}

export function GateExit({ label = "خروج" }: { label?: string }) {
  return (
    <Dialog.Close asChild>
      <button type="button" aria-label={label} className={markClass}>
        <X className="size-5" strokeWidth={2.4} />
      </button>
    </Dialog.Close>
  );
}
