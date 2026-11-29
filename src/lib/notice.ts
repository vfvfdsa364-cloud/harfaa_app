import { playWarn } from "@/lib/chime";

export type NoticeTone = "warn" | "ok";

type Listener = (text: string, tone: NoticeTone) => void;

let listener: Listener | null = null;
let last = "";
let lastAt = 0;

export function onNotice(fn: Listener) {
  listener = fn;
  return () => {
    if (listener === fn) listener = null;
  };
}

export function notice(text: string, tone: NoticeTone = "warn") {
  const clean = text.trim();
  if (!clean) return;
  const now = Date.now();
  if (clean === last && now - lastAt < 2500) return;
  last = clean;
  lastAt = now;
  if (tone === "warn") playWarn();
  listener?.(clean, tone);
  if (tone === "warn" && typeof Notification !== "undefined" && Notification.permission === "granted") {
    try {
      new Notification("حرفة", { body: clean });
    } catch {
      /* التنبيه داخل التطبيق يكفي */
    }
  }
}
