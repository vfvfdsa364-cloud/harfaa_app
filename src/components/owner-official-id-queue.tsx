import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Clock3,
  Eye,
  IdCard,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  X,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { formatGraceRemainingArabic } from "@/lib/official-id-guard";
import type { OwnerOfficialIdItem } from "@/lib/official-id-guard.server";
import { decideOwnerOfficialId, listOwnerOfficialIds } from "@/lib/official-id";
import { when } from "@/components/owner-desk";

type QueueFilter = "attention" | "submitted" | "blocked" | "team" | "all";

function phaseBadge(item: OwnerOfficialIdItem) {
  if (item.phase === "COMPLETED" && item.status === "approved") {
    return { label: "معتمد رسمياً ✓", cls: "bg-[#146c36] text-white" };
  }
  if (item.status === "submitted") {
    return { label: "مرفوع للمراجعة", cls: "bg-[#f0c014] text-[#10233d]" };
  }
  if (item.phase === "TEAM_ALLOWED") {
    return { label: "مسموح من فريق حرفة ✓", cls: "bg-[#123a66] text-white" };
  }
  if (item.phase === "CAPTAIN_ID_REQUIRED") {
    return { label: "كابتن — مطلوب الرقم الوطني", cls: "bg-[#9f1d1d] text-white" };
  }
  if (item.phase === "BLOCKED_EXPIRED") {
    return { label: "موقوف — مطلوب الرقم الوطني", cls: "bg-[#9f1d1d] text-white" };
  }
  if (item.phase === "FOREIGN_EXEMPT") {
    return { label: "إقامة أجنبية معتمدة", cls: "bg-[#146c36] text-white" };
  }
  return {
    label: `قيد المتابعة (${formatGraceRemainingArabic(item.remainingMs)})`,
    cls: "bg-[#fff4d4] text-[#5a3d00] ring-1 ring-[#c89612]/50",
  };
}

