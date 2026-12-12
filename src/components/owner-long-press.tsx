import { Check, RotateCcw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { MouseEvent, PointerEvent } from "react";
import { cn } from "@/lib/cn";

const HOLD_MS = 520;
const MOVE_TOLERANCE_PX = 10;

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest("button, a, input, textarea, select, label, [data-no-longpress]"));
}

export function useLongPressHold<TKey extends string = string>(durationMs = HOLD_MS) {
  const [armedKey, setArmedKey] = useState<TKey | null>(null);
  const timerRef = useRef<number | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const justTriggeredRef = useRef(false);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPosRef.current = null;
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const disarm = useCallback(() => {
    clearTimer();
    setArmedKey(null);
  }, [clearTimer]);

  const bind = useCallback(
    (key: TKey) => ({
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType === "mouse" && event.button !== 0) return;
        if (isInteractiveTarget(event.target)) return;
        clearTimer();
        justTriggeredRef.current = false;
        startPosRef.current = { x: event.clientX, y: event.clientY };
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          startPosRef.current = null;
          justTriggeredRef.current = true;
          setArmedKey(key);
        }, durationMs);
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        const start = startPosRef.current;
        if (!start) return;
        if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > MOVE_TOLERANCE_PX) {
          clearTimer();
        }
      },
      onPointerUp: clearTimer,
      onPointerCancel: clearTimer,
      onPointerLeave: clearTimer,
      onContextMenu: (event: MouseEvent<HTMLElement>) => {
        if (!isInteractiveTarget(event.target)) {
          event.preventDefault();
        }
      },
      onClickCapture: (event: MouseEvent<HTMLElement>) => {
        if (justTriggeredRef.current) {
          justTriggeredRef.current = false;
          event.preventDefault();
          event.stopPropagation();
        }
      },
    }),
    [clearTimer, durationMs],
  );

  return { armedKey, setArmedKey, disarm, bind };
}

export function LongPressDeleteBar({
  label = "حذف هذا العنصر",
  busy = false,
  onConfirm,
  onCancel,
  className,
}: {
  label?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  className?: string;
}) {
  const [pickedDelete, setPickedDelete] = useState(false);

  return (
    <div
      data-no-longpress
      role="group"
      aria-label={label}
      className={cn(
        "mt-2 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#fff4f2] px-3 py-2 text-xs text-[#1c1712] ring-1 ring-[#9f1d1d]/30",
        className,
      )}
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => setPickedDelete(true)}
          className={cn(
            "inline-flex h-8 items-center gap-1 rounded-xl px-2.5 text-xs font-bold text-white transition disabled:opacity-50",
            pickedDelete ? "bg-[#7f1515] ring-2 ring-[#9f1d1d]/40" : "bg-[#9f1d1d]",
          )}
        >
          <Trash2 className="size-3.5" />
          <span>حذف</span>
        </button>
        <span className="font-bold text-[#7f1515]">
          {pickedDelete ? `تأكيد: ${label}؟` : label}
        </span>
      </div>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={onConfirm}
          className={cn(
            "inline-flex h-8 items-center gap-1 rounded-xl bg-[#146c36] px-3 text-xs font-bold text-white disabled:opacity-50",
            pickedDelete && "ring-2 ring-[#146c36]/40",
          )}
        >
          <Check className="size-3.5" />
          <span>{busy ? "جارٍ الحذف…" : "موافق"}</span>
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          className="inline-flex h-8 items-center gap-1 rounded-xl bg-white px-3 text-xs font-bold text-[#1c1712] ring-1 ring-black/15 disabled:opacity-50"
        >
          <RotateCcw className="size-3.5" />
          <span>رجوع</span>
        </button>
      </div>
    </div>
  );
}

export function LongPressHint({ className }: { className?: string }) {
  return (
    <p className={cn("text-[11px] font-bold text-stone", className)}>
      اضغط باستمرار على أي رسالة أو عنصر غير ضروري لإظهار زر حذف مع موافق أو رجوع.
    </p>
  );
}
