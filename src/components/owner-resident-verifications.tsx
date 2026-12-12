import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Eye,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from "lucide-react";
import {
  decideResidentVerification,
  getResidentVerificationDetail,
  listResidentVerifications,
  setAutoPruneForeignPassports,
} from "@/lib/resident-verification";
import type {
  ResidentVerificationDetail,
  ResidentVerificationSummary,
} from "@/lib/resident-verification.server";
import { cityName, num, tradeName, when } from "@/components/owner-desk";

type FilterStatus = "pending" | "approved" | "rejected" | "all";

function formatRemaining(expiresAt: number, now: number): string {
  const diffSec = Math.max(0, Math.floor((expiresAt - now) / 1000));
  const min = Math.floor(diffSec / 60);
  const sec = diffSec % 60;
  return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

function baghdadTodayBrowser(): string {
  return new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function OwnerResidentVerifications({
  onChanged,
}: {
  onChanged?: () => void;
}) {
  const [filter, setFilter] = useState<FilterStatus>("pending");
  const [items, setItems] = useState<ResidentVerificationSummary[]>([]);
  const [counts, setCounts] = useState({ pending: 0, approved: 0, rejected: 0, all: 0 });
  const [autoPrune, setAutoPrune] = useState(false);
  const [loading, setLoading] = useState(true);
  const [pruneBusy, setPruneBusy] = useState(false);
  const [selectedId, setSelectedId] = useState<string>("");
  const [detail, setDetail] = useState<ResidentVerificationDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [rejectMode, setRejectMode] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [decideBusy, setDecideBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [zoomSrc, setZoomSrc] = useState<{ url: string; title: string } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!detail) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [detail]);

  const loadList = useCallback(async (targetFilter: FilterStatus) => {
    setLoading(true);
    setError("");
    try {
      const res = await listResidentVerifications({ data: { status: targetFilter } });
      setItems(res.items);
      setCounts(res.counts);
      setAutoPrune(res.autoPruneAfter30Days);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر تحميل طلبات توثيق الأجانب.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadList(filter);
  }, [filter, loadList]);

  const openDetail = useCallback(async (id: string) => {
    setSelectedId(id);
    setDetailLoading(true);
    setRejectMode(false);
    setRejectReason("");
    setError("");
    setNotice("");
    try {
      const row = await getResidentVerificationDetail({ data: { id } });
      setDetail(row);
      setNow(Date.now());
    } catch (reason) {
      setDetail(null);
      setError(reason instanceof Error ? reason.message : "تعذر فتح تفاصيل الطلب.");
    } finally {
      setDetailLoading(false);
    }
  }, []);

  async function toggleAutoPrune() {
    if (pruneBusy) return;
    setPruneBusy(true);
    setError("");
    setNotice("");
    try {
      const next = !autoPrune;
      const res = await setAutoPruneForeignPassports({ data: { enabled: next } });
      setAutoPrune(res.enabled);
      setNotice(
        res.enabled
          ? res.pruned > 0
            ? `تم تفعيل الحذف التلقائي بعد 30 يوماً وحُذفت صور ${res.pruned} طلب موافَق عليه مع الإبقاء على حالة التوثيق وتاريخ انتهاء الإقامة.`
            : "تم تفعيل الحذف التلقائي لصور الجواز بعد 30 يوماً من الموافقة مع حفظ حالة التوثيق وتاريخ الإقامة."
          : "تم إيقاف الحذف التلقائي لصور الوثائق.",
      );
      if (selectedId) void openDetail(selectedId);
      await loadList(filter);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر تحديث إعداد الحذف التلقائي.");
    } finally {
      setPruneBusy(false);
    }
  }

  async function submitDecision(decision: "approved" | "rejected") {
    if (!detail || decideBusy) return;
    const trimmed = rejectReason.trim();
    if (decision === "rejected" && trimmed.length < 3) {
      setError("يرجى كتابة سبب الرفض (3 أحرف على الأقل).");
      return;
    }
    setDecideBusy(true);
    setError("");
    setNotice("");
    try {
      await decideResidentVerification({
        data: {
          id: detail.id,
          decision,
          rejectionReason: decision === "rejected" ? trimmed : undefined,
        },
      });
      setNotice(
        decision === "approved"
          ? "تمت الموافقة وتفعيل الحساب وإرسال إشعار للمستخدم."
          : "تم رفض الطلب وحفظ سبب الرفض وإبلاغ المستخدم.",
      );
      setRejectMode(false);
      setRejectReason("");
      await loadList(filter);
      await openDetail(detail.id);
      onChanged?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر تنفيذ القرار.");
    } finally {
      setDecideBusy(false);
    }
  }

  const todayIso = baghdadTodayBrowser();
  const signedExpired = Boolean(detail && detail.signedExpiresAt <= now);

  return (
    <div className="grid gap-3">
      <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="grid size-10 place-items-center rounded-2xl bg-[#10233d] text-[#f0c014]">
              <UserCheck className="size-5" />
            </span>
            <div>
              <h2 className="text-base font-bold">طلبات توثيق الأجانب</h2>
              <p className="text-xs text-stone">
                مراجعة جواز السفر والإقامة النافذة وصورة السيلفي عبر روابط موقّعة تنتهي خلال 5 دقائق.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadList(filter)}
            disabled={loading}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#10233d] px-3 text-xs font-bold text-white disabled:opacity-60"
          >
            <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
            تحديث
          </button>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {([
            ["pending", "قيد المراجعة", counts.pending],
            ["approved", "مقبولون", counts.approved],
            ["rejected", "مرفوضون", counts.rejected],
            ["all", "الكل", counts.all],
          ] as Array<[FilterStatus, string, number]>).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-bold ring-1 transition ${
                filter === key
                  ? "bg-[#123a66] text-white ring-[#123a66]"
                  : "bg-sand/40 text-ink ring-line"
              }`}
            >
              <span>{label}</span>
              <span className="rounded-full bg-black/15 px-1.5 py-0.5 text-[11px] tabular-nums">
                {num(count)}
              </span>
            </button>
          ))}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-sand/50 p-3 ring-1 ring-line">
          <div className="flex items-start gap-2.5">
            <Trash2 className="mt-0.5 size-4 shrink-0 text-[#123a66]" />
            <div>
              <p className="text-xs font-bold text-ink">
                حذف صور الجواز تلقائياً بعد مرور 30 يوماً من الموافقة
              </p>
              <p className="mt-0.5 text-[11px] leading-4 text-stone">
                عند التفعيل، تُحذف الصور المشفرة تلقائياً بعد 30 يوماً مع الإبقاء على حالة التوثيق وتاريخ انتهاء الإقامة فقط.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={pruneBusy}
            onClick={() => void toggleAutoPrune()}
            className={`h-9 shrink-0 rounded-xl px-3 text-xs font-bold transition disabled:opacity-60 ${
              autoPrune
                ? "bg-[#146c36] text-white"
                : "bg-white text-ink ring-1 ring-line"
            }`}
          >
            {pruneBusy ? "جارٍ الحفظ…" : autoPrune ? "مفعّل (30 يوماً)" : "معطّل (تفعيل)"}
          </button>
        </div>

        {error && (
          <p role="alert" className="mt-3 rounded-2xl bg-[#9f1d1d] px-3 py-2 text-xs font-bold text-white">
            {error}
          </p>
        )}
        {notice && (
          <p className="mt-3 rounded-2xl bg-[#146c36] px-3 py-2 text-xs font-bold text-white">
            {notice}
          </p>
        )}
      </section>

      <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
        {loading && items.length === 0 ? (
          <p className="py-6 text-center text-sm text-stone">جارٍ تحميل الطلبات…</p>
        ) : items.length === 0 ? (
          <p className="py-6 text-center text-sm text-stone">
            {filter === "pending"
              ? "لا توجد طلبات توثيق أجانب بانتظار المراجعة."
              : "لا توجد سجلات مطابقة."}
          </p>
        ) : (
          <div className="grid gap-2">
            {items.map((item) => {
              const active = selectedId === item.id;
              const isExpired = Boolean(item.residencyExpiryDate && item.residencyExpiryDate <= todayIso);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void openDetail(item.id)}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl p-3 text-start ring-1 transition ${
                    active
                      ? "bg-[#10233d] text-white ring-[#10233d]"
                      : "bg-sand/40 text-ink ring-line hover:bg-sand/70"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold">{item.name}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                          active ? "bg-white/15 text-white" : "bg-white text-ink ring-1 ring-line"
                        }`}
                      >
                        {item.purpose === "captain" ? "كابتن" : "زبون"}
                      </span>
                    </div>
                    <p dir="ltr" className={`mt-1 text-xs font-bold tabular-nums ${active ? "text-[#f0c014]" : "text-[#123a66]"}`}>
                      {item.phone}
                    </p>
                    <p className={`mt-0.5 text-[11px] tabular-nums ${active ? "text-white/75" : "text-stone"}`}>
                      انتهاء الإقامة: <span dir="ltr">{item.residencyExpiryDate || "—"}</span>
                      {isExpired && " · منتهية"}
                      {" · "}أُرسل {when(item.updatedAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                        item.status === "approved"
                          ? "bg-[#146c36] text-white"
                          : item.status === "rejected"
                            ? "bg-[#9f1d1d] text-white"
                            : "bg-[#f0c014] text-[#1c1712]"
                      }`}
                    >
                      {item.status === "approved"
                        ? "مقبول"
                        : item.status === "rejected"
                          ? "مرفوض"
                          : "قيد المراجعة"}
                    </span>
                    <Eye className="size-4 opacity-70" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {selectedId && (
        <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
          {detailLoading || !detail ? (
            <p className="py-6 text-center text-sm text-stone">
              {detailLoading ? "جارٍ فك التشفير وتوليد روابط مؤقتة (5 دقائق)…" : "اختر طلباً لعرض وثائقه."}
            </p>
          ) : (
            <div className="grid gap-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-lg font-bold">{detail.name}</h3>
                    <span className="rounded-full bg-[#123a66] px-2.5 py-0.5 text-[11px] font-bold text-white">
                      {detail.purpose === "captain" ? "كابتن" : "زبون"}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        detail.status === "approved"
                          ? "bg-[#146c36] text-white"
                          : detail.status === "rejected"
                            ? "bg-[#9f1d1d] text-white"
                            : "bg-[#f0c014] text-[#1c1712]"
                      }`}
                    >
                      {detail.status === "approved"
                        ? "مقبول ومفعّل"
                        : detail.status === "rejected"
                          ? "مرفوض"
                          : "قيد المراجعة"}
                    </span>
                  </div>
                  <p dir="ltr" className="mt-1 text-sm font-bold text-[#123a66] tabular-nums">
                    {detail.phone}
                  </p>
                  {detail.purpose === "captain" && (detail.tradeId || detail.address) && (
                    <p className="mt-0.5 text-xs text-stone">
                      {detail.tradeId ? tradeName(detail.tradeId) : ""}
                      {detail.cityId ? ` · ${cityName(detail.cityId)}` : ""}
                      {detail.address ? ` · ${detail.address}` : ""}
                    </p>
                  )}
                </div>

                {!detail.imagesPrunedAt && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold tabular-nums ${
                        signedExpired
                          ? "bg-[#9f1d1d] text-white"
                          : "bg-[#10233d] text-[#f0c014]"
                      }`}
                    >
                      <Clock className="size-3.5" />
                      {signedExpired
                        ? "انتهت صلاحية الروابط المؤقتة"
                        : `صلاحية الروابط: ${formatRemaining(detail.signedExpiresAt, now)}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => void openDetail(detail.id)}
                      className="inline-flex h-8 items-center gap-1 rounded-xl bg-sand px-2.5 text-xs font-bold text-ink ring-1 ring-line"
                    >
                      <RefreshCw className="size-3" />
                      تحديث الروابط
                    </button>
                  </div>
                )}
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-2xl bg-sand/50 p-3">
                  <p className="text-[11px] font-bold text-stone">رقم الجواز (مفكوك التشفير للمالك فقط)</p>
                  <p dir="ltr" className="mt-1 font-mono text-sm font-bold text-ink">
                    {detail.passportNumber || "غير متوفر"}
                  </p>
                </div>
                <div className="rounded-2xl bg-sand/50 p-3">
                  <p className="text-[11px] font-bold text-stone">تاريخ انتهاء الإقامة أو الفيزا</p>
                  <p
                    dir="ltr"
                    className={`mt-1 text-sm font-bold tabular-nums ${
                      detail.residencyExpiryDate && detail.residencyExpiryDate <= todayIso
                        ? "text-[#9f1d1d]"
                        : "text-[#146c36]"
                    }`}
                  >
                    {detail.residencyExpiryDate || "—"}
                    {detail.residencyExpiryDate && detail.residencyExpiryDate <= todayIso ? " (منتهية)" : " (نافذة)"}
                  </p>
                </div>
              </div>

              {detail.rejectionReason && (
                <div className="rounded-2xl bg-[#9f1d1d]/10 p-3 ring-1 ring-[#9f1d1d]/30">
                  <p className="text-xs font-bold text-[#9f1d1d]">سبب الرفض المسجل:</p>
                  <p className="mt-1 text-sm text-ink">{detail.rejectionReason}</p>
                </div>
              )}

              {detail.imagesPrunedAt ? (
                <div className="flex items-start gap-2 rounded-2xl bg-sand/60 p-4 ring-1 ring-line">
                  <Lock className="mt-0.5 size-4 shrink-0 text-[#123a66]" />
                  <p className="text-xs leading-5 text-stone">
                    حُذفت صور الجواز والإقامة والسيلفي تلقائياً بتاريخ {when(detail.imagesPrunedAt)} بعد مرور 30 يوماً من الموافقة، مع الإبقاء على حالة التوثيق وتاريخ انتهاء الإقامة فقط.
                  </p>
                </div>
              ) : (
                <div className="grid gap-3 md:grid-cols-3">
                  {([
                    { title: "صفحة البيانات في الجواز", url: detail.passportImageUrl },
                    { title: "الإقامة النافذة أو الفيزا", url: detail.residencyImageUrl },
                    { title: "سيلفي مع جواز السفر", url: detail.selfieImageUrl },
                  ] as const).map((doc) => (
                    <figure key={doc.title} className="grid gap-2 rounded-2xl bg-sand/40 p-2.5 ring-1 ring-line">
                      <figcaption className="text-xs font-bold text-ink">{doc.title}</figcaption>
                      {doc.url && !signedExpired ? (
                        <button
                          type="button"
                          onClick={() => setZoomSrc({ url: doc.url, title: doc.title })}
                          className="group relative overflow-hidden rounded-xl bg-white ring-1 ring-line"
                        >
                          <img
                            src={doc.url}
                            alt={doc.title}
                            referrerPolicy="no-referrer"
                            className="h-48 w-full object-contain transition group-hover:scale-[1.02]"
                          />
                          <span className="absolute end-2 bottom-2 rounded-lg bg-[#10233d]/85 px-2 py-0.5 text-[10px] font-bold text-white">
                            تكبير
                          </span>
                        </button>
                      ) : (
                        <div className="grid h-48 place-items-center rounded-xl bg-white px-3 text-center text-xs text-stone ring-1 ring-line">
                          {signedExpired ? "انتهى الرابط المؤقت. اضغط «تحديث الروابط» لإعادة العرض." : "الصورة غير متوفرة."}
                        </div>
                      )}
                    </figure>
                  ))}
                </div>
              )}

              <div className="grid gap-2 border-t border-line pt-3">
                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={decideBusy}
                    onClick={() => void submitDecision("approved")}
                    className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl bg-[#146c36] text-sm font-bold text-white disabled:opacity-60"
                  >
                    <CheckCircle2 className="size-4" />
                    موافقة وتفعيل الحساب
                  </button>
                  <button
                    type="button"
                    disabled={decideBusy}
                    onClick={() => {
                      setRejectMode((v) => !v);
                      setError("");
                    }}
                    className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl bg-[#9f1d1d] text-sm font-bold text-white disabled:opacity-60"
                  >
                    <XCircle className="size-4" />
                    رفض
                  </button>
                </div>

                {rejectMode && (
                  <div className="grid gap-2 rounded-2xl bg-[#9f1d1d]/10 p-3 ring-1 ring-[#9f1d1d]/30">
                    <label className="grid gap-1 text-xs font-bold text-[#9f1d1d]">
                      سبب الرفض (إلزامي ليصل للمستخدم)
                      <textarea
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        rows={2}
                        placeholder="مثال: صورة الإقامة غير واضحة أو منتهية الصلاحية."
                        className="rounded-xl bg-white p-2.5 text-sm font-normal text-ink outline-none ring-1 ring-line"
                      />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={decideBusy || rejectReason.trim().length < 3}
                        onClick={() => void submitDecision("rejected")}
                        className="h-10 rounded-xl bg-[#9f1d1d] px-4 text-xs font-bold text-white disabled:opacity-50"
                      >
                        {decideBusy ? "جارٍ التنفيذ…" : "تأكيد الرفض وإرسال السبب"}
                      </button>
                      <button
                        type="button"
                        disabled={decideBusy}
                        onClick={() => {
                          setRejectMode(false);
                          setRejectReason("");
                        }}
                        className="h-10 rounded-xl bg-white px-4 text-xs font-bold text-ink ring-1 ring-line"
                      >
                        إلغاء
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {zoomSrc && (
        <div
          role="dialog"
          aria-modal="true"
          className="no-print fixed inset-0 z-50 grid place-items-center bg-black/80 p-4"
          onClick={() => setZoomSrc(null)}
        >
          <div
            className="relative max-h-[90dvh] w-full max-w-2xl overflow-hidden rounded-3xl bg-[#10233d] p-3 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <p className="flex items-center gap-1.5 text-sm font-bold">
                <ShieldCheck className="size-4 text-[#f0c014]" />
                {zoomSrc.title}
              </p>
              <button
                type="button"
                onClick={() => setZoomSrc(null)}
                className="grid size-8 place-items-center rounded-full bg-white/15 text-white"
                aria-label="إغلاق"
              >
                <X className="size-4" />
              </button>
            </div>
            <img
              src={zoomSrc.url}
              alt={zoomSrc.title}
              referrerPolicy="no-referrer"
              className="max-h-[78dvh] w-full rounded-2xl bg-black object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
