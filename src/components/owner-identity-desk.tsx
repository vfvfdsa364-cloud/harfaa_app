import { useCallback, useEffect, useState } from "react";
import { when } from "@/components/owner-desk";
import {
  downloadDossier,
  exportJudicialFile,
  listIdentityDesk,
  ownerCorrectNationalId,
  revealNationalId,
} from "@/lib/identity-desk";

type DeskFilter = "all" | "active" | "soon" | "expired";

const FILTERS: Array<{ id: DeskFilter; label: string }> = [
  { id: "all", label: "الكل" },
  { id: "active", label: "سارية" },
  { id: "soon", label: "تنتهي قريباً" },
  { id: "expired", label: "منتهية" },
];

function savePdf(filename: string, pdf: string) {
  const bytes = Uint8Array.from(atob(pdf), (char) => char.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function OwnerIdentityDesk() {
  const [filter, setFilter] = useState<DeskFilter>("all");
  const [rows, setRows] = useState<Array<{ phone: string; role: string; name: string; publicCode: string; hasNationalId: boolean; fileState: string; expiresAt: number }>>([]);
  const [conflicts, setConflicts] = useState<Array<{ phone: string; other_phone: string }>>([]);
  const [openId, setOpenId] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [fixPhone, setFixPhone] = useState("");
  const [fixId, setFixId] = useState("");
  const [fixReason, setFixReason] = useState("");
  const [courtPhone, setCourtPhone] = useState("");
  const [orderNo, setOrderNo] = useState("");
  const [orderDate, setOrderDate] = useState("");
  const [court, setCourt] = useState("");
  const [requester, setRequester] = useState("");
  const [officer, setOfficer] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await listIdentityDesk({ data: { filter } });
      setRows(data.rows);
      setConflicts(data.conflicts);
    } catch {
      /* جلسة المالك لم تُفتح بعد */
    }
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load]);

  async function reveal(phone: string) {
    setBusy(phone);
    setNote("");
    try {
      const data = await revealNationalId({ data: { phone } });
      setOpenId((prev) => ({ ...prev, [phone]: data.nationalId }));
    } catch (reason) {
      setNote(reason instanceof Error ? reason.message : "تعذر عرض الرقم.");
    } finally {
      setBusy("");
    }
  }

  async function pdf(phone: string) {
    setBusy(phone);
    setNote("");
    try {
      const data = await downloadDossier({ data: { phone } });
      savePdf(data.filename, data.pdf);
      setNote("نُزّل الملف. النص العربي داخل المرفق dossier.txt.");
    } catch (reason) {
      setNote(reason instanceof Error ? reason.message : "تعذر تنزيل الملف.");
    } finally {
      setBusy("");
    }
  }

  async function correct() {
    setBusy("fix");
    setNote("");
    try {
      await ownerCorrectNationalId({ data: { phone: fixPhone, nationalId: fixId, reason: fixReason } });
      setFixId("");
      setFixReason("");
      setNote("عُدّل الرقم وسُجّل السبب. لم يُحذف أي سجل.");
      await load();
    } catch (reason) {
      setNote(reason instanceof Error ? reason.message : "تعذر التعديل.");
    } finally {
      setBusy("");
    }
  }

  async function judicial() {
    setBusy("court");
    setNote("");
    try {
      const data = await exportJudicialFile({
        data: { phone: courtPhone, orderNo, orderDate, court, requester, officer },
      });
      savePdf(data.filename, data.pdf);
      setNote(`حُفظ التصدير ${data.id} في سجل فريق حرفة. ليس متاحاً لأي واجهة عامة.`);
    } catch (reason) {
      setNote(reason instanceof Error ? reason.message : "تعذر التصدير.");
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
      <h2 className="text-sm font-bold">ملفات الهوية والرموز</h2>
      <p className="mt-1 text-xs leading-5 text-stone">الرقم الوطني لا يظهر في القائمة. فتحه يُسجَّل باسم المالك. المطابقة لا تستخدمه.</p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {FILTERS.map((item) => (
          <button key={item.id} type="button" onClick={() => setFilter(item.id)} className={filter === item.id ? "h-8 rounded-full bg-ink px-3 text-xs font-bold text-paper" : "h-8 rounded-full bg-sand/40 px-3 text-xs font-bold ring-1 ring-line"}>
            {item.label}
          </button>
        ))}
      </div>
      {conflicts.length > 0 && (
        <div className="mt-3 rounded-2xl bg-sand/40 p-3 text-xs ring-1 ring-line">
          <p className="font-bold">تعارض أرقام وطنية — لم يُحذف أي سجل</p>
          <ul className="mt-1 space-y-1">
            {conflicts.map((row) => (
              <li key={`${row.phone}-${row.other_phone}`} dir="ltr">{row.phone} ↔ {row.other_phone || "غير محدد"}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-3 grid gap-2">
        {rows.length === 0 && <p className="text-xs text-stone">لا توجد ملفات في هذه التصفية.</p>}
        {rows.map((row) => (
          <article key={row.phone} className="rounded-2xl bg-sand/40 p-3 text-xs ring-1 ring-line">
            <p className="font-bold">{row.name || "بدون اسم"} · {row.role === "captain" ? "كابتن" : "زبون"}</p>
            <p dir="ltr" className="mt-1 font-bold">{row.publicCode} · {row.phone}</p>
            <p className="mt-1 text-stone">{row.fileState === "active" ? "سارية" : row.fileState === "soon" ? "تنتهي قريباً" : row.fileState === "expired" ? "منتهية" : "بلا تاريخ"}{row.expiresAt ? ` · ${when(row.expiresAt)}` : ""}{row.hasNationalId ? " · لديه رقم وطني" : ""}</p>
            {openId[row.phone] && <p dir="ltr" className="mt-1 font-bold tracking-wider">{openId[row.phone]}</p>}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {row.role === "captain" && row.hasNationalId && (
                <button type="button" disabled={busy === row.phone} onClick={() => void reveal(row.phone)} className="h-8 rounded-lg bg-white px-2 font-bold ring-1 ring-line">عرض الرقم</button>
              )}
              <button type="button" disabled={busy === row.phone} onClick={() => void pdf(row.phone)} className="h-8 rounded-lg bg-white px-2 font-bold ring-1 ring-line">PDF</button>
            </div>
          </article>
        ))}
      </div>
      <div className="mt-4 grid gap-2 rounded-2xl bg-sand/30 p-3 text-xs">
        <p className="font-bold">تعديل الرقم الوطني (المالك فقط، مع سبب)</p>
        <input value={fixPhone} onChange={(e) => setFixPhone(e.target.value)} placeholder="هاتف الكابتن" className="h-10 rounded-xl bg-white px-3 ring-1 ring-line" dir="ltr" />
        <input value={fixId} onChange={(e) => setFixId(e.target.value.replace(/\D/g, "").slice(0, 12))} placeholder="الرقم الوطني الجديد" className="h-10 rounded-xl bg-white px-3 ring-1 ring-line" dir="ltr" inputMode="numeric" />
        <input value={fixReason} onChange={(e) => setFixReason(e.target.value)} placeholder="سبب التعديل" className="h-10 rounded-xl bg-white px-3 ring-1 ring-line" />
        <button type="button" disabled={busy === "fix"} onClick={() => void correct()} className="h-10 rounded-xl bg-ink font-bold text-paper">حفظ التعديل في السجل</button>
      </div>
      <div className="mt-3 grid gap-2 rounded-2xl bg-sand/30 p-3 text-xs">
        <p className="font-bold">تصدير ملف كامل بطلب قضائي</p>
        <input value={courtPhone} onChange={(e) => setCourtPhone(e.target.value)} placeholder="هاتف صاحب الملف" className="h-10 rounded-xl bg-white px-3 ring-1 ring-line" dir="ltr" />
        <input value={orderNo} onChange={(e) => setOrderNo(e.target.value)} placeholder="رقم أمر القاضي" className="h-10 rounded-xl bg-white px-3 ring-1 ring-line" />
        <input value={orderDate} onChange={(e) => setOrderDate(e.target.value)} placeholder="تاريخ الأمر" className="h-10 rounded-xl bg-white px-3 ring-1 ring-line" />
        <input value={court} onChange={(e) => setCourt(e.target.value)} placeholder="اسم المحكمة" className="h-10 rounded-xl bg-white px-3 ring-1 ring-line" />
        <input value={requester} onChange={(e) => setRequester(e.target.value)} placeholder="الجهة الطالبة" className="h-10 rounded-xl bg-white px-3 ring-1 ring-line" />
        <input value={officer} onChange={(e) => setOfficer(e.target.value)} placeholder="اسم موظف حرفة المسؤول" className="h-10 rounded-xl bg-white px-3 ring-1 ring-line" />
        <button type="button" disabled={busy === "court"} onClick={() => void judicial()} className="h-10 rounded-xl bg-ink font-bold text-paper">تصدير ملف كامل بطلب قضائي</button>
      </div>
      {note && <p className="mt-2 text-xs font-bold">{note}</p>}
    </section>
  );
}
