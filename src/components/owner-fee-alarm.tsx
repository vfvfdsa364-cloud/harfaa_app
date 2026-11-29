import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { primeAudio, startOwnerSiren, stopOwnerSiren } from "@/lib/chime";

export function OwnerFeeAlarm() {
  const path = useRouterState({ select: (state) => state.location.pathname });
  const [pending, setPending] = useState(0);

  useEffect(() => {
    if (path !== "/owner") return;
    let stop = false;
    let last = 0;
    const tick = async () => {
      try {
        const { ownerBrief } = await import("@/lib/control");
        const row = await ownerBrief({ data: {} });
        if (stop) return;
        const count = row.jobs.filter((job) => job.stage === "fee" && job.feeRef).length;
        setPending(count);
        if (count > 0) {
          await primeAudio();
          startOwnerSiren();
          if (count > last && typeof Notification !== "undefined" && Notification.permission === "granted") {
            new Notification("حرفة", { body: "وصل تحويل عمولة. ادخل اللوحة واضغط موافق.", tag: "harfaa-fee" });
          }
        } else {
          stopOwnerSiren();
        }
        last = count;
      } catch {
        if (!stop) setPending(0);
        stopOwnerSiren();
      }
    };
    void tick();
    const id = window.setInterval(() => void tick(), 20000);
    return () => {
      stop = true;
      window.clearInterval(id);
      stopOwnerSiren();
    };
  }, [path]);

  if (!pending) return null;

  return (
    <Link
      to="/owner"
      className="fixed inset-x-0 top-0 z-[80] block animate-pulse bg-[#9f1d1d] px-4 py-3 text-center text-sm font-bold text-white"
    >
      وصلت عمولة. ادخل لوحة حرفة.
    </Link>
  );
}
