import type { ErrorComponentProps } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import { allowFreshRetry, freshOpen } from "@/lib/fresh-load";

const FALLBACK_MESSAGE = "صار خلل مؤقت. أعد تحميل الصفحة.";

function errorMessage(error: unknown): string {
  const raw =
    error instanceof Error && error.message
      ? error.message
      : typeof error === "string" && error
        ? error
        : "";
  if (!raw) return FALLBACK_MESSAGE;
  if (/postgres(?:ql)?:\/\/|DATABASE_URL|SESSION_SECRET|ECONNREFUSED|ENOTFOUND|syntax error at or near|violates .* constraint|stack|at\s+\//i.test(raw)) {
    return FALLBACK_MESSAGE;
  }
  return raw.slice(0, 180);
}

export function AppErrorComponent({ error }: ErrorComponentProps) {
  const message = errorMessage(error);
  const board = typeof window !== "undefined" && window.location.pathname.startsWith("/owner");

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#0c2744] px-6 text-center text-white">
      <span className="text-[#ffb4b4]" aria-hidden="true">
        <TriangleAlert className="size-10" strokeWidth={2} />
      </span>
      <h1 className="text-lg font-semibold">{board ? "اللوحة لم تُفتح" : "تعذّر فتح الصفحة"}</h1>
      <p className="max-w-md text-sm leading-6 text-white/75">
        {board
          ? "اضغط الزر الأخضر مرة واحدة. تبقى على لوحة فريق حرفة، ولا تنتقل إلى التطبيق."
          : "اضغط الزر الأخضر مرة واحدة. تُفتح الصفحة نفسها من جديد."}
      </p>
      {message && <p className="max-w-md text-xs leading-5 text-white/50">{message}</p>}
      <button
        type="button"
        onClick={() => {
          allowFreshRetry();
          void freshOpen();
        }}
        className="mt-2 h-12 rounded-xl bg-[#146c36] px-5 font-bold text-white"
      >
        {board ? "افتح اللوحة" : "أعد الفتح"}
      </button>
    </main>
  );
}
