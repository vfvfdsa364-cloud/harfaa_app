import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Lock,
  Paperclip,
  Scale,
  Send,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import {
  CAPTAIN_DISPUTE_REASONS,
  CUSTOMER_DISPUTE_REASONS,
  DISPUTE_STATUS_META,
  type DisputeCaseView,
  type DisputeEvidenceKind,
} from "@/lib/harfaa-dispute-guard";
import {
  appendDisputeEvidence,
  getOrderDisputes,
  openDisputeCase,
  postDisputeMessage,
  respondDisputeSettlement,
  submitDisputeAppeal,
} from "@/lib/dispute-guard";
import { captainDeviceKey, deviceKey } from "@/lib/device-key";
import { iqd } from "@/lib/format";

const MAX_CLIENT_FILE_BYTES = 2 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

function readFileAsDataUrl(file: File): Promise<{ fileName: string; mimeType: string; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_MIME.has(file.type)) {
      reject(new Error("يُسمح بملفات JPG أو PNG أو WEBP أو PDF فقط."));
      return;
    }
    if (file.size > MAX_CLIENT_FILE_BYTES) {
      reject(new Error("حجم الملف يتجاوز 2 ميغابايت."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      resolve({
        fileName: file.name.slice(0, 120),
        mimeType: file.type,
        dataUrl: String(reader.result ?? ""),
      });
    };
    reader.onerror = () => reject(new Error("تعذر قراءة الملف المرفق."));
    reader.readAsDataURL(file);
  });
}

