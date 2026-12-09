import { Link } from "@tanstack/react-router";

export function MissingPage() {
  return (
    <main dir="rtl" className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-3 bg-[#fbfaf6] px-6 text-center text-[#123524]">
      <h1 className="text-2xl font-bold">الصفحة غير موجودة</h1>
      <p className="text-sm">هذا الرابط لا يطابق صفحة في حرفة.</p>
      <Link to="/" className="font-bold text-[#a33b12]">العودة إلى الرئيسية</Link>
    </main>
  );
}
