import { AlertTriangle, CheckCircle2, RefreshCw, ShieldCheck, XCircle } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { cityName, Empty, tradeName, when } from "@/components/owner-desk";
import { cn } from "@/lib/cn";
import {
  decideOwnerCaptainIdentityForm,
  listOwnerCaptainIdentityForms,
  type CaptainIdentityRecord,
} from "@/lib/profile-support";
import { revealNationalId } from "@/lib/identity-desk";

type FilterKey = "NEEDS_REVIEW" | "AUTO_APPROVED" | "APPROVED" | "REJECTED" | "ALL";

const FILTERS: Array<{ id: FilterKey; label: string }> = [
  { id: "NEEDS_REVIEW", label: "بانتظار الفحص" },
  { id: "AUTO_APPROVED", label: "مقبولة تلقائياً" },
  { id: "APPROVED", label: "معتمدة نهائياً" },
  { id: "REJECTED", label: "مرفوضة" },
  { id: "ALL", label: "الكل" },
];

function badgeOf(status: CaptainIdentityRecord["status"]) {
  if (status === "AUTO_APPROVED") return { text: "مقبولة تلقائياً", cls: "bg-[#146c36] text-white" };
  if (status === "APPROVED") return { text: "موافقة نهائية ✓", cls: "bg-[#146c36] text-white" };
  if (status === "REJECTED") return { text: "مرفوضة", cls: "bg-[#9f1d1d] text-white" };
  return { text: "تحتاج فحص وموافقة نهائية", cls: "bg-[#C89612] text-[#10233d]" };
}

