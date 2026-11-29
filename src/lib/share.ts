import { previewPathPrefix } from "@/lib/preview-path-prefix";

export function appShareUrl() {
  if (typeof window === "undefined") return "/";
  const prefix = previewPathPrefix(window.location.hostname, window.location.pathname) ?? "";
  return `${window.location.origin}${prefix}/`;
}

export async function shareFullApp() {
  const url = appShareUrl();
  const payload = {
    title: "حرفة",
    text: "نسخة كاملة. افتحها واختر: زبون أو كابتن، ثم سجّل.",
    url,
  };
  if (typeof navigator !== "undefined" && navigator.share) {
    await navigator.share(payload);
    return "shared" as const;
  }
  await navigator.clipboard.writeText(url);
  return "copied" as const;
}