export function OwnerOfficialIdQueue({
  roleFilter,
}: {
  roleFilter?: "captain" | "customer";
}) {
  const [items, setItems] = useState<OwnerOfficialIdItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<QueueFilter>("attention");
  const [noteByPhone, setNoteByPhone] = useState<Record<string, string>>({});
  const [rejectingPhone, setRejectingPhone] = useState("");
  const [busyKey, setBusyKey] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [zoomSrc, setZoomSrc] = useState<{ url: string; phone: string; nid: string; code: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const rows = await listOwnerOfficialIds();
      setItems(rows);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر تحميل سجل الرقم الوطني.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(
    phone: string,
    action: "allow_team" | "revoke_team" | "approve" | "reject",
  ) {
    const note = (noteByPhone[phone] ?? "").trim();
    if (action === "reject" && note.length < 3) {
      setError("اكتب سبب الرفض (3 أحرف على الأقل) قبل التأكيد.");
      return;
    }
    setBusyKey(`${phone}:${action}`);
    setError("");
    setNotice("");
    try {
      await decideOwnerOfficialId({
        data: { phone, action, note },
      });
      setRejectingPhone("");
      setNotice(
        action === "allow_team"
          ? `تم السماح للحساب ${phone} بمتابعة الطلبات بأمر فريق حرفة.`
          : action === "revoke_team"
            ? `تم إلغاء الاستثناء عن ${phone}.`
            : action === "approve"
              ? `تمت الموافقة الرسمية على الرقم الوطني للحساب ${phone}.`
              : `تم رفض الرقم الوطني للحساب ${phone} وإبلاغ المستخدم.`,
      );
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر تنفيذ الإجراء.");
    } finally {
      setBusyKey("");
    }
  }

  const scoped = roleFilter ? items.filter((item) => item.role === roleFilter) : items;
  const counts = {
    attention: scoped.filter(
      (i) =>
        i.status === "submitted" ||
        i.phase === "CAPTAIN_ID_REQUIRED" ||
        i.phase === "BLOCKED_EXPIRED",
    ).length,
    submitted: scoped.filter((i) => i.status === "submitted").length,
    blocked: scoped.filter(
      (i) => i.phase === "BLOCKED_EXPIRED" || i.phase === "CAPTAIN_ID_REQUIRED",
    ).length,
    team: scoped.filter((i) => i.teamAllowed).length,
    all: scoped.length,
  };

  const visible = scoped.filter((item) => {
    if (filter === "submitted") return item.status === "submitted";
    if (filter === "blocked") {
      return item.phase === "BLOCKED_EXPIRED" || item.phase === "CAPTAIN_ID_REQUIRED";
    }
    if (filter === "team") return item.teamAllowed;
    if (filter === "attention") {
      return (
        item.status === "submitted" ||
        item.phase === "CAPTAIN_ID_REQUIRED" ||
        item.phase === "BLOCKED_EXPIRED"
      );
    }
    return true;
  });

  return (
    <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-[#10233d] text-[#f0c014]">
            <IdCard className="size-5" />
          </span>
          <div>
            <h2 className="text-sm font-bold">
              الرقم الوطني ورمز التعريف للكباتن فقط
            </h2>
            <p className="text-xs text-stone">
              خاص بالكباتن: يشترط إرفاق الرقم الوطني لفتح حساب الكابتن فوراً إلا إذا سمح فريق حرفة بذلك أو تجاهل الموافقة. لكل كابتن رمز تعريف خاص يظهر إلى جانب الرقم الوطني، وللزبائن رمز تعريف مستقل في جدول الزبائن.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void load()}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#10233d] px-3 text-xs font-bold text-white disabled:opacity-60"
        >
          <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>تحديث</span>
        </button>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {([
          ["attention", "تحتاج متابعة", counts.attention],
          ["submitted", "مرفوعة للمراجعة", counts.submitted],
          ["blocked", "بانتظار الرقم الوطني", counts.blocked],
          ["team", "سماح الفريق", counts.team],
          ["all", "الكل", counts.all],
        ] as Array<[QueueFilter, string, number]>).map(([key, label, cnt]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-xl px-2.5 text-xs font-bold ring-1 transition",
              filter === key
                ? "bg-[#123a66] text-white ring-[#123a66]"
                : "bg-sand/40 text-ink ring-line",
            )}
          >
            <span>{label}</span>
            <span className="rounded-full bg-black/15 px-1.5 py-0.5 text-[10px] tabular-nums">
              {cnt}
            </span>
          </button>
        ))}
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

      <div className="mt-3 grid gap-2.5">
        {loading && visible.length === 0 ? (
          <p className="py-4 text-center text-xs text-stone">جارٍ تحميل السجلات…</p>
        ) : visible.length === 0 ? (
          <p className="py-4 text-center text-xs text-stone">لا توجد حسابات مطابقة في هذه القائمة.</p>
        ) : (
          visible.map((item) => {
            const badge = phaseBadge(item);
            const noteVal = noteByPhone[item.phone] ?? "";
            const isRejectOpen = rejectingPhone === item.phone;
            return (
              <article
                key={item.phone}
                className={cn(
                  "rounded-2xl p-3 ring-1",
                  item.blocked
                    ? "bg-[#fff4f2] ring-[#9f1d1d]/40"
                    : "bg-sand/40 ring-line",
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-ink">{item.name}</span>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-ink ring-1 ring-line">
                        {item.role === "captain" ? "كابتن" : "زبون"}
                      </span>
                      <span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-bold", badge.cls)}>
                        {badge.label}
                      </span>
                    </div>
                    <p dir="ltr" className="mt-1 text-xs font-bold text-[#123a66] tabular-nums">
                      {item.phone}
                    </p>
                    <p className="mt-0.5 text-[11px] text-stone">
                      التسجيل: {when(item.registeredAt)} · انتهاء المهلة: {when(item.deadlineAt)}
                    </p>
                  </div>

                  {item.imageSignedUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setZoomSrc({
                          url: item.imageSignedUrl,
                          phone: item.phone,
                          nid: item.nationalIdDecrypted || item.nationalIdMasked,
                          code: item.harfaaCode,
                        })
                      }
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#10233d] px-3 text-xs font-bold text-[#f0c014]"
                    >
                      <Eye className="size-3.5" />
                      <span>عرض البطاقة (٥ د)</span>
                    </button>
                  )}
                </div>

                <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                  <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[#10233d]/5 px-3 py-2 text-xs ring-1 ring-[#123a66]/20">
                    <span className="font-bold text-[#123a66]">رمز التعريف:</span>
                    <span dir="ltr" className="font-mono font-extrabold tracking-wider text-[#10233d]">
                      {item.harfaaCode || "—"}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs ring-1 ring-line">
                    <span className="font-bold text-stone">الرقم الوطني:</span>
                    <span dir="ltr" className="font-mono font-extrabold text-ink">
                      {item.nationalIdDecrypted || item.nationalIdMasked || "غير مرفق بعد"}
                    </span>
                    {item.submittedAt > 0 && (
                      <span className="text-[11px] text-stone">· رُفع {when(item.submittedAt)}</span>
                    )}
                  </div>
                </div>

                {item.teamAllowed && item.teamAllowedNote && (
                  <p className="mt-2 rounded-xl bg-[#123a66]/10 px-3 py-1.5 text-xs font-semibold text-[#123a66]">
                    ملاحظة السماح: {item.teamAllowedNote}
                  </p>
                )}

                {item.rejectionReason && (
                  <p className="mt-2 rounded-xl bg-[#9f1d1d]/10 px-3 py-1.5 text-xs font-semibold text-[#9f1d1d]">
                    سبب الرفض السابق: {item.rejectionReason}
                  </p>
                )}

                <div className="mt-2.5 grid gap-2">
                  <input
                    value={noteVal}
                    onChange={(e) =>
                      setNoteByPhone((prev) => ({ ...prev, [item.phone]: e.target.value.slice(0, 200) }))
                    }
                    placeholder="ملاحظة سماح فريق حرفة أو سبب الرفض..."
                    className="h-9 rounded-xl bg-white px-3 text-xs outline-none ring-1 ring-line focus:ring-[#123a66]"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {!item.teamAllowed ? (
                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => void act(item.phone, "allow_team")}
                        className="inline-flex h-9 items-center gap-1 rounded-xl bg-[#123a66] px-3 text-xs font-bold text-white disabled:opacity-50"
                      >
                        <UserCheck className="size-3.5" />
                        <span>
                          {busyKey === `${item.phone}:allow_team`
                            ? "جارٍ التنفيذ…"
                            : item.role === "captain"
                              ? "سماح فريق حرفة / تجاهل الموافقة وفتح الحساب"
                              : "سماح فريق حرفة (تجاوز ٣ أيام)"}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => void act(item.phone, "revoke_team")}
                        className="inline-flex h-9 items-center gap-1 rounded-xl bg-white px-3 text-xs font-bold text-[#9f1d1d] ring-1 ring-[#9f1d1d]/40 disabled:opacity-50"
                      >
                        <ShieldAlert className="size-3.5" />
                        <span>{busyKey === `${item.phone}:revoke_team` ? "جارٍ التنفيذ…" : "إلغاء سماح الفريق"}</span>
                      </button>
                    )}

                    {(item.status === "submitted" || item.hasImage) && item.status !== "approved" && (
                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => void act(item.phone, "approve")}
                        className="inline-flex h-9 items-center gap-1 rounded-xl bg-[#146c36] px-3 text-xs font-bold text-white disabled:opacity-50"
                      >
                        <CheckCircle2 className="size-3.5" />
                        <span>{busyKey === `${item.phone}:approve` ? "جارٍ الحفظ…" : "اعتماد البطاقة"}</span>
                      </button>
                    )}

                    {(item.status === "submitted" || item.hasImage || item.status === "approved") && (
                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() =>
                          setRejectingPhone((cur) => (cur === item.phone ? "" : item.phone))
                        }
                        className="inline-flex h-9 items-center gap-1 rounded-xl bg-[#9f1d1d]/10 px-3 text-xs font-bold text-[#9f1d1d] ring-1 ring-[#9f1d1d]/30 disabled:opacity-50"
                      >
                        <XCircle className="size-3.5" />
                        <span>رفض</span>
                      </button>
                    )}
                  </div>

                  {isRejectOpen && (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[#9f1d1d]/10 p-2 ring-1 ring-[#9f1d1d]/30">
                      <span className="text-[11px] font-bold text-[#9f1d1d]">
                        تأكيد الرفض بالملاحظة أعلاه؟
                      </span>
                      <button
                        type="button"
                        disabled={Boolean(busyKey) || noteVal.trim().length < 3}
                        onClick={() => void act(item.phone, "reject")}
                        className="h-8 rounded-lg bg-[#9f1d1d] px-3 text-xs font-bold text-white disabled:opacity-50"
                      >
                        تأكيد الرفض
                      </button>
                      <button
                        type="button"
                        onClick={() => setRejectingPhone("")}
                        className="h-8 rounded-lg bg-white px-3 text-xs font-bold text-ink ring-1 ring-line"
                      >
                        تراجع
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>

      {zoomSrc && (
        <div
          role="dialog"
          aria-modal="true"
          className="no-print fixed inset-0 z-50 grid place-items-center bg-black/80 p-4"
          onClick={() => setZoomSrc(null)}
        >
          <div
            className="relative max-h-[90dvh] w-full max-w-xl overflow-hidden rounded-3xl bg-[#10233d] p-3 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-[#f0c014]" />
                <span className="text-sm font-bold" dir="ltr">{zoomSrc.phone}</span>
                {zoomSrc.code && (
                  <span className="rounded-lg bg-[#146c36] px-2 py-0.5 font-mono text-xs font-bold text-white" dir="ltr">
                    {zoomSrc.code}
                  </span>
                )}
                {zoomSrc.nid && (
                  <span className="rounded-lg bg-white/10 px-2 py-0.5 font-mono text-xs text-[#f0c014]" dir="ltr">
                    {zoomSrc.nid}
                  </span>
                )}
                <span className="inline-flex items-center gap-1 text-[11px] text-white/75">
                  <Clock3 className="size-3" /> رابط ٥ دقائق
                </span>
              </div>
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
              alt="صورة البطاقة الوطنية"
              referrerPolicy="no-referrer"
              className="max-h-[75dvh] w-full rounded-2xl bg-black object-contain"
            />
          </div>
        </div>
      )}
    </section>
  );
}
