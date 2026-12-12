import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileDown,
  FileSpreadsheet,
  FileText,
  Lock,
  RefreshCw,
  Scale,
  Settings,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  calculateDisputeEntitlements,
  DISPUTE_STATUS_META,
  TERMINAL_DISPUTE_STATUSES,
  type DisputeCaseView,
  type DisputeStatus,
} from "@/lib/harfaa-dispute-guard";
import {
  ownerIssueDisputeDecision,
  ownerSaveDisputePolicy,
  ownerUpdateDisputeStage,
  readOwnerDisputeCenter,
} from "@/lib/dispute-guard";
import { downloadDisputeExcel, downloadDisputePdf } from "@/lib/dispute-report-export";
import { iqd } from "@/lib/format";
import { cityName, num, tradeName, when } from "@/components/owner-desk";

type CenterData = Awaited<ReturnType<typeof readOwnerDisputeCenter>>;

const SECTIONS = [
  { key: "stats", title: "١. لوحة إحصائيات النزاعات" },
  { key: "new", title: "٢. النزاعات الجديدة" },
  { key: "review", title: "٣. النزاعات قيد المراجعة" },
  { key: "await_customer", title: "٤. النزاعات التي تنتظر رد الزبون" },
  { key: "await_captain", title: "٥. النزاعات التي تنتظر رد الكابتن" },
  { key: "settlement", title: "٦. النزاعات التي تنتظر التسوية" },
  { key: "resolved", title: "٧. النزاعات المحسومة" },
  { key: "decisions", title: "٨. سجل القرارات السابقة" },
  { key: "policy", title: "٩. إعدادات سياسة حماية الحقوق" },
] as const;

type SectionKey = (typeof SECTIONS)[number]["key"];

