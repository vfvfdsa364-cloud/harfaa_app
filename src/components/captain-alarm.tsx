import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { captainWatch } from "@/lib/match-api";
import type { CaptainMatchView } from "@/lib/match-types";
import { captainDeviceKey } from "@/lib/device-key";
import { playIncoming } from "@/lib/chime";
import { useApp } from "@/lib/store";
import { showJobNotice } from "@/lib/wake-push";

export function CaptainAlarm({ active }: { active: boolean }) {
  const phone = useApp((s) => s.captain?.phone ?? "");
  const [jump, setJump] = useState("");
  const seen = useRef(new Set<string>());
  const keyRef = useRef("");
  const lastPullRef = useRef(0);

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
    const handleView = (row: CaptainMatchView | null | undefined) => {
      if (stop || !row) return;
      useApp.getState().setOpenOffers((row.openOffers ?? []).filter((item) => item.id && !item.revealed));
      const offer = (row.offers ?? []).find((item) => item.id && !item.revealed && item.mode !== "open");
      if (!offer) {
        setJump("");
        return;
      }
      setJump(offer.tradeName || "طلب قريب");
      if (seen.current.has(offer.id)) return;
      seen.current.add(offer.id);

      const bridge = (window as unknown as { HarfaaAlert?: { incoming?: (title: string, body: string) => void } }).HarfaaAlert;
      bridge?.incoming?.(
        "⚡ طلب حرفة جديد عاجل!",
        `${offer.tradeName || "طلب مهنة"} · زبون ينتظرك الآن. اضغط للموافقة فورا`,
      );

      if (navigator.vibrate) navigator.vibrate([500, 150, 500, 150, 500, 150, 800, 200, 800]);
      if (useApp.getState().sounds) playIncoming();
      const tag = `harfaa-jump-${offer.id.replace(/[^a-z0-9-]/gi, "").slice(0, 24)}`;
      void showJobNotice("⚡ طلب زبون عاجل على موقعك", `${offer.tradeName || "حرفة"} · اضغط وافتح الطلب فوراً`, tag);
    };
    const pull = (force = false) => {
      const key = keyRef.current;
      if (!key) return;
      const now = Date.now();
      const sharedAt = (window as unknown as { __harfaaWatchAt?: number }).__harfaaWatchAt ?? 0;
      if (!force && now - sharedAt < 3500) return;
      if (!force && document.visibilityState === "hidden" && now - lastPullRef.current < 25_000) return;
      lastPullRef.current = now;
      void captainWatch({ data: { deviceKey: key } })
        .then(handleView)
        .catch(() => undefined);
    };
    void captainDeviceKey(phone).then((key) => {
      if (stop) return;
      keyRef.current = key;
      pull(true);
    });
    const timer = window.setInterval(() => pull(false), 4000);
    const onShared = (event: Event) => {
      handleView((event as CustomEvent<CaptainMatchView>).detail);
    };
    const onShow = () => {
      if (document.visibilityState === "visible") pull(true);
    };
    const onPush = (event: MessageEvent) => {
      const kind = event.data?.type;
      if (kind === "harfaa-pull" || kind === "harfaa-open" || kind === "hirfa-pull" || kind === "hirfa-open") {
        pull(true);
      }
    };
    window.addEventListener("harfaa:captain-watch", onShared);
    document.addEventListener("visibilitychange", onShow);
    navigator.serviceWorker?.addEventListener("message", onPush);
    return () => {
      stop = true;
      window.clearInterval(timer);
      window.removeEventListener("harfaa:captain-watch", onShared);
      document.removeEventListener("visibilitychange", onShow);
      navigator.serviceWorker?.removeEventListener("message", onPush);
    };
  }, [active, phone]);

  if (!active || !jump) return null;
  const onCaptain = typeof window !== "undefined" && (window.location.pathname === "/captain" || window.location.pathname === "/captain/");
  if (onCaptain) return null;
  return (
    <Link to="/captain" className="block bg-[#146c36] px-4 py-3 text-center text-sm font-bold text-white shadow-lg animate-pulse">
      ⚡ طلب زبون قريب على موقع هاتفك · {jump} · اضغط للموافقة فوراً
    </Link>
  );
}
