import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

export function LegalPage({ title, english, updated, mark = "حرفة · Harfaa", children }: { title: string; english: string; updated?: string; mark?: string; children: ReactNode }) {
  return (
    <main className="mx-auto min-h-screen max-w-3xl px-4 py-8 text-ink">
      <p className="text-sm font-bold text-[#146c36]">{mark}</p>
      <h1 className="mt-2 text-3xl font-bold">{title}</h1>
      <p className="mt-1 text-sm text-stone">{english}</p>
      <p className="mt-1 text-xs text-stone">{updated ?? "آخر تحديث: 3 تشرين الثاني 2026 · Last updated: 3 November 2026"}</p>
      <article className="mt-6 space-y-4 text-sm leading-7">{children}</article>
      <nav className="mt-8 flex flex-wrap gap-3 text-sm font-bold">
        <Link to="/privacy" className="text-[#123a66]">سياسة الخصوصية</Link>
        <Link to="/terms" className="text-[#123a66]">شروط الاستخدام</Link>
        <Link to="/refund" className="text-[#123a66]">رد الأموال</Link>
        <Link to="/" className="text-[#123a66]">التطبيق</Link>
      </nav>
    </main>
  );
}
