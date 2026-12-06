import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { captainWatch } from "@/lib/match-api";
import { captainDeviceKey } from "@/lib/device-key";
import { playIncoming } from "@/lib/chime";
import { useApp } from "@/lib/store";
import { showJobNotice } from "@/lib/wake-push";

export function CaptainAlarm({ active }: { active: boolean }) {
  const phone = useApp((s) => s.captain?.phone ?? "");
  const [jump, setJump] = useState("");
  const seen = useRef(new Set<string>());
  const keyRef = useRef("");

  useEffect(() => {
    if (!active) return;
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (kind: "screen") => Promise<{ release: () => Promise<void> }> } };
    void nav.wakeLock?.request("screen").then((row) => {
      lock = row;
    }).catch(() => undefined);
    return () => {
      void lock?.release();
    };
  }, [active]);

  useEffect(() => {
    if (!active || !/^07\d{9}$/.test(phone)) return;
    let stop = false;
    const pull = () => {
      const key = keyRef.current;
      if (!key || document.visibilityState === "hidden") return;
      void captainWatch({ data: { deviceKey: key } })
        .then((row) => {
          if (stop) return;
          const offer = (row.offers ?? []).find((item) => item.id && !item.revealed);
          if (!offer) {
            setJump("");
            return;
          }
          setJump(offer.tradeName || "طلب قريب");
          if (seen.current.has(offer.id)) return;
          seen.current.add(offer.id);
          if (navigator.vibrate) navigator.vibrate([240, 80, 240, 80, 360]);
          if (useApp.getState().sounds) playIncoming();
          const tag = `harfaa-jump-${offer.id.replace(/[^a-z0-9-]/gi, "").slice(0, 24)}`;
          void showJobNotice("طلب زبون على موقعك", `${offer.tradeName || "حرفة"} · اضغط ووافق`, tag);
        })
        .catch(() => undefined);
    };
    void captainDeviceKey(phone).then((key) => {
      if (stop) return;
      keyRef.current = key;
      pull();
    });
    const timer = window.setInterval(pull, 1000);
    const onShow = () => {
      if (document.visibilityState === "visible") pull();
    };
    const onPush = (event: MessageEvent) => {
      const kind = event.data?.type;
      if (kind === "harfaa-pull" || kind === "harfaa-open") pull();
    };
    document.addEventListener("visibilitychange", onShow);
    navigator.serviceWorker?.addEventListener("message", onPush);
    return () => {
      stop = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onShow);
      navigator.serviceWorker?.removeEventListener("message", onPush);
    };
  }, [active, phone]);

  if (!active || !jump) return null;
  return (
    <Link to="/captain" className="block bg-[#146c36] px-4 py-3 text-center text-sm font-bold text-white">
      طلب زبون قريب على موقع هاتفك · {jump} · اضغط للموافقة
    </Link>
  );
}
