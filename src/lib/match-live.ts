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
  const open = () => {
    if (stopped || typeof WebSocket === "undefined") return;
    const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/match-live`;
    const next = new WebSocket(url);
    socket = next;
    next.onopen = () => {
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
      retry = Math.min(8000, 1000 + retry * 2);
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
