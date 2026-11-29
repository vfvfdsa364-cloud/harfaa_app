import { createRouter, Link } from "@tanstack/react-router";
import { AppErrorComponent } from "@/lib/error-component";
import { previewPathRewrite } from "@/lib/preview-path-prefix";
import { routeTree } from "./routeTree.gen";

function MissingPage() {
  return (
    <main dir="rtl" className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-3 bg-[#f4efe4] px-6 text-center text-[#1c1712]">
      <h1 className="text-2xl font-bold">الصفحة غير موجودة</h1>
      <p className="text-sm">هذا الرابط لا يطابق صفحة في حرفة.</p>
      <Link to="/" className="font-bold text-[#a33b12]">العودة إلى الرئيسية</Link>
    </main>
  );
}

export function getRouter() {
  return createRouter({
    routeTree,
    rewrite: previewPathRewrite(),
    defaultErrorComponent: AppErrorComponent,
    defaultNotFoundComponent: MissingPage,
  });
}
