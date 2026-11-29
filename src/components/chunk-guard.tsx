import { useEffect } from "react";
import { isStaleChunk, recoverStaleOnce } from "@/lib/fresh-load";

export function ChunkGuard() {
  useEffect(() => {
    const onPreload = (event: Event) => {
      event.preventDefault();
      recoverStaleOnce();
    };
    const onReject = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const message = reason instanceof Error ? reason.message : String(reason ?? "");
      if (!isStaleChunk(message)) return;
      event.preventDefault();
      recoverStaleOnce();
    };
    window.addEventListener("vite:preloadError", onPreload);
    window.addEventListener("unhandledrejection", onReject);
    return () => {
      window.removeEventListener("vite:preloadError", onPreload);
      window.removeEventListener("unhandledrejection", onReject);
    };
  }, []);
  return null;
}
