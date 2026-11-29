import { useApp } from "@/lib/store";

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
  if (!armed || !useApp.getState().sounds) return;
  const key = kind;
  const now = Date.now();
  if (now - (last.get(key) ?? 0) < 2500) return;
  last.set(key, now);
  const audio = new Audio(kind === "found" ? "/sounds/alert-found.wav" : "/sounds/alert-notfound.wav");
  void audio.play().catch(() => undefined);
}