function formatWhen(ts: number) {
  if (!ts) return "";
  try {
    return new Intl.DateTimeFormat("ar-IQ", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(ts);
  } catch {
    return "";
  }
}

export function DisputeGuardPanel({
  orderId,
  role,
  phone,
  quotedAmount = 0,
  dark = false,
}: {
  orderId: string;
  role: "customer" | "captain";
  phone: string;
  quotedAmount?: number;
  dark?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cases, setCases] = useState<DisputeCaseView[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const reasons = role === "captain" ? CAPTAIN_DISPUTE_REASONS : CUSTOMER_DISPUTE_REASONS;
  const [reasonCode, setReasonCode] = useState<string>(reasons[0]?.code ?? "OTHER");
  const [details, setDetails] = useState("");
  const [attendanceFee, setAttendanceFee] = useState("");
  const [materialsCost, setMaterialsCost] = useState("");
  const [materialsApproved, setMaterialsApproved] = useState(false);
  const [extraAmount, setExtraAmount] = useState("");
  const [extraApproved, setExtraApproved] = useState(false);
  const [initAttachment, setInitAttachment] = useState<{
    fileName: string;
    mimeType: string;
    dataUrl: string;
  } | null>(null);

  const [evKind, setEvKind] = useState<DisputeEvidenceKind>("photo");
  const [evTitle, setEvTitle] = useState("");
  const [evDesc, setEvDesc] = useState("");
  const [evFile, setEvFile] = useState<{ fileName: string; mimeType: string; dataUrl: string } | null>(null);

  const [msgBody, setMsgBody] = useState("");
  const [settlementNote, setSettlementNote] = useState("");
  const [appealReason, setAppealReason] = useState("");

  const cleanPhone = phone.replace(/\s/g, "");
  const canQuery = Boolean(orderId && /^r[a-z0-9]{4,32}$/i.test(orderId) && /^07\d{9}$/.test(cleanPhone));

  async function keyForActor() {
    if (role === "captain") return captainDeviceKey(cleanPhone);
    return deviceKey("customer");
  }

  async function refresh() {
    if (!canQuery) return;
    setLoading(true);
    try {
      const key = await keyForActor();
      const rows = await getOrderDisputes({
        data: { orderId, role, phone: cleanPhone, deviceKey: key },
      });
      setCases(rows);
    } catch {
      // Quietly handle initial load if actor isn't registered on server yet
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, cleanPhone, role]);

  const activeCase = cases[0] ?? null;
  const buttonLabel = role === "customer" ? "الإبلاغ عن مشكلة" : "حماية حقوقي";

  async function handleOpenDispute() {
    setError("");
    setNotice("");
    if (details.trim().length < 6) {
      setError("يرجى كتابة تفاصيل واضحة للنزاع (٦ أحرف على الأقل).");
      return;
    }
    setBusy(true);
    try {
      const key = await keyForActor();
      const created = await openDisputeCase({
        data: {
          orderId,
          role,
          phone: cleanPhone,
          deviceKey: key,
          reasonCode,
          details: details.trim(),
          attendanceFee: Number(attendanceFee) || 0,
          materialsCost: Number(materialsCost) || 0,
          materialsApproved,
          extraAmount: Number(extraAmount) || 0,
          extraApproved,
          attachment: initAttachment
            ? {
                title: "مرفق البلاغ الأولي",
                kind: initAttachment.mimeType === "application/pdf" ? "document" : "photo",
                ...initAttachment,
              }
            : undefined,
        },
      });
      setCases((prev) => [created, ...prev.filter((item) => item.id !== created.id)]);
      setDetails("");
      setAttendanceFee("");
      setMaterialsCost("");
      setExtraAmount("");
      setInitAttachment(null);
      setNotice(`تم تسجيل القضية برقم ${created.caseNumber} وإشعار الإدارة.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر تسجيل البلاغ.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAttachEvidence(disputeId: string) {
    setError("");
    setNotice("");
    if (evTitle.trim().length < 2) {
      setError("اكتب عنواناً للدليل المرفق.");
      return;
    }
    setBusy(true);
    try {
      const key = await keyForActor();
      const updated = await appendDisputeEvidence({
        data: {
          disputeId,
          role,
          phone: cleanPhone,
          deviceKey: key,
          kind: evKind,
          title: evTitle.trim(),
          description: evDesc.trim(),
          fileName: evFile?.fileName,
          mimeType: evFile?.mimeType,
          dataUrl: evFile?.dataUrl,
        },
      });
      setCases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setEvTitle("");
      setEvDesc("");
      setEvFile(null);
      setNotice("تم حفظ الدليل وقفل تعديله لحماية الحقوق.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر إرفاق الدليل.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSendMessage(disputeId: string) {
    setError("");
    setNotice("");
    if (msgBody.trim().length < 2) {
      setError("اكتب رسالتك قبل الإرسال.");
      return;
    }
    setBusy(true);
    try {
      const key = await keyForActor();
      const updated = await postDisputeMessage({
        data: {
          disputeId,
          role,
          phone: cleanPhone,
          deviceKey: key,
          body: msgBody.trim(),
        },
      });
      setCases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setMsgBody("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر إرسال الرد.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSettlement(disputeId: string, accept: boolean) {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const key = await keyForActor();
      const updated = await respondDisputeSettlement({
        data: {
          disputeId,
          role,
          phone: cleanPhone,
          deviceKey: key,
          accept,
          note: settlementNote.trim(),
        },
      });
      setCases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setSettlementNote("");
      setNotice(
        accept
          ? "تم تسجيل موافقتك على التسوية الودية."
          : "تم رفض التسوية وتحويل القضية إلى مراجعة إدارة حرفة.",
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر تسجيل موقفك من التسوية.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAppeal(disputeId: string) {
    setError("");
    setNotice("");
    if (appealReason.trim().length < 6) {
      setError("اكتب سبب الاعتراض بوضوح (٦ أحرف على الأقل).");
      return;
    }
    setBusy(true);
    try {
      const key = await keyForActor();
      const updated = await submitDisputeAppeal({
        data: {
          disputeId,
          role,
          phone: cleanPhone,
          deviceKey: key,
          reason: appealReason.trim(),
        },
      });
      setCases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setAppealReason("");
      setNotice("تم تقديم الاعتراض بنجاح وسيُراجع من إدارة حرفة.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر تقديم الاعتراض.");
    } finally {
      setBusy(false);
    }
  }

  const activeMeta = activeCase
    ? DISPUTE_STATUS_META[activeCase.status] ?? DISPUTE_STATUS_META.NEW
    : null;

  return (
    <div className="mt-3 grid gap-2 text-start">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void refresh();
        }}
        className={
          dark
            ? "flex h-11 w-full items-center justify-between gap-2 rounded-xl bg-white/15 px-3 text-xs font-bold text-white ring-1 ring-white/30"
            : activeCase
              ? "flex h-11 w-full items-center justify-between gap-2 rounded-xl bg-[#fff4e5] px-3 text-xs font-bold text-[#10233d] ring-1 ring-[#d97706]/40"
              : "flex h-11 w-full items-center justify-between gap-2 rounded-xl bg-white px-3 text-xs font-bold text-[#9f1d1d] ring-1 ring-[#9f1d1d]/35"
        }
      >
        <span className="flex items-center gap-2">
          {role === "captain" ? <Scale className="size-4 shrink-0" /> : <ShieldAlert className="size-4 shrink-0" />}
          <span>{buttonLabel}</span>
          {activeCase && activeMeta ? (
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${activeMeta.tone}`}>
              {activeMeta.label}
            </span>
          ) : null}
        </span>
        {open ? <ChevronUp className="size-4 shrink-0" /> : <ChevronDown className="size-4 shrink-0" />}
      </button>

      {open && (
        <div className="grid gap-3 rounded-2xl bg-[#f7f4ee] p-3.5 text-[#1c1712] ring-1 ring-line">
          <div className="flex items-center justify-between gap-2 border-b border-line pb-2">
            <div className="flex items-center gap-2">
              <Scale className="size-4 text-[#10233d]" />
              <p className="text-xs font-extrabold text-[#10233d]">مركز حماية الحقوق والنزاعات — حرفة</p>
            </div>
            {loading && <span className="text-[11px] text-stone">جارٍ التحديث…</span>}
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl bg-[#fee2e2] px-3 py-2 text-xs font-bold text-[#9f1d1d]">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="flex items-start gap-2 rounded-xl bg-[#e8f7ee] px-3 py-2 text-xs font-bold text-[#146c36]">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {!activeCase ? (
            <div className="grid gap-2.5">
              <p className="text-xs leading-5 text-stone">
                {role === "customer"
                  ? "يُحفظ حقك وحق الكابتن بمراجعة موثقة ومرفقات محمية لا يطّلع على تفاصيلها غير المختصين."
                  : "سجّل مطالبتك المالية أو الاعتراض مع المرفقات لضمان حقك في الحضور أو المواد المصرح بها."}
              </p>

              <label className="grid gap-1 text-xs font-bold">
                سبب {role === "customer" ? "البلاغ" : "حماية الحقوق"}
                <select
                  value={reasonCode}
                  onChange={(e) => setReasonCode(e.target.value)}
                  className="h-11 rounded-xl bg-white px-3 text-xs font-semibold text-[#1c1712] ring-1 ring-line outline-none"
                >
                  {reasons.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>

              {role === "captain" && (
                <div className="grid gap-2 rounded-xl bg-white p-2.5 ring-1 ring-line">
                  <p className="text-[11px] font-extrabold text-[#10233d]">
                    تفاصيل المطالبة المالية (المبلغ المتفق عليه: {iqd(quotedAmount)})
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="grid gap-1 text-[11px] font-bold">
                      رسوم الحضور (د.ع)
                      <input
                        inputMode="numeric"
                        value={attendanceFee}
                        onChange={(e) => setAttendanceFee(e.target.value.replace(/\D/g, "").slice(0, 7))}
                        placeholder="مثلاً 10000"
                        className="h-10 rounded-lg bg-sand px-2.5 text-xs outline-none ring-1 ring-line"
                      />
                    </label>
                    <label className="grid gap-1 text-[11px] font-bold">
                      تكلفة المواد (د.ع)
                      <input
                        inputMode="numeric"
                        value={materialsCost}
                        onChange={(e) => setMaterialsCost(e.target.value.replace(/\D/g, "").slice(0, 7))}
                        placeholder="مثلاً 25000"
                        className="h-10 rounded-lg bg-sand px-2.5 text-xs outline-none ring-1 ring-line"
                      />
                    </label>
                  </div>
                  <label className="flex items-center gap-2 text-[11px] font-bold text-[#10233d]">
                    <input
                      type="checkbox"
                      checked={materialsApproved}
                      onChange={(e) => setMaterialsApproved(e.target.checked)}
                      className="size-4 accent-[#146c36]"
                    />
                    الزبون وافق مسبقاً على شراء هذه المواد
                  </label>
                  <div className="grid grid-cols-[1fr_auto] items-center gap-2">
                    <input
                      inputMode="numeric"
                      value={extraAmount}
                      onChange={(e) => setExtraAmount(e.target.value.replace(/\D/g, "").slice(0, 7))}
                      placeholder="أجور إضافية متفق عليها (اختياري)"
                      className="h-10 rounded-lg bg-sand px-2.5 text-xs outline-none ring-1 ring-line"
                    />
                    <label className="flex items-center gap-1.5 text-[11px] font-bold">
                      <input
                        type="checkbox"
                        checked={extraApproved}
                        onChange={(e) => setExtraApproved(e.target.checked)}
                        className="size-4 accent-[#146c36]"
                      />
                      بموافقة الزبون
                    </label>
                  </div>
                </div>
              )}

              <label className="grid gap-1 text-xs font-bold">
                تفاصيل المشكلة / الواقعة
                <textarea
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  placeholder="اشرح ما حدث بدقة مع المواعيد والمبالغ المتفق عليها..."
                  className="min-h-24 rounded-xl bg-white px-3 py-2 text-xs leading-5 text-[#1c1712] ring-1 ring-line outline-none"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl bg-white px-3 py-2.5 text-xs font-bold ring-1 ring-dashed ring-[#10233d]/35">
                <span className="flex items-center gap-2 truncate">
                  <Paperclip className="size-4 shrink-0 text-[#10233d]" />
                  <span className="truncate">
                    {initAttachment ? initAttachment.fileName : "إرفاق صورة أو فاتورة أو PDF (اختياري · 2MB كحد أقصى)"}
                  </span>
                </span>
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setError("");
                    void readFileAsDataUrl(f)
                      .then(setInitAttachment)
                      .catch((err) => setError(err instanceof Error ? err.message : "ملف غير مدعوم"));
                  }}
                />
              </label>

              <button
                type="button"
                disabled={busy || !canQuery}
                onClick={() => void handleOpenDispute()}
                className="h-11 rounded-xl bg-[#10233d] text-xs font-bold text-white disabled:opacity-50"
              >
                {busy ? "جارٍ فتح القضية…" : role === "customer" ? "إرسال البلاغ وحفظ الحقوق" : "تقديم طلب حماية الحقوق"}
              </button>
            </div>
          ) : (
            <div className="grid gap-3">
              {/* Case header & status */}
              <div className="rounded-xl bg-white p-3 ring-1 ring-line">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-[#10233d]" dir="ltr">
                    {activeCase.caseNumber}
                  </span>
                  <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${activeMeta?.tone ?? ""}`}>
                    {activeMeta?.label ?? activeCase.status}
                  </span>
                </div>
                <p className="mt-1.5 text-xs font-bold text-[#1c1712]">{activeCase.reasonLabel}</p>
                <p className="mt-1 text-xs leading-5 text-stone">{activeCase.summary}</p>
                <div className="mt-2 grid grid-cols-2 gap-1.5 border-t border-line pt-2 text-[11px]">
                  <p>قيمة الطلب: <strong>{iqd(activeCase.agreedQuote)}</strong></p>
                  <p>الدفع: <strong>{activeCase.paidOnline ? "إلكتروني" : "نقدي / مباشر"}</strong></p>
                  {activeCase.attendanceFee > 0 && (
                    <p>الحضور المطالب به: <strong>{iqd(activeCase.attendanceFee)}</strong></p>
                  )}
                  {activeCase.approvedMaterialsCost > 0 && (
                    <p>المواد المصرح بها: <strong>{iqd(activeCase.approvedMaterialsCost)}</strong></p>
                  )}
                </div>
              </div>

              {/* Settlement Proposal Box */}
              {(activeCase.status === "AMICABLE_SETTLEMENT" ||
                activeCase.status === "AWAITING_CUSTOMER" ||
                activeCase.status === "AWAITING_CAPTAIN") &&
                (activeCase.settlementProposalNote ||
                  activeCase.settlementCaptainAmount > 0 ||
                  activeCase.settlementCustomerRefund > 0) && (
                  <div className="grid gap-2 rounded-xl bg-[#fff8e7] p-3 ring-1 ring-[#d97706]/40">
                    <p className="text-xs font-extrabold text-[#8a5a00]">مقترح التسوية الودية</p>
                    {activeCase.settlementProposalNote && (
                      <p className="text-xs leading-5 text-[#1c1712]">{activeCase.settlementProposalNote}</p>
                    )}
                    <div className="grid grid-cols-2 gap-2 text-[11px] font-bold">
                      <p>مستحق الكابتن: {iqd(activeCase.settlementCaptainAmount)}</p>
                      <p>إرجاع للزبون: {iqd(activeCase.settlementCustomerRefund)}</p>
                    </div>
                    <p className="text-[11px] text-stone">
                      رد الزبون: {activeCase.customerSettlementReply === "accepted" ? "موافق" : activeCase.customerSettlementReply === "rejected" ? "مرفوض" : "قيد الانتظار"} ·{" "}
                      رد الكابتن: {activeCase.captainSettlementReply === "accepted" ? "موافق" : activeCase.captainSettlementReply === "rejected" ? "مرفوض" : "قيد الانتظار"}
                    </p>
                    <input
                      value={settlementNote}
                      onChange={(e) => setSettlementNote(e.target.value)}
                      placeholder="ملاحظة قصيرة مع قرارك (اختياري)"
                      className="h-10 rounded-lg bg-white px-2.5 text-xs ring-1 ring-line outline-none"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSettlement(activeCase.id, true)}
                        className="flex h-10 items-center justify-center gap-1 rounded-lg bg-[#146c36] text-xs font-bold text-white disabled:opacity-50"
                      >
                        <CheckCircle2 className="size-4" />
                        قبول التسوية
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSettlement(activeCase.id, false)}
                        className="flex h-10 items-center justify-center gap-1 rounded-lg bg-[#9f1d1d] text-xs font-bold text-white disabled:opacity-50"
                      >
                        <XCircle className="size-4" />
                        رفض وتصعيد
                      </button>
                    </div>
                  </div>
                )}

              {/* Decisions Box */}
              {activeCase.decisions.length > 0 && (
                <div className="grid gap-2 rounded-xl bg-[#eef6ff] p-3 ring-1 ring-[#123a66]/30">
                  <p className="text-xs font-extrabold text-[#123a66]">القرارات الصادرة</p>
                  {activeCase.decisions.map((dec) => (
                    <div key={dec.id} className="grid gap-1 border-b border-[#123a66]/15 pb-2 text-xs last:border-0 last:pb-0">
                      <p className="font-bold">{dec.reasoning}</p>
                      <p className="text-[11px] text-stone">
                        مستحق الكابتن: {iqd(dec.captainDue)} · رد للزبون: {iqd(dec.customerRefund)} · عمولة: {iqd(dec.harfaaCommission)}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {/* Locked Evidence List + Add Evidence */}
              <div className="grid gap-2 rounded-xl bg-white p-3 ring-1 ring-line">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-extrabold text-[#10233d]">الأدلة والمرفقات المحفوظة ({activeCase.evidence.length})</p>
                  <span className="flex items-center gap-1 text-[10px] font-bold text-[#146c36]">
                    <Lock className="size-3" />
                    محمية من التعديل
                  </span>
                </div>
                {activeCase.evidence.map((ev) => (
                  <div key={ev.id} className="rounded-lg bg-sand p-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold">{ev.title}</span>
                      <span className="text-[10px] text-stone">
                        {ev.submittedByRole === "captain" ? "الكابتن" : ev.submittedByRole === "owner" ? "الإدارة" : "الزبون"} · {formatWhen(ev.createdAt)}
                      </span>
                    </div>
                    {ev.description && <p className="mt-1 text-[11px] text-stone">{ev.description}</p>}
                    {ev.dataUrl && ev.mimeType.startsWith("image/") && (
                      <img src={ev.dataUrl} alt={ev.title} className="mt-2 max-h-48 w-full rounded-lg bg-white object-contain" />
                    )}
                    {ev.dataUrl && ev.mimeType === "application/pdf" && (
                      <a
                        href={ev.dataUrl}
                        download={ev.fileName || "evidence.pdf"}
                        className="mt-2 inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#10233d] ring-1 ring-line"
                      >
                        <FileText className="size-3.5" />
                        تنزيل {ev.fileName || "المستند"}
                      </a>
                    )}
                  </div>
                ))}

                {activeCase.status !== "CLOSED" && (
                  <div className="mt-1 grid gap-2 border-t border-line pt-2">
                    <p className="text-[11px] font-bold text-[#10233d]">إضافة دليل جديد موثق</p>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={evKind}
                        onChange={(e) => setEvKind(e.target.value as DisputeEvidenceKind)}
                        className="h-9 rounded-lg bg-sand px-2 text-xs ring-1 ring-line"
                      >
                        <option value="photo">صورة للعمل / الموقع</option>
                        <option value="invoice">فاتورة مواد</option>
                        <option value="agreement">اتفاق / محادثة</option>
                        <option value="document">مستند PDF</option>
                      </select>
                      <input
                        value={evTitle}
                        onChange={(e) => setEvTitle(e.target.value)}
                        placeholder="عنوان الدليل"
                        className="h-9 rounded-lg bg-sand px-2 text-xs ring-1 ring-line outline-none"
                      />
                    </div>
                    <input
                      value={evDesc}
                      onChange={(e) => setEvDesc(e.target.value)}
                      placeholder="وصف مختصر للدليل (اختياري)"
                      className="h-9 rounded-lg bg-sand px-2 text-xs ring-1 ring-line outline-none"
                    />
                    <div className="flex items-center gap-2">
                      <label className="flex h-9 flex-1 cursor-pointer items-center gap-1.5 rounded-lg bg-sand px-2.5 text-[11px] font-bold ring-1 ring-line">
                        <Paperclip className="size-3.5 shrink-0" />
                        <span className="truncate">{evFile ? evFile.fileName : "اختر صورة أو PDF"}</span>
                        <input
                          type="file"
                          accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            setError("");
                            void readFileAsDataUrl(f)
                              .then(setEvFile)
                              .catch((err) => setError(err instanceof Error ? err.message : "ملف غير مدعوم"));
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleAttachEvidence(activeCase.id)}
                        className="h-9 rounded-lg bg-[#10233d] px-3 text-xs font-bold text-white disabled:opacity-50"
                      >
                        حفظ الدليل
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Messages & Replies */}
              <div className="grid gap-2 rounded-xl bg-white p-3 ring-1 ring-line">
                <p className="text-xs font-extrabold text-[#10233d]">المراسلات والردود الرسمية</p>
                {activeCase.messages.length === 0 ? (
                  <p className="text-[11px] text-stone">لا توجد رسائل متبادلة بعد.</p>
                ) : (
                  <div className="grid max-h-48 gap-1.5 overflow-y-auto">
                    {activeCase.messages.map((m) => (
                      <div key={m.id} className="rounded-lg bg-sand px-2.5 py-2 text-xs">
                        <div className="flex items-center justify-between text-[10px] text-stone">
                          <span className="font-bold">
                            {m.senderRole === "owner" ? "إدارة حرفة" : m.senderRole === "captain" ? "الكابتن" : "الزبون"}
                          </span>
                          <span>{formatWhen(m.createdAt)}</span>
                        </div>
                        <p className="mt-1 leading-5">{m.body}</p>
                      </div>
                    ))}
                  </div>
                )}
                {activeCase.status !== "CLOSED" && (
                  <div className="grid grid-cols-[1fr_auto] gap-2 pt-1">
                    <input
                      value={msgBody}
                      onChange={(e) => setMsgBody(e.target.value)}
                      placeholder="أضف ردك أو توضيحك..."
                      className="h-10 rounded-lg bg-sand px-2.5 text-xs ring-1 ring-line outline-none"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSendMessage(activeCase.id)}
                      className="flex h-10 items-center justify-center gap-1 rounded-lg bg-[#123a66] px-3 text-xs font-bold text-white disabled:opacity-50"
                    >
                      <Send className="size-3.5" />
                      إرسال
                    </button>
                  </div>
                )}
              </div>

              {/* Appeal Section */}
              {["ADMIN_DECISION", "RESOLVED", "REJECTED"].includes(activeCase.status) && (
                <div className="grid gap-2 rounded-xl bg-white p-3 ring-1 ring-[#9f1d1d]/30">
                  <p className="text-xs font-extrabold text-[#9f1d1d]">الاعتراض على القرار (الاستئناف)</p>
                  <textarea
                    value={appealReason}
                    onChange={(e) => setAppealReason(e.target.value)}
                    placeholder="اذكر مبررات الاعتراض أو المستجدات..."
                    className="min-h-16 rounded-lg bg-sand px-2.5 py-2 text-xs ring-1 ring-line outline-none"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleAppeal(activeCase.id)}
                    className="h-10 rounded-lg bg-[#9f1d1d] text-xs font-bold text-white disabled:opacity-50"
                  >
                    تقديم اعتراض رسمي
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