export function OwnerDisputesGuard() {
  const [data, setData] = useState<CenterData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [activeSection, setActiveSection] = useState<SectionKey>("stats");
  const [selectedId, setSelectedId] = useState("");
  const [exporting, setExporting] = useState<"" | "pdf" | "excel">("");

  // Decision / stage form state for selected case
  const [stageNote, setStageNote] = useState("");
  const [propNote, setPropNote] = useState("");
  const [propCaptainAmt, setPropCaptainAmt] = useState("0");
  const [propCustomerRef, setPropCustomerRef] = useState("0");
  const [propCommAmt, setPropCommAmt] = useState("0");

  const [decReasoning, setDecReasoning] = useState("");
  const [decAttendance, setDecAttendance] = useState("0");
  const [decMaterials, setDecMaterials] = useState("0");
  const [decMaterialsOk, setDecMaterialsOk] = useState(false);
  const [decCompletedWork, setDecCompletedWork] = useState("0");
  const [decDefect, setDecDefect] = useState("0");
  const [decExtra, setDecExtra] = useState("0");
  const [decExtraOk, setDecExtraOk] = useState(false);
  const [decAdminNote, setDecAdminNote] = useState("");

  // Policy form state
  const [polBlockClosure, setPolBlockClosure] = useState(true);
  const [polDupOnlyAfterClosed, setPolDupOnlyAfterClosed] = useState(true);
  const [polRequireEvidence, setPolRequireEvidence] = useState(true);
  const [polRequireOwnerPayout, setPolRequireOwnerPayout] = useState(true);
  const [polEscalateHours, setPolEscalateHours] = useState(24);

  async function loadCenter() {
    setLoading(true);
    setError("");
    try {
      const res = await readOwnerDisputeCenter({ data: {} });
      setData(res);
      setPolBlockClosure(res.policy.blockOrderClosureOnOpenDispute);
      setPolDupOnlyAfterClosed(res.policy.allowDuplicateOnlyAfterClosed);
      setPolRequireEvidence(res.policy.requireEvidenceForCompensation);
      setPolRequireOwnerPayout(res.policy.requireOwnerApprovalForPayout);
      setPolEscalateHours(res.policy.autoEscalateHours);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر تحميل مركز حماية الحقوق والنزاعات.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadCenter();
  }, []);

  const selectedCase = useMemo(
    () => data?.cases.find((c) => c.id === selectedId) ?? null,
    [data, selectedId],
  );

  function selectCase(c: DisputeCaseView) {
    setSelectedId(c.id);
    setStageNote("");
    setPropNote(c.settlementProposalNote || "");
    setPropCaptainAmt(String(c.settlementCaptainAmount || 0));
    setPropCustomerRef(String(c.settlementCustomerRefund || 0));
    setPropCommAmt(String(c.settlementCommissionAmount || 0));
    setDecAttendance(String(c.attendanceFee || 0));
    setDecMaterials(String(c.approvedMaterialsCost || 0));
    setDecMaterialsOk(c.materialsApprovedByCustomer);
    setDecCompletedWork(String(c.completedWorkValue || c.agreedQuote || 0));
    setDecDefect(String(c.provenDefectValue || 0));
    setDecExtra(String(c.claimedExtraAmount || 0));
    setDecExtraOk(c.extraApprovedByCustomer);
    setDecAdminNote(c.adminNote || "");
    setDecReasoning("");
  }

  const previewEntitlement = useMemo(() => {
    if (!selectedCase || !data) return null;
    return calculateDisputeEntitlements({
      agreedQuote: selectedCase.agreedQuote,
      attendanceFee: Number(decAttendance) || 0,
      requestedMaterialsCost: Number(decMaterials) || 0,
      materialsApprovedByCustomer: decMaterialsOk,
      completedWorkValue: Number(decCompletedWork) || 0,
      provenDefectValue: Number(decDefect) || 0,
      requestedExtraAmount: Number(decExtra) || 0,
      extraApprovedByCustomer: decExtraOk,
      paidOnline: selectedCase.paidOnline,
      paidOnlineAmount: selectedCase.paidOnlineAmount,
      hasEvidence: selectedCase.evidence.length > 0,
      requireEvidenceForCompensation: data.policy.requireEvidenceForCompensation,
      captainArrived:
        ["arrived", "work", "pay"].includes(selectedCase.orderStageSnapshot) ||
        selectedCase.reasonCode === "CANCELLED_AFTER_ARRIVAL",
      customerCancelledAfterArrival: selectedCase.reasonCode === "CANCELLED_AFTER_ARRIVAL",
      decisionOutcome: "SETTLE",
    });
  }, [
    selectedCase,
    data,
    decAttendance,
    decMaterials,
    decMaterialsOk,
    decCompletedWork,
    decDefect,
    decExtra,
    decExtraOk,
  ]);

  async function updateStage(status: DisputeStatus, includeSettlement = false) {
    if (!selectedCase) return;
    setBusy(true);
    setError("");
    setToast("");
    try {
      await ownerUpdateDisputeStage({
        data: {
          disputeId: selectedCase.id,
          status,
          note: stageNote.trim(),
          ...(includeSettlement
            ? {
                settlementProposalNote: propNote.trim(),
                settlementCaptainAmount: Number(propCaptainAmt) || 0,
                settlementCustomerRefund: Number(propCustomerRef) || 0,
                settlementCommissionAmount: Number(propCommAmt) || 0,
              }
            : {}),
        },
      });
      await loadCenter();
      setToast(`تم تحديث حالة القضية ${selectedCase.caseNumber}.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر تحديث الحالة.");
    } finally {
      setBusy(false);
    }
  }

  async function issueDecision(outcome: "RESOLVED" | "REJECTED") {
    if (!selectedCase) return;
    if (decReasoning.trim().length < 5) {
      setError("اكتب سبب القرار الإداري قبل الاعتماد (٥ أحرف على الأقل).");
      return;
    }
    setBusy(true);
    setError("");
    setToast("");
    try {
      const res = await ownerIssueDisputeDecision({
        data: {
          disputeId: selectedCase.id,
          outcome,
          reasoning: decReasoning.trim(),
          attendanceFee: Number(decAttendance) || 0,
          approvedMaterialsCost: Number(decMaterials) || 0,
          materialsApprovedByCustomer: decMaterialsOk,
          completedWorkValue: Number(decCompletedWork) || 0,
          provenDefectValue: Number(decDefect) || 0,
          extraAmount: Number(decExtra) || 0,
          extraApprovedByCustomer: decExtraOk,
          adminNote: decAdminNote.trim(),
        },
      });
      await loadCenter();
      setToast(
        res.warnings.length > 0
          ? `صدر القرار مع تنبيه: ${res.warnings[0]}`
          : `تم إصدار القرار المسبب للقضية ${selectedCase.caseNumber}.`,
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر إصدار القرار.");
    } finally {
      setBusy(false);
    }
  }

  async function savePolicy() {
    setBusy(true);
    setError("");
    setToast("");
    try {
      await ownerSaveDisputePolicy({
        data: {
          blockOrderClosureOnOpenDispute: polBlockClosure,
          allowDuplicateOnlyAfterClosed: polDupOnlyAfterClosed,
          requireEvidenceForCompensation: polRequireEvidence,
          autoEscalateHours: Number(polEscalateHours) || 24,
          requireOwnerApprovalForPayout: polRequireOwnerPayout,
        },
      });
      await loadCenter();
      setToast("تم حفظ إعدادات سياسة حماية الحقوق بنجاح.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر حفظ السياسة.");
    } finally {
      setBusy(false);
    }
  }

  function exportReport(format: "pdf" | "excel") {
    if (!data || exporting) return;
    setError("");
    setToast("");
    setExporting(format);
    try {
      const fileName =
        format === "pdf"
          ? downloadDisputePdf(data)
          : downloadDisputeExcel(data);
      setToast(
        format === "pdf"
          ? `تم تصدير التقرير الشامل للنزاعات بصيغة PDF (${fileName}).`
          : `تم تصدير التقرير الشامل للنزاعات بصيغة Excel (${fileName}).`,
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "تعذر تصدير تقرير النزاعات.",
      );
    } finally {
      setExporting("");
    }
  }

  const buckets = useMemo(() => {
    const cases = data?.cases ?? [];
    return {
      new: cases.filter((c) => c.status === "NEW" || c.status === "EVIDENCE_PENDING"),
      review: cases.filter((c) => c.status === "UNDER_REVIEW" || c.status === "APPEALED"),
      await_customer: cases.filter((c) => c.status === "AWAITING_CUSTOMER"),
      await_captain: cases.filter((c) => c.status === "AWAITING_CAPTAIN"),
      settlement: cases.filter((c) => c.status === "AMICABLE_SETTLEMENT"),
      resolved: cases.filter((c) => TERMINAL_DISPUTE_STATUSES.has(c.status)),
    };
  }, [data]);

  const bucketCount = (key: SectionKey) => {
    if (key === "new") return buckets.new.length;
    if (key === "review") return buckets.review.length;
    if (key === "await_customer") return buckets.await_customer.length;
    if (key === "await_captain") return buckets.await_captain.length;
    if (key === "settlement") return buckets.settlement.length;
    if (key === "resolved") return buckets.resolved.length;
    if (key === "decisions") return data?.decisionsHistory.length ?? 0;
    return 0;
  };

  function renderCaseList(list: DisputeCaseView[], emptyText: string) {
    if (list.length === 0) {
      return <p className="rounded-2xl bg-sand/5 px-4 py-6 text-center text-xs font-bold text-stone">{emptyText}</p>;
    }
    return (
      <div className="grid gap-2">
        {list.map((c) => {
          const meta = DISPUTE_STATUS_META[c.status] ?? DISPUTE_STATUS_META.NEW;
          const active = selectedId === c.id;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => selectCase(c)}
              className={`grid gap-1.5 rounded-2xl p-3 text-start transition ring-1 ${
                active ? "bg-[#fff8e7] ring-2 ring-[#10233d]" : "bg-white ring-line hover:bg-sand/5"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span dir="ltr" className="text-xs font-extrabold text-[#10233d]">
                    {c.caseNumber}
                  </span>
                  <span className="rounded-full bg-[#10233d]/10 px-2 py-0.5 text-[10px] font-bold text-[#10233d]">
                    {c.openedBy === "captain" ? "من الكابتن" : "من الزبون"}
                  </span>
                </div>
                <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${meta.tone}`}>
                  {meta.label}
                </span>
              </div>
              <p className="text-xs font-bold text-ink">{c.reasonLabel}</p>
              <p className="line-clamp-2 text-[11px] leading-5 text-stone">{c.summary}</p>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone">
                <span>
                  {tradeName(c.tradeId)} · {cityName(c.cityId)} · {iqd(c.agreedQuote)}
                </span>
                <span>{when(c.updatedAt)}</span>
              </div>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="grid gap-3">
      {/* Header */}
      <section className="rounded-3xl bg-[#10233d] p-4 text-white ring-1 ring-white/10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-2xl bg-[#f0c014] text-[#1c1712]">
              <Scale className="size-6" />
            </span>
            <div>
              <h2 className="text-base font-extrabold">مركز حماية الحقوق والنزاعات</h2>
              <p className="text-xs text-white/75">HARFAA_DISPUTE_GUARD · حماية مزدوجة للزبائن والكباتن والمنصة</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading || !data || Boolean(exporting)}
              onClick={() => exportReport("pdf")}
              className="flex h-10 items-center gap-1.5 rounded-xl bg-[#f0c014] px-3 text-xs font-extrabold text-[#1c1712] disabled:opacity-50"
            >
              <FileDown className="size-4" />
              {exporting === "pdf" ? "جارٍ التصدير…" : "تصدير تقرير PDF"}
            </button>
            <button
              type="button"
              disabled={loading || !data || Boolean(exporting)}
              onClick={() => exportReport("excel")}
              className="flex h-10 items-center gap-1.5 rounded-xl bg-[#146c36] px-3 text-xs font-extrabold text-white disabled:opacity-50"
            >
              <FileSpreadsheet className="size-4" />
              {exporting === "excel" ? "جارٍ التصدير…" : "تصدير تقرير Excel"}
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadCenter()}
              className="flex h-10 items-center gap-1.5 rounded-xl bg-white/15 px-3 text-xs font-bold text-white disabled:opacity-50"
            >
              <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
              تحديث
            </button>
          </div>
        </div>

        {/* 9 Required Section Switchers */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {SECTIONS.map((sec) => {
            const count = bucketCount(sec.key);
            const active = activeSection === sec.key;
            return (
              <button
                key={sec.key}
                type="button"
                onClick={() => setActiveSection(sec.key)}
                className={`flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-[11px] font-bold transition ${
                  active ? "bg-[#f0c014] text-[#1c1712]" : "bg-white/10 text-white hover:bg-white/20"
                }`}
              >
                <span>{sec.title}</span>
                {count > 0 && (
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${active ? "bg-[#10233d] text-white" : "bg-white/20 text-white"}`}>
                    {num(count)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {error && (
        <div className="flex items-center gap-2 rounded-2xl bg-[#9f1d1d] px-4 py-3 text-xs font-bold text-white">
          <AlertTriangle className="size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {toast && (
        <div className="flex items-center gap-2 rounded-2xl bg-[#146c36] px-4 py-3 text-xs font-bold text-white">
          <CheckCircle2 className="size-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {data && (
        <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
          <h3 className="mb-3 text-sm font-extrabold text-[#10233d]">
            {SECTIONS.find((s) => s.key === activeSection)?.title}
          </h3>

          {activeSection === "stats" && (
            <div className="grid gap-3">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-2xl bg-sand/10 p-3">
                  <p className="text-[11px] text-stone">إجمالي النزاعات</p>
                  <p className="mt-1 text-lg font-extrabold">{num(data.stats.total)}</p>
                </div>
                <div className="rounded-2xl bg-[#fff8e7] p-3">
                  <p className="text-[11px] text-[#8a5a00]">النزاعات الجديدة</p>
                  <p className="mt-1 text-lg font-extrabold text-[#8a5a00]">{num(data.stats.newCount)}</p>
                </div>
                <div className="rounded-2xl bg-[#eef6ff] p-3">
                  <p className="text-[11px] text-[#123a66]">قيد المراجعة والاعتراض</p>
                  <p className="mt-1 text-lg font-extrabold text-[#123a66]">{num(data.stats.underReviewCount)}</p>
                </div>
                <div className="rounded-2xl bg-[#e8f7ee] p-3">
                  <p className="text-[11px] text-[#146c36]">النزاعات المحسومة</p>
                  <p className="mt-1 text-lg font-extrabold text-[#146c36]">{num(data.stats.resolvedCount)}</p>
                </div>
                <div className="rounded-2xl bg-sand/10 p-3">
                  <p className="text-[11px] text-stone">بانتظار رد الزبون</p>
                  <p className="mt-1 text-base font-extrabold">{num(data.stats.awaitingCustomerCount)}</p>
                </div>
                <div className="rounded-2xl bg-sand/10 p-3">
                  <p className="text-[11px] text-stone">بانتظار رد الكابتن</p>
                  <p className="mt-1 text-base font-extrabold">{num(data.stats.awaitingCaptainCount)}</p>
                </div>
                <div className="rounded-2xl bg-sand/10 p-3">
                  <p className="text-[11px] text-stone">تعويضات الكباتن المعتمدة</p>
                  <p className="mt-1 text-base font-extrabold">{iqd(data.stats.totalCaptainComp)}</p>
                </div>
                <div className="rounded-2xl bg-sand/10 p-3">
                  <p className="text-[11px] text-stone">استردادات الزبائن المعتمدة</p>
                  <p className="mt-1 text-base font-extrabold">{iqd(data.stats.totalCustomerRefunds)}</p>
                </div>
              </div>
              <div>
                <p className="mb-2 text-xs font-bold text-stone">أحدث القضايا المفتوحة</p>
                {renderCaseList(data.cases.slice(0, 8), "لا توجد نزاعات مسجلة حتى الآن.")}
              </div>
            </div>
          )}

          {activeSection === "new" && renderCaseList(buckets.new, "لا توجد نزاعات جديدة.")}
          {activeSection === "review" && renderCaseList(buckets.review, "لا توجد نزاعات قيد المراجعة حالياً.")}
          {activeSection === "await_customer" && renderCaseList(buckets.await_customer, "لا توجد نزاعات بانتظار رد الزبون.")}
          {activeSection === "await_captain" && renderCaseList(buckets.await_captain, "لا توجد نزاعات بانتظار رد الكابتن.")}
          {activeSection === "settlement" && renderCaseList(buckets.settlement, "لا توجد نزاعات بانتظار التسوية الودية.")}
          {activeSection === "resolved" && renderCaseList(buckets.resolved, "لا توجد نزاعات محسومة بعد.")}

          {activeSection === "decisions" && (
            <div className="grid gap-3">
              {data.decisionsHistory.length === 0 ? (
                <p className="rounded-2xl bg-sand/5 px-4 py-6 text-center text-xs font-bold text-stone">
                  لم تصدر قرارات بعد.
                </p>
              ) : (
                data.decisionsHistory.map((d) => (
                  <article key={d.id} className="grid gap-1 rounded-2xl bg-white p-3 text-xs ring-1 ring-line">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span dir="ltr" className="font-extrabold text-[#10233d]">{d.caseNumber}</span>
                      <span className="rounded-full bg-[#10233d] px-2.5 py-0.5 text-[10px] font-bold text-white">
                        {d.decisionType} · {d.executionMode}
                      </span>
                    </div>
                    <p className="font-bold">{d.reasoning}</p>
                    <p className="text-[11px] text-stone">
                      للكابتن: {iqd(d.captainDue)} · للزبون: {iqd(d.customerRefund)} · عمولة: {iqd(d.harfaaCommission)} · {when(d.createdAt)}
                    </p>
                  </article>
                ))
              )}

              <div className="mt-2 border-t border-line pt-3">
                <p className="mb-2 text-xs font-extrabold text-[#10233d]">سجل التدقيق الأمني والعمليات (Audit Log)</p>
                <div className="grid max-h-60 gap-1.5 overflow-y-auto">
                  {data.auditTrail.map((a) => (
                    <div key={a.id} className="flex items-center justify-between gap-2 rounded-xl bg-sand/5 px-3 py-2 text-[11px]">
                      <span>
                        <strong dir="ltr">{a.caseNumber}</strong> · {a.action} ({a.actorRole}) — {a.details}
                      </span>
                      <span className="shrink-0 text-stone">{when(a.createdAt)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeSection === "policy" && (
            <div className="grid gap-3">
              <div className="flex items-center gap-2 text-xs text-stone">
                <Settings className="size-4 text-[#10233d]" />
                <span>تُطبَّق هذه الضوابط فورياً على فتح النزاعات، إغلاق الطلبات، والتعويضات المالية.</span>
              </div>
              <label className="flex items-center justify-between gap-3 rounded-2xl bg-white p-3 text-xs font-bold ring-1 ring-line">
                <span>منع الإغلاق النهائي للطلب عند وجود نزاع مفتوح</span>
                <input
                  type="checkbox"
                  checked={polBlockClosure}
                  onChange={(e) => setPolBlockClosure(e.target.checked)}
                  className="size-5 accent-[#146c36]"
                />
              </label>
              <label className="flex items-center justify-between gap-3 rounded-2xl bg-white p-3 text-xs font-bold ring-1 ring-line">
                <span>منع تكرار النزاع على نفس الطلب إلا بعد إغلاق السابق</span>
                <input
                  type="checkbox"
                  checked={polDupOnlyAfterClosed}
                  onChange={(e) => setPolDupOnlyAfterClosed(e.target.checked)}
                  className="size-5 accent-[#146c36]"
                />
              </label>
              <label className="flex items-center justify-between gap-3 rounded-2xl bg-white p-3 text-xs font-bold ring-1 ring-line">
                <span>اشتراط دليل موثق لصرف تعويض المواد أو خصم العيب</span>
                <input
                  type="checkbox"
                  checked={polRequireEvidence}
                  onChange={(e) => setPolRequireEvidence(e.target.checked)}
                  className="size-5 accent-[#146c36]"
                />
              </label>
              <label className="flex items-center justify-between gap-3 rounded-2xl bg-white p-3 text-xs font-bold ring-1 ring-line">
                <span>منع الصرف التلقائي دون قرار إداري معتمد من المالك</span>
                <input
                  type="checkbox"
                  checked={polRequireOwnerPayout}
                  onChange={(e) => setPolRequireOwnerPayout(e.target.checked)}
                  className="size-5 accent-[#146c36]"
                />
              </label>
              <label className="grid gap-1 rounded-2xl bg-white p-3 text-xs font-bold ring-1 ring-line">
                مهلة التصعيد التلقائي عند عدم الرد (بالساعات)
                <input
                  type="number"
                  min={1}
                  max={168}
                  value={polEscalateHours}
                  onChange={(e) => setPolEscalateHours(Number(e.target.value) || 24)}
                  className="h-10 rounded-xl bg-sand px-3 text-sm outline-none ring-1 ring-line"
                />
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={() => void savePolicy()}
                className="h-11 rounded-2xl bg-[#10233d] text-xs font-bold text-white disabled:opacity-50"
              >
                {busy ? "جارٍ الحفظ…" : "حفظ إعدادات السياسة"}
              </button>
            </div>
          )}
        </section>
      )}

      {/* Selected Case Workbench */}
      {selectedCase && (
        <section className="grid gap-3 rounded-3xl bg-paper p-4 text-ink ring-2 ring-[#10233d]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
            <div>
              <p className="text-xs font-bold text-[#8a5a00]">ملف القضية الكامل (صلاحية المالك)</p>
              <h3 className="text-base font-extrabold" dir="ltr">
                {selectedCase.caseNumber} · {selectedCase.orderId}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setSelectedId("")}
              className="h-9 rounded-xl bg-sand/15 px-3 text-xs font-bold text-ink"
            >
              إغلاق الملف
            </button>
          </div>

          {/* Parties & Financial Context */}
          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
            <div className="rounded-xl bg-sand/10 p-2.5">
              <p className="text-[10px] text-stone">هاتف الزبون</p>
              <p dir="ltr" className="font-bold">{selectedCase.customerPhone}</p>
            </div>
            <div className="rounded-xl bg-sand/10 p-2.5">
              <p className="text-[10px] text-stone">هاتف الكابتن</p>
              <p dir="ltr" className="font-bold">{selectedCase.captainPhone || "غير معين"}</p>
            </div>
            <div className="rounded-xl bg-sand/10 p-2.5">
              <p className="text-[10px] text-stone">الاتفاق والدفع</p>
              <p className="font-bold">
                {iqd(selectedCase.agreedQuote)} · {selectedCase.paidOnline ? "مدفوع إلكترونياً" : "نقدي"}
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-white p-3 text-xs ring-1 ring-line">
            <p className="font-extrabold text-[#10233d]">
              {selectedCase.reasonLabel} ({DISPUTE_STATUS_META[selectedCase.status]?.label ?? selectedCase.status})
            </p>
            <p className="mt-1 leading-5">{selectedCase.summary}</p>
          </div>

          {/* Evidence */}
          <div className="grid gap-2 rounded-xl bg-white p-3 ring-1 ring-line">
            <div className="flex items-center justify-between">
              <p className="text-xs font-extrabold">الأدلة المرفقة ({selectedCase.evidence.length})</p>
              <span className="flex items-center gap-1 text-[10px] font-bold text-[#146c36]">
                <Lock className="size-3" />
                سجل محمي غير قابل للتعديل
              </span>
            </div>
            {selectedCase.evidence.length === 0 ? (
              <p className="text-[11px] text-stone">لم تُرفق ملفات بعد.</p>
            ) : (
              selectedCase.evidence.map((ev) => (
                <div key={ev.id} className="rounded-lg bg-sand/10 p-2 text-xs">
                  <p className="font-bold">
                    {ev.title} ({ev.submittedByRole}) · {when(ev.createdAt)}
                  </p>
                  {ev.description && <p className="text-[11px] text-stone">{ev.description}</p>}
                  {ev.dataUrl && ev.mimeType.startsWith("image/") && (
                    <img src={ev.dataUrl} alt={ev.title} className="mt-2 max-h-56 w-full rounded-lg bg-white object-contain" />
                  )}
                  {ev.dataUrl && ev.mimeType === "application/pdf" && (
                    <a
                      href={ev.dataUrl}
                      download={ev.fileName || "evidence.pdf"}
                      className="mt-2 inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#10233d] ring-1 ring-line"
                    >
                      <FileText className="size-3.5" />
                      تنزيل PDF: {ev.fileName}
                    </a>
                  )}
                </div>
              ))
            )}
          </div>

          {/* All messages including private owner view */}
          <div className="grid gap-1.5 rounded-xl bg-white p-3 ring-1 ring-line">
            <p className="text-xs font-extrabold">الخط الزمني للمراسلات والإفادات ({selectedCase.messages.length})</p>
            <div className="grid max-h-52 gap-1.5 overflow-y-auto">
              {selectedCase.messages.map((m) => (
                <div key={m.id} className="rounded-lg bg-sand/10 px-2.5 py-2 text-xs">
                  <span className="font-bold">
                    {m.senderRole} [{m.visibility}]:{" "}
                  </span>
                  <span>{m.body}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Appeals */}
          {selectedCase.appeals.length > 0 && (
            <div className="grid gap-1.5 rounded-xl bg-[#fee2e2] p-3 text-xs text-[#7f1515]">
              <p className="font-extrabold">الاعتراضات المقدمة</p>
              {selectedCase.appeals.map((a) => (
                <p key={a.id}>
                  <strong>{a.appellantRole}:</strong> {a.reason} ({a.status})
                </p>
              ))}
            </div>
          )}

          {/* Stage Transition & Amicable Settlement Controls */}
          <div className="grid gap-2 rounded-xl bg-[#fff8e7] p-3 ring-1 ring-[#d97706]/30">
            <p className="text-xs font-extrabold text-[#8a5a00]">إدارة المسار والتسوية الودية</p>
            <input
              value={stageNote}
              onChange={(e) => setStageNote(e.target.value)}
              placeholder="رسالة أو توجيه للطرفين عند تغيير المرحلة..."
              className="h-10 rounded-lg bg-white px-3 text-xs ring-1 ring-line outline-none"
            />
            <div className="flex flex-wrap gap-1.5">
              <button type="button" disabled={busy} onClick={() => void updateStage("UNDER_REVIEW")} className="h-9 rounded-lg bg-[#123a66] px-3 text-[11px] font-bold text-white">
                تحويل للمراجعة
              </button>
              <button type="button" disabled={busy} onClick={() => void updateStage("AWAITING_CUSTOMER")} className="h-9 rounded-lg bg-[#b45309] px-3 text-[11px] font-bold text-white">
                طلب رد الزبون
              </button>
              <button type="button" disabled={busy} onClick={() => void updateStage("AWAITING_CAPTAIN")} className="h-9 rounded-lg bg-[#b45309] px-3 text-[11px] font-bold text-white">
                طلب رد الكابتن
              </button>
              <button type="button" disabled={busy} onClick={() => void updateStage("EVIDENCE_PENDING")} className="h-9 rounded-lg bg-[#10233d] px-3 text-[11px] font-bold text-white">
                طلب أدلة إضافية
              </button>
              <button type="button" disabled={busy} onClick={() => void updateStage("CLOSED")} className="h-9 rounded-lg bg-[#4b5563] px-3 text-[11px] font-bold text-white">
                إغلاق نهائي
              </button>
            </div>

            <div className="mt-1 grid gap-2 border-t border-[#d97706]/25 pt-2">
              <p className="text-[11px] font-bold text-[#8a5a00]">اقتراح تسوية ودية للطرفين:</p>
              <input
                value={propNote}
                onChange={(e) => setPropNote(e.target.value)}
                placeholder="نص التسوية المقترحة"
                className="h-9 rounded-lg bg-white px-2.5 text-xs ring-1 ring-line"
              />
              <div className="grid grid-cols-3 gap-2">
                <label className="grid gap-1 text-[10px] font-bold">
                  مستحق الكابتن
                  <input inputMode="numeric" value={propCaptainAmt} onChange={(e) => setPropCaptainAmt(e.target.value.replace(/\D/g, ""))} className="h-9 rounded-lg bg-white px-2 text-xs ring-1 ring-line" />
                </label>
                <label className="grid gap-1 text-[10px] font-bold">
                  إرجاع للزبون
                  <input inputMode="numeric" value={propCustomerRef} onChange={(e) => setPropCustomerRef(e.target.value.replace(/\D/g, ""))} className="h-9 rounded-lg bg-white px-2 text-xs ring-1 ring-line" />
                </label>
                <label className="grid gap-1 text-[10px] font-bold">
                  عمولة حرفة
                  <input inputMode="numeric" value={propCommAmt} onChange={(e) => setPropCommAmt(e.target.value.replace(/\D/g, ""))} className="h-9 rounded-lg bg-white px-2 text-xs ring-1 ring-line" />
                </label>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void updateStage("AMICABLE_SETTLEMENT", true)}
                className="h-10 rounded-xl bg-[#8a5a00] text-xs font-bold text-white"
              >
                إرسال مقترح التسوية الودية للطرفين
              </button>
            </div>
          </div>

          {/* Reasoned Administrative Decision & Financial Settlement */}
          <div className="grid gap-2 rounded-xl bg-[#eef6ff] p-3 ring-1 ring-[#123a66]/30">
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-[#123a66]" />
              <p className="text-xs font-extrabold text-[#123a66]">إصدار القرار الإداري المسبب والحسم المالي</p>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px] font-bold">
              <label className="grid gap-1">
                رسوم الحضور المعتمدة
                <input inputMode="numeric" value={decAttendance} onChange={(e) => setDecAttendance(e.target.value.replace(/\D/g, ""))} className="h-9 rounded-lg bg-white px-2 text-xs ring-1 ring-line" />
              </label>
              <label className="grid gap-1">
                تكلفة المواد المطلوبة
                <input inputMode="numeric" value={decMaterials} onChange={(e) => setDecMaterials(e.target.value.replace(/\D/g, ""))} className="h-9 rounded-lg bg-white px-2 text-xs ring-1 ring-line" />
              </label>
              <label className="grid gap-1">
                قيمة العمل المنجز فعلياً
                <input inputMode="numeric" value={decCompletedWork} onChange={(e) => setDecCompletedWork(e.target.value.replace(/\D/g, ""))} className="h-9 rounded-lg bg-white px-2 text-xs ring-1 ring-line" />
              </label>
              <label className="grid gap-1">
                خصم العيب المثبت بالدليل
                <input inputMode="numeric" value={decDefect} onChange={(e) => setDecDefect(e.target.value.replace(/\D/g, ""))} className="h-9 rounded-lg bg-white px-2 text-xs ring-1 ring-line" />
              </label>
              <label className="grid gap-1">
                أجور إضافية
                <input inputMode="numeric" value={decExtra} onChange={(e) => setDecExtra(e.target.value.replace(/\D/g, ""))} className="h-9 rounded-lg bg-white px-2 text-xs ring-1 ring-line" />
              </label>
              <div className="grid gap-1 self-end pb-1">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={decMaterialsOk} onChange={(e) => setDecMaterialsOk(e.target.checked)} className="size-4" />
                  مواد بموافقة الزبون
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={decExtraOk} onChange={(e) => setDecExtraOk(e.target.checked)} className="size-4" />
                  إضافية بموافقة الزبون
                </label>
              </div>
            </div>

            {previewEntitlement && (
              <div className="rounded-lg bg-white p-2.5 text-[11px] ring-1 ring-line">
                <p className="font-bold text-[#10233d]">
                  معاينة التسوية: مستحق الكابتن {iqd(previewEntitlement.captainDue)} · رد للزبون {iqd(previewEntitlement.customerRefund)} · عمولة حرفة {iqd(previewEntitlement.harfaaCommission)} ({previewEntitlement.executionMode})
                </p>
                {previewEntitlement.warnings.map((w) => (
                  <p key={w} className="mt-1 text-[#9f1d1d]">• {w}</p>
                ))}
              </div>
            )}

            <textarea
              value={decReasoning}
              onChange={(e) => setDecReasoning(e.target.value)}
              placeholder="تسبيب القرار الإداري (يظهر في سجل القرارات وللطرفين)..."
              className="min-h-20 rounded-lg bg-white px-3 py-2 text-xs ring-1 ring-line outline-none"
            />
            <input
              value={decAdminNote}
              onChange={(e) => setDecAdminNote(e.target.value)}
              placeholder="ملاحظة داخلية خاصة بالمالك فقط (لا تظهر للزبون أو الكابتن)"
              className="h-9 rounded-lg bg-white px-2.5 text-xs ring-1 ring-line outline-none"
            />

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void issueDecision("RESOLVED")}
                className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-[#146c36] text-xs font-bold text-white disabled:opacity-50"
              >
                <CheckCircle2 className="size-4" />
                اعتماد القرار والحسم المالي
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void issueDecision("REJECTED")}
                className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-[#9f1d1d] text-xs font-bold text-white disabled:opacity-50"
              >
                <XCircle className="size-4" />
                رفض المطالبة وإغلاق
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
