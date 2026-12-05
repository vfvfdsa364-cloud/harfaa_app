import { useApp } from "@/lib/store";
import { playIncoming } from "@/lib/chime";

let armed = false;

if (typeof window !== "undefined") {
  const arm = () => {
    armed = true;
    window.removeEventListener("pointerdown", arm);
  };
  window.addEventListener("pointerdown", arm);
}

const last = new Map<string, number>();

export function playMatchSound(kind: "found" | "notfound") {
  if (!armed) return;
  const key = kind;
  const now = Date.now();
  if (now - (last.get(key) ?? 0) < 2500) return;
  last.set(key, now);
  if (kind === "found") {
    if (useApp.getState().sounds) {
      playIncoming();
      const bed = new Audio("/sounds/alert-found.wav");
      bed.volume = 0.18;
      void bed.play().catch(() => undefined);
    } else if (useApp.getState().vibrate && typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate([70, 50, 70, 50, 140]);
    }
    return;
  }
  if (!useApp.getState().sounds) return;
  const audio = new Audio("/sounds/alert-notfound.wav");
  void audio.play().catch(() => undefined);
}
