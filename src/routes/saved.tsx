import { createFileRoute, Link } from "@tanstack/react-router";
import { MakerCard } from "@/components/maker-card";
import { Shell } from "@/components/shell";
import { makerById } from "@/data/catalog";
import { useApp } from "@/lib/store";

export const Route = createFileRoute("/saved")({
  component: SavedPage,
});

function SavedPage() {
  const ids = useApp((s) => s.saved);
  const makers = ids.map((id) => makerById(id)).filter((m) => m != null);

  return (
    <Shell>
      <h1 className="text-2xl font-bold">المحفوظ</h1>
      <p className="mt-1 text-sm text-stone">كباتن ثبّتهم حتى ترجع لهم بسرعة.</p>
      {makers.length === 0 ? (
        <div className="mt-8 rounded-3xl bg-paper px-4 py-10 text-center ring-1 ring-line">
          <p className="font-bold">لا يوجد حرفيون محفوظون</p>
          <p className="mt-1 text-sm text-stone">اضغط العلامة على بطاقة الحرفي.</p>
          <Link to="/" className="mt-4 inline-flex h-11 items-center rounded-xl bg-copper px-5 font-semibold text-on-copper">
            ابحث عن مهنة
          </Link>
        </div>
      ) : (
        <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {makers.map((maker) => (
            <MakerCard key={maker.id} maker={maker} />
          ))}
        </div>
      )}
    </Shell>
  );
}
