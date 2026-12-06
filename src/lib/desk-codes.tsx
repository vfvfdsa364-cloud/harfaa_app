import { useEffect, useRef, useState } from "react";
import { ownerApproveDesk, ownerDeskCodes, ownerDropDesk, ownerRejectDesk } from "@/lib/access";
import { playSuccess } from "@/lib/chime";

type Row = { phone: string; purpose: "customer" | "captain"; name: string; code: string; email?: string; address?: string; createdAt: number };

export function DeskCodes() {
  const [rows, setRows] = useState<Row[]>([]);
  const [note, setNote] = useState("");
  const seen = useRef<Set<string> | null>(null);

  function load() {
    void ownerDeskCodes({ data: {} })
      .then((list) => {
        const keyOf = (row: Row) => `${row.purpose}:${row.phone}`;
        if (seen.current) {
          const fresh = list.filter((row) => !seen.current?.has(keyOf(row)));
          if (fresh.length) {
            playSuccess();
            for (const row of fresh.slice(0, 3)) {
              const captain = row.purpose === "captain";
              const who = row.name || (captain ? "حرفي جديد" : "زبون جديد");
              if (typeof Notification !== "undefined" && Notification.permission === "granted") {
                new Notification(captain ? "استمارة حرفي جديد" : "استمارة زبون جديد", {
                  body: `${who} بانتظار الموافقة أو الرفض.`,
                  tag: captain ? "harfaa-desk-captain" : `harfaa-desk-customer-${row.phone}`,
                });
              }
            }
          }
        }
        seen.current = new Set(list.map(keyOf));
        setRows(list);
      })
      .catch(() => setNote("تعذر قراءة الطلبات"));
  }

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 4000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <section className="rounded-[1.75rem] bg-paper p-4 text-ink ring-1 ring-line">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold text-[#7a5c0a]">بانتظار الفريق</p>
          <h2 className="text-base font-bold">طلبات التسجيل</h2>
        </div>
        <span className="rounded-full bg-[#10233d] px-2.5 py-1 text-xs font-bold text-white">{rows.length}</span>
      </div>
      <p className="mt-1 text-xs leading-5 text-stone">كل جولة ساعة. بعد ربع ساعة يقدر الزبون أو الكابتن يعيد الإرسال، فترتفع الاستمارة ويتجدد التنبيه والرمز يبقى نفسه.</p>
      <ul className="mt-3 grid gap-2">
        {rows.length === 0 && <li className="text-xs text-stone">لا توجد طلبات تسجيل.</li>}
        {rows.map((row) => {
          const who = row.purpose === "captain" ? "الحرفي" : "الزبون";
          const title = row.name || who;
          return (
          <li key={`${row.phone}-${row.purpose}`} className="grid gap-2 rounded-2xl bg-sand/40 px-3 py-3">
            <span>
              <span className="block text-base font-bold">استمارة {who} · {title}</span>
              <span className="mt-1 block text-lg font-bold" dir="ltr">{row.phone}</span>
              {row.email ? <span className="block text-sm font-bold" dir="ltr">{row.email}</span> : null}
              {row.address ? <span className="block text-xs text-stone">{row.address}</span> : null}
              <span className="text-xs text-stone">{new Date(row.createdAt).toLocaleString("ar-IQ")}</span>
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  void ownerApproveDesk({ data: { phone: row.phone, purpose: row.purpose } })
                    .then(() => {
                      setNote(`تمت الموافقة على استمارة ${title}`);
                      load();
                    })
                    .catch(() => setNote("تعذرت الموافقة"));
                }}
                className="h-12 w-full rounded-xl bg-[#146c36] text-sm font-bold text-white"
              >
                موافقة
              </button>
              <button
                type="button"
                onClick={() => {
                  void ownerRejectDesk({ data: { phone: row.phone, purpose: row.purpose } })
                    .then(() => {
                      setNote(`رُفضت استمارة ${title}`);
                      load();
                    })
                    .catch(() => setNote("تعذر الرفض"));
                }}
                className="h-12 w-full rounded-xl bg-[#9f1d1d] text-sm font-bold text-white"
              >
                رفض
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!window.confirm(`حذف استمارة ${title} نهائياً من اللوحة؟`)) return;
                void ownerDropDesk({ data: { phone: row.phone, purpose: row.purpose } })
                  .then(() => {
                    setNote(`حُذفت استمارة ${title} نهائياً`);
                    load();
                  })
                  .catch(() => setNote("تعذر الحذف"));
              }}
              className="h-11 w-full rounded-xl bg-[#1c1712] text-sm font-bold text-white"
            >
              حذف نهائي
            </button>
          </li>
          );
        })}
      </ul>
      {note && <p className="mt-2 text-xs font-bold">{note}</p>}
    </section>
  );
}
