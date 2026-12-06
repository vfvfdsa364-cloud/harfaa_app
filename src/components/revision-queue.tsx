import { useEffect, useState } from "react";
import { decideRevision, dropRevision, listRevisions } from "@/lib/revision";

type Row = { id: string; phone: string; kind: string; summary: string; detail?: string; photo?: string; proof: string; at: number };

export function RevisionQueue() {
  const [rows, setRows] = useState<Row[]>([]);
  const [note, setNote] = useState("");

  function load() {
    void listRevisions({ data: {} })
      .then((list) => setRows(list))
      .catch(() => setNote("تعذر قراءة التعديلات"));
  }

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 8000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <section className="rounded-[1.75rem] bg-paper p-4 text-ink ring-1 ring-line">
      <p className="text-[11px] font-bold text-[#7a5c0a]">فحص بشري</p>
      <h2 className="text-base font-bold">تعديلات الملف الشخصي</h2>
      <p className="mt-1 text-xs leading-5 text-stone">ملف الكابتن أو الزبون يبقى معلّقاً حتى توافق حرفة. الحفظ يتم بعد الموافقة فقط.</p>
      <ul className="mt-3 grid gap-2">
        {rows.length === 0 && <li className="text-xs text-stone">لا يوجد تعديل بانتظار الفحص.</li>}
        {rows.map((row) => (
          <li key={row.id} className="grid gap-2 rounded-2xl bg-sand/40 px-3 py-3">
            <span className="block text-sm font-bold">{row.kind}</span>
            <span className="block text-sm leading-6">{row.detail || row.summary}</span>
            {row.photo && <img src={row.photo} alt="" className="size-16 rounded-full object-cover" />}
            <span className="block text-sm font-bold" dir="ltr">{row.phone}</span>
            {row.proof && <img src={row.proof} alt="الوثيقة" className="max-h-48 w-full rounded-xl object-contain bg-white" />}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  void decideRevision({ data: { id: row.id, approve: true } })
                    .then(() => { setNote("تمت الموافقة على التعديل"); load(); })
                    .catch(() => setNote("تعذرت الموافقة"));
                }}
                className="h-11 rounded-xl bg-[#146c36] text-sm font-bold text-white"
              >
                موافقة
              </button>
              <button
                type="button"
                onClick={() => {
                  void decideRevision({ data: { id: row.id, approve: false } })
                    .then(() => { setNote("رُفض التعديل"); load(); })
                    .catch(() => setNote("تعذر الرفض"));
                }}
                className="h-11 rounded-xl bg-[#9f1d1d] text-sm font-bold text-white"
              >
                رفض
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!window.confirm("حذف هذا التعديل نهائياً من اللوحة؟")) return;
                void dropRevision({ data: { id: row.id } })
                  .then(() => { setNote("حُذف التعديل نهائياً"); load(); })
                  .catch(() => setNote("تعذر الحذف"));
              }}
              className="h-11 rounded-xl bg-[#1c1712] text-sm font-bold text-white"
            >
              حذف نهائي
            </button>
          </li>
        ))}
      </ul>
      {note && <p className="mt-2 text-xs font-bold">{note}</p>}
    </section>
  );
}
