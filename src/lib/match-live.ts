import { deviceKey } from "@/lib/device-key";

type Watch = {
  orderId?: string;
  onPing: () => void;
  onOpen?: () => void;
  onDown?: () => void;
};

export function watchMatch(watch: Watch) {
  let socket: WebSocket | null = null;
  let stopped = false;
  let retry = 0;
  let failedBeforeOpen = 0;
  let opened = false;
  const open = () => {
    if (stopped || typeof WebSocket === "undefined") return;
    if (!opened && failedBeforeOpen >= 2) return;
    const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/match-live`;
    const next = new WebSocket(url);
    let thisOpened = false;
    socket = next;
    next.onopen = () => {
      thisOpened = true;
      opened = true;
      failedBeforeOpen = 0;
      retry = 0;
      next.send(JSON.stringify({ deviceKey: deviceKey(), orderId: watch.orderId ?? "" }));
      watch.onOpen?.();
    };
    next.onmessage = (event) => {
      try {
        const row = JSON.parse(String(event.data)) as { t?: string };
        if (row.t === "match") watch.onPing();
      } catch { /* نبضة تالفة لا تعيد رسم الشاشة */ }
    };
    next.onclose = () => {
      watch.onDown?.();
      if (stopped) return;
      if (!thisOpened) {
        failedBeforeOpen += 1;
        if (!opened && failedBeforeOpen >= 2) return;
      }
      retry = Math.min(30_000, 1500 + retry * 2);
      window.setTimeout(open, retry);
    };
    next.onerror = () => next.close();
  };
  open();
  return () => {
    stopped = true;
    socket?.close();
  };
}