export function OwnerCaptainIdentityQueue() {
  const [rows, setRows] = useState<CaptainIdentityRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyPhone, setBusyPhone] = useState("");
  const [filter, setFilter] = useState<FilterKey>("ALL");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [statusMsg, setStatusMsg] = useState("");
  const [openId, setOpenId] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listOwnerCaptainIdentityForms();
      setRows(data);
    } catch {
      /* Owner session not ready yet */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(() => {
    const map: Record<FilterKey, number> = {
      NEEDS_REVIEW: 0,
      AUTO_APPROVED: 0,
      APPROVED: 0,
      REJECTED: 0,
      ALL: rows.length,
    };
    for (const r of rows) {
      if (r.status === "NEEDS_REVIEW") map.NEEDS_REVIEW += 1;
      else if (r.status === "AUTO_APPROVED") map.AUTO_APPROVED += 1;
      else if (r.status === "APPROVED") map.APPROVED += 1;
      else if (r.status === "REJECTED") map.REJECTED += 1;
    }
    return map;
  }, [rows]);

  const visible = useMemo(() => {
    if (filter === "ALL") return rows;
    return rows.filter((row) => row.status === filter);
  }, [rows, filter]);

  async function decide(phone: string, decision: "APPROVED" | "REJECTED") {
    setBusyPhone(phone);
    setStatusMsg("");
    try {
      const ownerNote = (notes[phone] ?? "").trim();
      await decideOwnerCaptainIdentityForm({
        data: { phone, decision, ownerNote },
      });
      setRows((prev) =>
        prev.map((item) =>
          item.phone === phone
            ? { ...item, status: decision, ownerNote, reviewedAt: Date.now() }
            : item,
        ),
      );
      setStatusMsg(
        decision === "APPROVED"
          ? `تمت الموافقة النهائية على استمارة ${phone}.`
          : `تم رفض استمارة ${phone} وإرسال الملاحظة للكابتن.`,
      );
    } catch (reason) {
      setStatusMsg(reason instanceof Error ? reason.message : "تعذر تنفيذ القرار.");
    } finally {
      setBusyPhone("");
    }
  }

  return (
    <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-[#123a66] text-white">
            <ShieldCheck className="size-5" />
          </span>
          <div>
            <h2 className="text-sm font-bold">استمارات الاسم الصريح والرقم الوطني (للكباتن فقط)</h2>
            <p className="mt-0.5 text-xs leading-5 text-stone">
              الاستمارة الصحيحة والكاملة تُقبل تلقائياً وتظهر هنا، أما الاستمارة التي فيها نقص أو خلل فتتوقف للفحص والموافقة النهائية.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="grid size-9 shrink-0 place-items-center rounded-xl bg-sand text-ink ring-1 ring-line"
          aria-label="تحديث الاستمارات"
        >
          <RefreshCw className={cn("size-4", loading && "animate-spin")} />
        </button>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setFilter(item.id)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-bold",
              filter === item.id
                ? "bg-[#123a66] text-white"
                : "bg-sand/70 text-ink ring-1 ring-line",
            )}
          >
            <span>{item.label}</span>
            <span className="rounded-full bg-black/15 px-1.5 text-[10px]">
              {counts[item.id]}
            </span>
          </button>
        ))}
      </div>

      {statusMsg && (
        <p className="mt-3 rounded-xl bg-[#146c36]/10 px-3 py-2 text-xs font-bold text-[#146c36]">
          {statusMsg}
        </p>
      )}

      <div className="mt-3 grid gap-2.5">
        {loading && rows.length === 0 ? (
          <p className="py-4 text-center text-xs text-stone">جاري تحميل استمارات الكباتن…</p>
        ) : visible.length === 0 ? (
          <Empty>لا توجد استمارات هوية في هذا التصنيف حالياً.</Empty>
        ) : (
          visible.map((row) => {
            const badge = badgeOf(row.status);
            const busy = busyPhone === row.phone;
            return (
              <article
                key={row.phone}
                className="rounded-2xl bg-sand/40 p-3.5 ring-1 ring-line"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {row.photo?.startsWith("data:image/") ? (
                      <img
                        src={row.photo}
                        alt=""
                        className="size-11 shrink-0 rounded-xl object-cover ring-1 ring-line"
                      />
                    ) : null}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-ink">
                        {row.fullName || "بدون اسم"}
                      </p>
                      <p dir="ltr" className="text-xs font-semibold text-stone">
                        {row.phone}
                      </p>
                    </div>
                  </div>
                  <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold", badge.cls)}>
                    {badge.text}
                  </span>
                </div>

                <div className="mt-2.5 grid grid-cols-2 gap-1.5 text-xs">
                  <p className="rounded-xl bg-[#10233d]/5 px-2.5 py-1.5 ring-1 ring-[#123a66]/20">
                    <span className="font-semibold text-[#123a66]">رمز التعريف: </span>
                    <span dir="ltr" className="font-mono font-extrabold tracking-wider text-[#10233d]">
                      {row.harfaaCode || "—"}
                    </span>
                  </p>
                  <p className="rounded-xl bg-white px-2.5 py-1.5 ring-1 ring-line/60">
                    <span className="text-stone">الرقم الوطني: </span>
                    <span dir="ltr" className="font-bold tracking-wider">
                      {openId[row.phone] || row.nationalId || "غير مسجّل"}
                    </span>
                    {row.nationalId && !openId[row.phone] && (
                      <button
                        type="button"
                        className="ms-1 font-bold text-ink underline"
                        onClick={() => {
                          void revealNationalId({ data: { phone: row.phone } })
                            .then((data) => setOpenId((prev) => ({ ...prev, [row.phone]: data.nationalId })))
                            .catch((reason) => setStatusMsg(reason instanceof Error ? reason.message : "تعذر عرض الرقم."));
                        }}
                      >
                        عرض
                      </button>
                    )}
                  </p>
                  {row.publicCode && (
                    <p className="rounded-xl bg-white px-2.5 py-1.5 ring-1 ring-line/60">
                      <span className="text-stone">الرمز: </span>
                      <span dir="ltr" className="font-bold">{row.publicCode}</span>
                    </p>
                  )}
                  <p className="rounded-xl bg-white px-2.5 py-1.5 ring-1 ring-line/60">
                    <span className="text-stone">الحرفة: </span>
                    <span className="font-bold">{row.tradeId ? tradeName(row.tradeId) : "—"}</span>
                  </p>
                  <p className="rounded-xl bg-white px-2.5 py-1.5 ring-1 ring-line/60">
                    <span className="text-stone">المحافظة: </span>
                    <span className="font-bold">{row.cityId ? cityName(row.cityId) : "—"}</span>
                  </p>
                  <p className="rounded-xl bg-white px-2.5 py-1.5 ring-1 ring-line/60">
                    <span className="text-stone">العمر / الخبرة: </span>
                    <span className="font-bold">
                      {row.age ? `${row.age} سنة` : "—"} · {row.years} سنوات
                    </span>
                  </p>
                </div>

                {row.address && (
                  <p className="mt-1.5 text-xs text-stone">
                    <span className="font-bold text-ink">العنوان:</span> {row.address}
                  </p>
                )}
                {row.bio && (
                  <p className="mt-1 text-xs text-stone">
                    <span className="font-bold text-ink">نبذة:</span> {row.bio}
                  </p>
                )}
                <p className="mt-1 text-[11px] text-stone">
                  أُرسلت: {when(row.submittedAt)}
                  {row.reviewedAt > 0 ? ` · آخر مراجعة: ${when(row.reviewedAt)}` : ""}
                </p>

                {row.issues.length > 0 && (
                  <div className="mt-2 rounded-xl bg-[#C89612]/20 px-3 py-2 text-xs text-[#5c4100]">
                    <p className="flex items-center gap-1 font-bold">
                      <AlertTriangle className="size-3.5 shrink-0" />
                      نقص أو خلل مكتشف آلياً:
                    </p>
                    <ul className="mt-1 list-disc space-y-0.5 ps-4">
                      {row.issues.map((issue) => (
                        <li key={issue}>{issue}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {row.ownerNote && (
                  <p className="mt-2 rounded-xl bg-[#123a66]/10 px-3 py-1.5 text-xs font-semibold text-[#123a66]">
                    ملاحظتك السابقة: {row.ownerNote}
                  </p>
                )}

                <div className="mt-2.5 grid gap-2">
                  <input
                    value={notes[row.phone] ?? ""}
                    onChange={(e) =>
                      setNotes((prev) => ({ ...prev, [row.phone]: e.target.value.slice(0, 240) }))
                    }
                    placeholder="ملاحظة للكابتن (اختياري — مثلاً سبب الرفض أو تأكيد الموافقة)"
                    className="h-10 w-full rounded-xl bg-white px-3 text-xs outline-none ring-1 ring-line"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void decide(row.phone, "APPROVED")}
                      className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#146c36] text-xs font-bold text-white disabled:opacity-50"
                    >
                      <CheckCircle2 className="size-4" />
                      <span>{busy ? "جاري الحفظ…" : "الموافقة النهائية"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void decide(row.phone, "REJECTED")}
                      className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#9f1d1d] text-xs font-bold text-white disabled:opacity-50"
                    >
                      <XCircle className="size-4" />
                      <span>رفض وطلب تصحيح</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}
