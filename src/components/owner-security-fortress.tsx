import {
  Activity,
  AlertTriangle,
  ArchiveRestore,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Database,
  FileSearch,
  History,
  KeyRound,
  Lock,
  PauseCircle,
  PlayCircle,
  PowerOff,
  RefreshCw,
  RotateCcw,
  ServerCrash,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
  Wrench,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { HarfaaShieldSealIcon } from "@/components/artisan-icons";
import { cn } from "@/lib/cn";
import {
  acknowledgeShieldAlert,
  createShieldBackup,
  decideShieldProposal,
  initShieldSecret,
  readShieldDashboard,
  rollbackShieldProposal,
  rotateShieldSecret,
  runTieredProbeNow,
  specialPowerCancelShutdown,
  specialPowerPause,
  specialPowerScheduleShutdown,
  specialPowerStart,
  syncShieldOutageReports,
  toggleShieldChainItem,
  unlockSafeModeWithMaster,
  verifyShieldBackup,
  type ShieldDashboardData,
  type ShieldProposal,
  type ShieldSeverity,
} from "@/lib/shield";

const OUTAGE_QUEUE_KEY = "harfaa-shield-outage-v1";

type QueuedOutage = {
  message: string;
  path: string;
  kind: string;
  at: number;
};

type ShieldSectionId =
  | "overview"
  | "services"
  | "alerts"
  | "incidents"
  | "suspicious"
  | "database"
  | "performance"
  | "reports"
  | "vulnerabilities"
  | "repairs"
  | "approvals"
  | "audit"
  | "backups"
  | "controls";

const SECTIONS: Array<{
  id: ShieldSectionId;
  label: string;
  icon: typeof ShieldCheck;
}> = [
  { id: "overview", label: "١. الحالة العامة", icon: ShieldCheck },
  { id: "services", label: "٢. الخدمات المرتبطة", icon: Activity },
  { id: "alerts", label: "٣. التنبيهات الأمنية", icon: ShieldAlert },
  { id: "incidents", label: "٤. سجل الأعطال", icon: ServerCrash },
  { id: "suspicious", label: "٥. الوصول المشبوه", icon: Lock },
  { id: "database", label: "٦. سلامة القاعدة", icon: Database },
  { id: "performance", label: "٧. الأداء والاستمرارية", icon: Activity },
  { id: "reports", label: "٨. تقارير الفحص", icon: FileSearch },
  { id: "vulnerabilities", label: "٩. الثغرات بالخطورة", icon: AlertTriangle },
  { id: "repairs", label: "١٠. مركز الإصلاحات", icon: Wrench },
  { id: "approvals", label: "١١. موافقات المالك", icon: ClipboardCheck },
  { id: "audit", label: "١٢. التدقيق الأمني", icon: History },
  { id: "backups", label: "١٣. النسخ والاستعادة", icon: ArchiveRestore },
  { id: "controls", label: "١٤. الرموز والتحكم الخاص", icon: KeyRound },
];

const PIPELINE_STAGES = [
  "الرصد",
  "اكتشاف المشكلة",
  "التشخيص",
  "تحديد الخطورة",
  "اقتراح الإصلاح",
  "موافقة المالك",
  "تنفيذ الإصلاح",
  "الاختبار",
  "التوثيق",
];

const SEVERITY_ORDER: ShieldSeverity[] = ["حرجة", "عالية", "متوسطة", "منخفضة", "معلوماتية"];

function formatTime(ms: number | null | undefined) {
  if (!ms) return "—";
  try {
    return new Intl.DateTimeFormat("ar-IQ", {
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

function formatBytes(bytes: number | null | undefined) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function severityBadgeClass(sev: string) {
  switch (sev) {
    case "حرجة":
      return "bg-[#9f1d1d] text-white";
    case "عالية":
      return "bg-copper text-white";
    case "متوسطة":
      return "bg-[#b47b07] text-white";
    case "منخفضة":
      return "bg-[#123a66] text-white";
    default:
      return "bg-sand/20 text-ink";
  }
}

function statusBadgeClass(status: ShieldDashboardData["services"][number]["status"]) {
  switch (status) {
    case "متصل":
      return "bg-[#146c36]/15 text-[#146c36] ring-[#146c36]/30";
    case "تنبيه":
      return "bg-[#b47b07]/15 text-[#8a5d04] ring-[#b47b07]/30";
    case "منقطع":
      return "bg-[#9f1d1d]/15 text-[#9f1d1d] ring-[#9f1d1d]/30";
    default:
      return "bg-[#10233d]/10 text-[#10233d] ring-[#10233d]/25";
  }
}

function proposalStageIndex(proposal: ShieldProposal) {
  if (proposal.status === "executed" && proposal.verifiedAt) return 8;
  if (proposal.status === "executed") return 7;
  if (proposal.status === "executing") return 6;
  if (proposal.status === "rejected" || proposal.status === "rolled_back" || proposal.status === "resolved_auto") {
    return 8;
  }
  return 4; // waiting at stage 5 (موافقة المالك)
}

function readOutageQueue(): QueuedOutage[] {
  try {
    const raw = localStorage.getItem(OUTAGE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as QueuedOutage[];
    return Array.isArray(parsed) ? parsed.slice(-30) : [];
  } catch {
    return [];
  }
}

function pushOutageQueue(item: QueuedOutage) {
  try {
    const current = readOutageQueue();
    if (current.some((row) => row.message === item.message && Date.now() - row.at < 60_000)) {
      return current;
    }
    const next = [...current, item].slice(-30);
    localStorage.setItem(OUTAGE_QUEUE_KEY, JSON.stringify(next));
    return next;
  } catch {
    return [];
  }
}

function clearOutageQueue() {
  try {
    localStorage.removeItem(OUTAGE_QUEUE_KEY);
  } catch {
    /* ignore storage errors */
  }
}

export function OwnerSecurityFortress() {
  const [section, setSection] = useState<ShieldSectionId>("overview");
  const [data, setData] = useState<ShieldDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string>("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [severityFilter, setSeverityFilter] = useState<"الكل" | ShieldSeverity>("الكل");
  const [proposalPins, setProposalPins] = useState<Record<string, string>>({});
  const [proposalNotes, setProposalNotes] = useState<Record<string, string>>({});
  const [rollbackPinId, setRollbackPinId] = useState<string>("");
  const [rollbackPin, setRollbackPin] = useState<string>("");
  const [backupPin, setBackupPin] = useState<string>("");
  const [masterUnlockCode, setMasterUnlockCode] = useState<string>("");
  const [specialCodeInput, setSpecialCodeInput] = useState<string>("");
  const [specialTotpInput, setSpecialTotpInput] = useState<string>("");
  const [pauseReasonInput, setPauseReasonInput] = useState<string>("");
  const [rotateKind, setRotateKind] = useState<"master_code" | "special_code">("master_code");
  const [rotateViaRecovery, setRotateViaRecovery] = useState<boolean>(false);
  const [rotateCurrentInput, setRotateCurrentInput] = useState<string>("");
  const [rotateTotpInput, setRotateTotpInput] = useState<string>("");
  const [rotateNextInput, setRotateNextInput] = useState<string>("");
  const [initSecretKind, setInitSecretKind] = useState<"master_code" | "special_code" | "recovery_key">("master_code");
  const [initSecretValue, setInitSecretValue] = useState<string>("");
  const [newTotpProvision, setNewTotpProvision] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [clockNow, setClockNow] = useState<number>(() => Date.now());
  const [queuedOutages, setQueuedOutages] = useState<QueuedOutage[]>(() => readOutageQueue());
  const [browserOnline, setBrowserOnline] = useState<boolean>(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );

  const flushLocalOutages = useCallback(async () => {
    const list = readOutageQueue();
    if (list.length === 0) return;
    try {
      await syncShieldOutageReports({
        data: {
          items: list.map((item) => ({
            message: item.message,
            path: item.path,
            kind: item.kind,
          })),
        },
      });
      clearOutageQueue();
      setQueuedOutages([]);
    } catch {
      /* keep queue until connection recovers */
    }
  }, []);

  const refresh = useCallback(
    async (force = false) => {
      setBusyId("refresh");
      setError("");
      try {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          throw new Error("الاتصال بالإنترنت مقطوع على هذا الجهاز");
        }
        await flushLocalOutages();
        const res = await readShieldDashboard({ data: { force } });
        setData(res);
      } catch (reason) {
        const msg = reason instanceof Error ? reason.message : "تعذر جلب بيانات درع حرفة";
        setError(msg);
        const updated = pushOutageQueue({
          message: `انقطاع أو تعذر فحص الدرع: ${msg}`.slice(0, 180),
          path: "/owner#shield",
          kind: "shield_fetch_outage",
          at: Date.now(),
        });
        setQueuedOutages(updated);
      } finally {
        setLoading(false);
        setBusyId("");
      }
    },
    [flushLocalOutages],
  );

  useEffect(() => {
    void refresh(false);
    const timer = window.setInterval(() => {
      void refresh(false);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    const t = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    function handleOnline() {
      setBrowserOnline(true);
      void refresh(false);
    }
    function handleOffline() {
      setBrowserOnline(false);
      const updated = pushOutageQueue({
        message: "رصد المتصفح انقطاع الإنترنت أثناء فتح لوحة المالك",
        path: "/owner#shield",
        kind: "client_offline",
        at: Date.now(),
      });
      setQueuedOutages(updated);
    }
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [refresh]);

  async function handleProposalDecision(proposal: ShieldProposal, decision: "approve" | "reject") {
    const pin = (proposalPins[proposal.id] ?? "").replace(/\D/g, "");
    const note = proposalNotes[proposal.id] ?? "";
    if (decision === "approve" && proposal.riskLevel !== "low" && pin.length !== 6) {
      setError("هذا الإجراء المؤثر يتطلب إدخال رمز المالك (6 أرقام) لهذا المقترح تحديداً.");
      return;
    }
    setBusyId(proposal.id);
    setError("");
    setNotice("");
    try {
      const res = await decideShieldProposal({
        data: {
          proposalId: proposal.id,
          approvalToken: proposal.approvalToken,
          decision,
          pin,
          note,
        },
      });
      setProposalPins((prev) => ({ ...prev, [proposal.id]: "" }));
      setProposalNotes((prev) => ({ ...prev, [proposal.id]: "" }));
      setNotice(res.result);
      await refresh(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر تنفيذ قرار المالك");
    } finally {
      setBusyId("");
    }
  }

  async function handleRollback(proposalId: string) {
    const cleanPin = rollbackPin.replace(/\D/g, "");
    if (cleanPin.length !== 6) {
      setError("أدخل رمز المالك (6 أرقام) لتأكيد التراجع.");
      return;
    }
    setBusyId(`rb-${proposalId}`);
    setError("");
    setNotice("");
    try {
      const res = await rollbackShieldProposal({ data: { proposalId, pin: cleanPin } });
      setRollbackPin("");
      setRollbackPinId("");
      setNotice(res.result);
      await refresh(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر التراجع عن الإجراء");
    } finally {
      setBusyId("");
    }
  }

  async function handleAckAlert(alertId: string) {
    setBusyId(`ack-${alertId}`);
    setError("");
    try {
      await acknowledgeShieldAlert({ data: { alertId } });
      setNotice("تم توثيق مراجعة التنبيه وأرشفته.");
      await refresh(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر أرشفة التنبيه");
    } finally {
      setBusyId("");
    }
  }

  async function handleToggleChain(itemId: string, verified: boolean) {
    setBusyId(`chain-${itemId}`);
    setError("");
    try {
      await toggleShieldChainItem({ data: { itemId, verified } });
      await refresh(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر تحديث بند سلسلة الأمان");
    } finally {
      setBusyId("");
    }
  }

  async function handleCreateBackup() {
    const cleanPin = backupPin.replace(/\D/g, "");
    if (cleanPin.length !== 6) {
      setError("أدخل رمز المالك المكون من 6 أرقام لإنشاء لقطة تحقق احتياطية.");
      return;
    }
    setBusyId("backup-create");
    setError("");
    setNotice("");
    try {
      const res = await createShieldBackup({ data: { pin: cleanPin } });
      setBackupPin("");
      setNotice(`تم إنشاء اللقطة ${res.snapshot.id} (${res.snapshot.tableCount} جدول) بسلام.`);
      await refresh(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر إنشاء اللقطة الاحتياطية");
    } finally {
      setBusyId("");
    }
  }

  async function handleVerifyBackup(snapshotId: string) {
    setBusyId(`verify-${snapshotId}`);
    setError("");
    setNotice("");
    try {
      const res = await verifyShieldBackup({ data: { snapshotId } });
      setNotice(res.ok ? "اختبار جاهزية الاستعادة (Dry-Run) ناجح وسليم." : "اختبار الجاهزية رصد نقصاً.");
      await refresh(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر اختبار اللقطة");
    } finally {
      setBusyId("");
    }
  }

  async function handleRunSyntheticProbes() {
    setBusyId("synthetic-probes");
    setError("");
    setNotice("");
    try {
      await runTieredProbeNow();
      setNotice("تم فحص المسارات الخمسة الاصطناعية وشهادة SSL وتحديث النتائج.");
      await refresh(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر تشغيل فحص المسارات");
    } finally {
      setBusyId("");
    }
  }

  async function handleUnlockSafeMode() {
    if (!masterUnlockCode.trim()) {
      setError("أدخل رمز الدرع الرئيسي لفك الوضع الآمن.");
      return;
    }
    setBusyId("unlock-safe-mode");
    setError("");
    setNotice("");
    try {
      await unlockSafeModeWithMaster({ data: { masterCode: masterUnlockCode } });
      setMasterUnlockCode("");
      setNotice("تم فك الوضع الآمن وإقرار التنبيهات المفتوحة بنجاح.");
      await refresh(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر فك الوضع الآمن");
    } finally {
      setBusyId("");
    }
  }

  async function handleInitSecret() {
    setBusyId("init-secret");
    setError("");
    setNotice("");
    try {
      await initShieldSecret({ data: { kind: initSecretKind, secret: initSecretValue } });
      setInitSecretValue("");
      setNotice(`تم حفظ وتجزئة (${initSecretKind}) بخوارزمية Argon2id دون تخزين النص الأصلي.`);
      await refresh(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر تهيئة الرمز");
    } finally {
      setBusyId("");
    }
  }

  async function handleEnableTotp() {
    setBusyId("init-totp");
    setError("");
    setNotice("");
    try {
      const res = (await initShieldSecret({ data: { kind: "totp_secret" } })) as { secret: string; otpauthUri: string };
      setNewTotpProvision(res);
      setNotice("تم تفعيل المصادقة الثنائية 2FA بنجاح. احفظ المفتاح في تطبيق المصادقة الآن (لن يظهر مرة أخرى).");
      await refresh(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر تفعيل المصادقة الثنائية");
    } finally {
      setBusyId("");
    }
  }

  async function handleRotateSecret() {
    setBusyId("rotate-secret");
    setError("");
    setNotice("");
    try {
      await rotateShieldSecret({
        data: {
          kind: rotateKind,
          currentOrRecoverySecret: rotateCurrentInput,
          viaRecovery: rotateViaRecovery,
          totpCode: rotateTotpInput,
          nextSecret: rotateNextInput,
        },
      });
      setRotateCurrentInput("");
      setRotateTotpInput("");
      setRotateNextInput("");
      setNotice("تم تغيير الرمز الأمني بتجزئة Argon2id وتعطيل الرمز السابق فوراً.");
      await refresh(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر تدوير الرمز");
    } finally {
      setBusyId("");
    }
  }

  async function handleSpecialPower(action: "start" | "pause" | "shutdown" | "cancel") {
    if (!specialCodeInput.trim()) {
      setError("أدخل الرمز الخاص أولاً.");
      return;
    }
    setBusyId(`power-${action}`);
    setError("");
    setNotice("");
    try {
      if (action === "start") {
        await specialPowerStart({ data: { specialCode: specialCodeInput } });
        setNotice("تم تشغيل تطبيق حرفة بالكامل وإلغاء أي إيقاف أو وضع آمن.");
      } else if (action === "pause") {
        await specialPowerPause({ data: { specialCode: specialCodeInput, reason: pauseReasonInput } });
        setPauseReasonInput("");
        setNotice("تم إيقاف استقبال الطلبات مؤقتاً مع حفظ جميع البيانات بالكامل.");
      } else if (action === "shutdown") {
        await specialPowerScheduleShutdown({
          data: { specialCode: specialCodeInput, totpCode: specialTotpInput },
        });
        setSpecialTotpInput("");
        setNotice("بدأت مهلة ١٠ دقائق قبل الإطفاء النهائي. يمكنك الإلغاء في أي لحظة قبل انتهاء العد.");
      } else {
        await specialPowerCancelShutdown({ data: { specialCode: specialCodeInput } });
        setNotice("تم إلغاء الإطفاء النهائي المجدول فوراً.");
      }
      setSpecialCodeInput("");
      await refresh(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر تنفيذ أمر التشغيل الخاص");
    } finally {
      setBusyId("");
    }
  }

  const unifiedFindings = useMemo(() => {
    if (!data) return [];
    const items: Array<{
      key: string;
      severity: string;
      sourceLabel: string;
      title: string;
      detail: string;
      target: string;
      status: string;
    }> = [
      ...data.proposals.map((p) => ({
        key: `prop-${p.id}`,
        severity: p.severity,
        sourceLabel: "مقترح تشخيص",
        title: p.title,
        detail: p.description,
        target: p.affectedTarget,
        status: p.status === "pending" ? "بانتظار موافقة المالك" : p.status === "executed" ? "منفّذ ومختبر" : p.status,
      })),
      ...data.alerts
        .filter((a) => a.status === "open")
        .map((a) => ({
          key: `alert-${a.id}`,
          severity: a.severity,
          sourceLabel: "تنبيه أمني",
          title: a.title,
          detail: a.detail,
          target: a.affectedTarget || a.source,
          status: `مفتوح (${a.occurrences}×)`,
        })),
      ...data.incidents
        .filter((i) => i.status === "open")
        .map((i) => ({
          key: `inc-${i.id}`,
          severity: i.severity,
          sourceLabel: "حادث مرصود",
          title: i.message,
          detail: `${i.source} · ${i.kind}`,
          target: i.path || "—",
          status: `متكرر ${i.occurrences}×`,
        })),
    ];

    const filtered = severityFilter === "الكل" ? items : items.filter((item) => item.severity === severityFilter);
    return filtered.sort((a, b) => {
      const ia = SEVERITY_ORDER.indexOf(a.severity as ShieldSeverity);
      const ib = SEVERITY_ORDER.indexOf(b.severity as ShieldSeverity);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  }, [data, severityFilter]);

  const chainDone = data?.chainChecks.filter((c) => c.verified).length ?? 0;
  const chainTotal = data?.chainChecks.length ?? 0;

  return (
    <section className="grid gap-3 rounded-3xl bg-paper p-4 text-ink ring-1 ring-line" dir="rtl">
      {/* Header */}
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
        <div className="flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[#10233d] text-[#f0c014]">
            <HarfaaShieldSealIcon className="size-6" />
          </span>
          <div>
            <p className="text-[11px] font-bold text-[#7a5c0a]">HARFAA SECURITY SHIELD</p>
            <h2 className="text-base font-bold text-ink">درع حرفة – مركز الأمن والحماية</h2>
            <p className="mt-0.5 text-xs leading-5 text-stone">
              {data
                ? `مرجعية التفويض: ${data.ownerAuthority.ownerLabel} · لا تفويض مفتوح · الأسرار محجوبة`
                : "منظومة المراقبة والتشخيص والإصلاح الذاتي المضبوط بموافقة المالك"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {data && (
            <span
              className={cn(
                "rounded-xl px-3 py-1.5 text-xs font-bold ring-1",
                data.overallStatus === "مستقر"
                  ? "bg-[#146c36]/15 text-[#146c36] ring-[#146c36]/30"
                  : data.overallStatus === "يتطلب انتباهاً"
                    ? "bg-[#b47b07]/15 text-[#8a5d04] ring-[#b47b07]/30"
                    : "bg-[#9f1d1d]/15 text-[#9f1d1d] ring-[#9f1d1d]/30",
              )}
            >
              {data.overallStatus} · {data.score}/100
            </span>
          )}
          <button
            type="button"
            disabled={busyId === "refresh"}
            onClick={() => void refresh(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#10233d] px-3 text-xs font-bold text-white disabled:opacity-50"
          >
            <RefreshCw className={cn("size-3.5", busyId === "refresh" && "animate-spin")} />
            فحص فوري
          </button>
        </div>
      </header>

      {/* Connection / Outage banner */}
      {(!browserOnline || queuedOutages.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#b47b07]/15 px-3 py-2 text-xs text-[#6e4a02] ring-1 ring-[#b47b07]/35">
          <span className="flex items-center gap-2 font-bold">
            <WifiOff className="size-4 shrink-0" />
            {!browserOnline
              ? "الشبكة منقطعة محلياً — يتم تخزين البلاغات في المخزن الاحتياطي لحين عودة الإنترنت."
              : `يوجد ${queuedOutages.length} بلاغ انقطاع مخزّن محلياً بانتظار المزامنة.`}
          </span>
          {browserOnline && queuedOutages.length > 0 && (
            <button
              type="button"
              onClick={() => void refresh(false)}
              className="rounded-lg bg-[#10233d] px-2.5 py-1 text-[11px] font-bold text-white"
            >
              مزامنة الآن
            </button>
          )}
        </div>
      )}

      {data?.tiered?.runtime.safeModeEnabled && (
        <div className="grid gap-2 rounded-2xl bg-[#9f1d1d]/10 p-3 text-xs text-[#7f1d1d] ring-1 ring-[#9f1d1d]/35">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-bold">
              <ShieldAlert className="size-4 shrink-0" />
              الوضع الآمن مفعّل تلقائياً — العمليات الحساسة مقيدة ولوحة المالك متاحة
            </span>
            <span className="text-[11px]">
              {data.tiered.runtime.safeModeReason || "مرور ٢٤ ساعة دون استجابة لتنبيه حرج"}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              value={masterUnlockCode}
              onChange={(e) => setMasterUnlockCode(e.target.value)}
              type="password"
              autoComplete="off"
              placeholder="رمز الدرع الرئيسي لفك الوضع الآمن"
              className="h-9 min-w-52 flex-1 rounded-xl bg-white px-3 text-xs text-ink ring-1 ring-line"
            />
            <button
              type="button"
              disabled={busyId === "unlock-safe-mode"}
              onClick={() => void handleUnlockSafeMode()}
              className="h-9 rounded-xl bg-[#9f1d1d] px-4 text-xs font-bold text-white disabled:opacity-50"
            >
              فك الوضع الآمن وإقرار التنبيهات
            </button>
          </div>
        </div>
      )}

      {data?.tiered?.runtime.shutdownExecuteAt && !data.tiered.runtime.shutdownExecutedAt && (
        <div className="grid gap-2 rounded-2xl bg-[#10233d] p-3 text-xs text-white ring-2 ring-[#f0c014]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-bold text-[#f0c014]">
              <Clock className="size-4 shrink-0" />
              إطفاء نهائي مجدول — مهلة الإلغاء الإلزامية (١٠ دقائق)
            </span>
            <span dir="ltr" className="rounded-lg bg-white/10 px-2.5 py-1 font-mono text-sm font-bold text-[#f0c014]">
              {(() => {
                const rem = Math.max(0, Math.floor((data.tiered.runtime.shutdownExecuteAt - clockNow) / 1000));
                const mm = String(Math.floor(rem / 60)).padStart(2, "0");
                const ss = String(rem % 60).padStart(2, "0");
                return `${mm}:${ss}`;
              })()}
            </span>
          </div>
          <p className="text-[11px] text-white/80">
            عند انتهاء العد التنازلي سيتم أخذ نسخة احتياطية كاملة مشفّرة تلقائياً ثم إيقاف التطبيق.
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              value={specialCodeInput}
              onChange={(e) => setSpecialCodeInput(e.target.value)}
              type="password"
              autoComplete="off"
              placeholder="الرمز الخاص لإلغاء الإطفاء"
              className="h-9 min-w-48 flex-1 rounded-xl bg-white px-3 text-xs text-ink"
            />
            <button
              type="button"
              disabled={busyId === "power-cancel"}
              onClick={() => void handleSpecialPower("cancel")}
              className="h-9 rounded-xl bg-[#f0c014] px-4 text-xs font-bold text-[#10233d] disabled:opacity-50"
            >
              إلغاء الإطفاء النهائي الآن
            </button>
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-2xl bg-[#9f1d1d]/10 px-3 py-2 text-xs font-bold text-[#9f1d1d] ring-1 ring-[#9f1d1d]/30">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-2xl bg-[#146c36]/10 px-3 py-2 text-xs font-bold text-[#146c36] ring-1 ring-[#146c36]/30">
          {notice}
        </div>
      )}

      {/* 13-Module Navigation */}
      <nav aria-label="أقسام درع حرفة" className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4">
        {SECTIONS.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          let count = 0;
          if (data) {
            if (item.id === "alerts") count = data.metrics.openAlerts;
            if (item.id === "incidents") count = data.metrics.openIncidents;
            if (item.id === "repairs") count = data.metrics.pendingProposals;
            if (item.id === "suspicious") count = data.metrics.suspiciousAttempts24h;
          }
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={cn(
                "flex min-h-10 items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-start text-xs font-bold ring-1 transition-colors",
                active
                  ? "bg-[#10233d] text-[#f0c014] ring-[#10233d]"
                  : "bg-sand/10 text-ink ring-line hover:bg-sand/20",
              )}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <Icon className="size-3.5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {count > 0 && (
                <span className="shrink-0 rounded-md bg-copper px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {loading && !data ? (
        <div className="rounded-2xl bg-sand/10 p-6 text-center text-xs font-bold text-stone">
          جارٍ تشغيل فحص درع حرفة وجمع الأدلة الفنية…
        </div>
      ) : !data ? (
        <div className="rounded-2xl bg-sand/10 p-6 text-center text-xs text-stone">
          لم تتوفر بيانات الفحص بعد. اضغط «فحص فوري» لإعادة المحاولة.
        </div>
      ) : (
        <div className="grid gap-3 pt-1">
          {/* 1. Overview */}
          {section === "overview" && (
            <div className="grid gap-3">
              <div className="rounded-2xl bg-[#10233d] p-4 text-white">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-bold text-[#f0c014]">الحالة الأمنية العامة</p>
                    <p className="mt-0.5 text-lg font-bold">
                      {data.overallStatus} — {data.score} من ١٠٠
                    </p>
                  </div>
                  <p className="text-[11px] text-white/75">آخر فحص: {formatTime(data.generatedAt)}</p>
                </div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/15">
                  <div
                    className={cn(
                      "h-full transition-all",
                      data.score >= 90 ? "bg-[#22c55e]" : data.score >= 65 ? "bg-[#f0c014]" : "bg-copper",
                    )}
                    style={{ width: `${data.score}%` }}
                  />
                </div>
                <div className="mt-3 grid gap-1.5 text-[11px] text-white/85 sm:grid-cols-3">
                  <p>المالك الوحيد: {data.ownerAuthority.ownerLabel}</p>
                  <p>التفويض المفتوح: معطّل تماماً (موافقة فردية لكل إصلاح)</p>
                  <p>حماية الأسرار: لا تُكشف أي مفاتيح أو كلمات مرور في السجلات</p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <KpiCard label="تنبيهات مفتوحة" value={String(data.metrics.openAlerts)} bad={data.metrics.openAlerts > 0} />
                <KpiCard label="حوادث مفتوحة" value={String(data.metrics.openIncidents)} bad={data.metrics.openIncidents > 0} />
                <KpiCard label="إصلاحات بانتظارك" value={String(data.metrics.pendingProposals)} bad={data.metrics.pendingProposals > 0} />
                <KpiCard label="كمون قاعدة البيانات" value={`${data.metrics.dbLatencyMs} ms`} bad={!data.metrics.dbOk} />
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-2xl bg-sand/10 p-3 ring-1 ring-line">
                  <p className="text-xs font-bold">مؤشرات الأمان والاستمرارية</p>
                  <ul className="mt-2 grid gap-1 text-xs text-stone">
                    <li>مصدر القاعدة: <strong className="text-ink">{data.metrics.dbSource === "neon" ? "Neon PostgreSQL" : "PGLite Preview"}</strong></li>
                    <li>التهجير (Migrations): <strong className="text-ink">{data.metrics.appliedMigrations} مطبّقة · {data.metrics.pendingMigrations} معلّقة</strong></li>
                    <li>قفل التطبيق: <strong className="text-ink">{data.metrics.appOpen ? "مفتوح للعمل" : "مغلق للصيانة"}</strong></li>
                    <li>محاولات مشبوهة (٢٤ ساعة): <strong className="text-ink">{data.metrics.suspiciousAttempts24h}</strong></li>
                  </ul>
                </div>
                <div className="rounded-2xl bg-sand/10 p-3 ring-1 ring-line">
                  <p className="text-xs font-bold">سلسلة أمان المنصات المرتبطة ({chainDone}/{chainTotal})</p>
                  <p className="mt-1 text-xs leading-5 text-stone">
                    حسابات GitHub وVercel وNeon وGrok وGoogle AI Studio لا تُمنح صلاحية لأي طرف آخر، والحالة السحابية غير المفحوصة تُعرض بوضوح دون تزييف.
                  </p>
                  <button
                    type="button"
                    onClick={() => setSection("services")}
                    className="mt-2 h-9 rounded-xl bg-white px-3 text-xs font-bold text-ink ring-1 ring-line"
                  >
                    عرض حالة الخدمات وسلسلة المالك
                  </button>
                </div>
              </div>

              {/* Tiered Shield: Synthetic 5-Minute Lifecycle Probes & SSL */}
              <div className="rounded-2xl bg-sand/10 p-3 ring-1 ring-line">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-ink">درع حرفة المتدرج: فحص دورة الحياة (كل ٥ دقائق) و SSL</p>
                    <p className="mt-0.5 text-[11px] text-stone">
                      {data.tiered.runtime.sslDetail || "جاري تهيئة فحص النطاق وشهادة SSL"}
                      {data.tiered.oldestOpenCriticalAgeMs > 0
                        ? ` · أقدم تنبيه مفتوح منذ ${Math.round(data.tiered.oldestOpenCriticalAgeMs / 3600_000)}/٢٤ ساعة`
                        : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === "synthetic-probes"}
                    onClick={() => void handleRunSyntheticProbes()}
                    className="h-9 rounded-xl bg-[#10233d] px-3 text-xs font-bold text-white disabled:opacity-50"
                  >
                    اختبار المسارات الخمسة الآن
                  </button>
                </div>
                <div className="mt-2 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                  {data.tiered.lifecycleProbes.map((probe) => (
                    <div key={probe.pathId} className="rounded-xl bg-white/70 px-3 py-2 text-xs ring-1 ring-line">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-ink">{probe.label}</span>
                        <span
                          className={cn(
                            "rounded-md px-1.5 py-0.5 text-[10px] font-bold",
                            probe.ok ? "bg-[#146c36]/15 text-[#146c36]" : "bg-[#9f1d1d]/15 text-[#9f1d1d]",
                          )}
                        >
                          {probe.ok ? `سليم · ${probe.latencyMs}ms` : "عطل"}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-stone">{probe.detail}</p>
                    </div>
                  ))}
                </div>
                {data.tiered.autoHealedNow.length > 0 && (
                  <p className="mt-2 rounded-xl bg-[#146c36]/10 px-3 py-1.5 text-[11px] font-bold text-[#146c36]">
                    الإصلاح الذاتي الطفيف الآن: {data.tiered.autoHealedNow.join(" · ")}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* 2. Connected Services & Supply Chain */}
          {section === "services" && (
            <div className="grid gap-3">
              <div className="grid gap-2 sm:grid-cols-2">
                {data.services.map((svc) => (
                  <article key={svc.id} className="rounded-2xl bg-sand/10 p-3 ring-1 ring-line">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-ink">{svc.name}</p>
                        <p className="mt-0.5 text-[11px] text-stone">
                          {svc.category === "internal" ? "فحص مباشر من الخادم" : "خدمة سحابية خارجية"}
                          {svc.latencyMs != null ? ` · ${svc.latencyMs}ms` : ""}
                        </p>
                      </div>
                      <span className={cn("shrink-0 rounded-lg px-2 py-1 text-[11px] font-bold ring-1", statusBadgeClass(svc.status))}>
                        {svc.status}
                      </span>
                    </div>
                    <p className="mt-2 text-xs leading-5 text-stone">{svc.detail}</p>
                    <p className="mt-1.5 text-[11px] font-bold text-[#123a66]">المطلوب من المالك: {svc.ownerAction}</p>
                  </article>
                ))}
              </div>

              <div className="border-t border-line pt-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-ink">ضوابط قصر الصلاحيات على المالك ({chainDone}/{chainTotal})</p>
                  <span className="text-[11px] font-bold text-[#146c36]">محفوظ في قاعدة البيانات</span>
                </div>
                <ul className="mt-2 grid gap-2">
                  {data.chainChecks.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        disabled={busyId === `chain-${item.id}`}
                        onClick={() => void handleToggleChain(item.id, !item.verified)}
                        className={cn(
                          "flex w-full items-start gap-3 rounded-2xl p-3 text-start ring-1 transition-colors",
                          item.verified ? "bg-[#146c36]/10 ring-[#146c36]/30" : "bg-sand/10 ring-line",
                        )}
                      >
                        <span
                          className={cn(
                            "mt-0.5 grid size-5 shrink-0 place-items-center rounded-md ring-1",
                            item.verified ? "bg-[#146c36] text-white ring-[#146c36]" : "bg-white text-transparent ring-line",
                          )}
                        >
                          <Check className="size-3.5" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-bold text-ink">
                            <span className="text-[#123a66]">{item.platform}</span> · {item.title}
                          </span>
                          <span className="mt-0.5 block text-[11px] leading-5 text-stone">{item.detail}</span>
                          {item.updatedAt && (
                            <span className="mt-0.5 block text-[10px] text-stone">آخر تأكيد: {formatTime(item.updatedAt)}</span>
                          )}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {/* 3. Security Alerts Center */}
          {section === "alerts" && (
            <div className="grid gap-2">
              {data.alerts.length === 0 ? (
                <EmptyBox text="لا توجد تنبيهات أمنية مسجلة." />
              ) : (
                data.alerts.map((alert) => (
                  <article key={alert.id} className="rounded-2xl bg-sand/10 p-3 ring-1 ring-line">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className={cn("rounded-lg px-2 py-0.5 text-[11px] font-bold", severityBadgeClass(alert.severity))}>
                          {alert.severity}
                        </span>
                        <span className="text-xs font-bold text-ink">{alert.title}</span>
                      </div>
                      <span className="text-[11px] font-bold text-stone">
                        {alert.status === "open" ? "مفتوح" : "مُقرّ به"} · تكرار {alert.occurrences}×
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-5 text-stone">{alert.detail}</p>
                    <p className="mt-1 text-[11px] text-stone">
                      المصدر: {alert.source} · الهدف: {alert.affectedTarget || "—"} · آخر ظهور: {formatTime(alert.lastSeenAt)}
                    </p>
                    {alert.status === "open" && (
                      <button
                        type="button"
                        disabled={busyId === `ack-${alert.id}`}
                        onClick={() => void handleAckAlert(alert.id)}
                        className="mt-2 h-9 rounded-xl bg-[#10233d] px-3 text-xs font-bold text-white disabled:opacity-50"
                      >
                        توثيق المراجعة وأرشفة التنبيه
                      </button>
                    )}
                  </article>
                ))
              )}
            </div>
          )}

          {/* 4. Incidents & Outage Log */}
          {section === "incidents" && (
            <div className="grid gap-2">
              {data.incidents.length === 0 ? (
                <EmptyBox text="لا توجد أعطال أو مشكلات مكررة مسجلة في درع حرفة." />
              ) : (
                data.incidents.map((inc) => (
                  <article key={inc.id} className="rounded-2xl bg-sand/10 p-3 ring-1 ring-line">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className={cn("rounded-lg px-2 py-0.5 text-[11px] font-bold", severityBadgeClass(inc.severity))}>
                          {inc.severity}
                        </span>
                        <span className="text-xs font-bold text-ink">{inc.message}</span>
                      </div>
                      <span className="text-[11px] font-bold text-stone">{inc.occurrences}×</span>
                    </div>
                    <p className="mt-1 text-[11px] text-stone">
                      النوع: {inc.kind} · المصدر: {inc.source} · المسار: <span dir="ltr">{inc.path || "/"}</span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-stone">
                      أول رصد: {formatTime(inc.firstSeenAt)} · آخر رصد: {formatTime(inc.lastSeenAt)}
                    </p>
                  </article>
                ))
              )}
            </div>
          )}

          {/* 5. Suspicious Access */}
          {section === "suspicious" && (
            <div className="grid gap-3">
              <div className="grid grid-cols-2 gap-2">
                <KpiCard label="محاولات دخول مالك فاشلة (٢٤س)" value={String(data.loginFailures24h)} bad={data.loginFailures24h >= 5} />
                <KpiCard label="طلبات مشبوهة محجوبة (٢٤س)" value={String(data.metrics.suspiciousAttempts24h)} bad={data.metrics.suspiciousAttempts24h > 10} />
              </div>
              {data.suspiciousAccess.length === 0 ? (
                <EmptyBox text="لا محاولات وصول مشبوهة مسجلة." />
              ) : (
                <div className="grid gap-1.5">
                  {data.suspiciousAccess.map((row) => (
                    <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-sand/10 px-3 py-2 text-xs ring-1 ring-line">
                      <span className="font-bold text-ink">
                        [{row.kind}] <span dir="ltr" className="font-normal text-stone">{row.path}</span>
                      </span>
                      <span className="text-[11px] text-stone" dir="ltr">
                        {row.ip} · {formatTime(row.at)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 6. Database Integrity */}
          {section === "database" && (
            <div className="grid gap-3">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <KpiCard label="حالة الاتصال" value={data.dbIntegrity.connected ? "سليم" : "منقطع"} bad={!data.dbIntegrity.connected} />
                <KpiCard label="الكمون" value={`${data.dbIntegrity.latencyMs} ms`} bad={data.dbIntegrity.latencyMs > 1200} />
                <KpiCard label="حجم القاعدة" value={formatBytes(data.dbIntegrity.sizeBytes)} />
                <KpiCard
                  label="الجداول الأساسية"
                  value={`${data.dbIntegrity.coreTablesPresent}/${data.dbIntegrity.coreTablesTotal}`}
                  bad={data.dbIntegrity.missingTables.length > 0}
                />
                <KpiCard label="الأعضاء والطلبات" value={`${data.dbIntegrity.membersCount} / ${data.dbIntegrity.jobsCount}`} />
                <KpiCard label="محافظ برصيد سالب" value={String(data.dbIntegrity.negativeWallets)} bad={data.dbIntegrity.negativeWallets > 0} />
              </div>
              <div className="rounded-2xl bg-sand/10 p-3 text-xs leading-6 text-stone ring-1 ring-line">
                <p>جلسات المالك المنتهية العالقة: <strong className="text-ink">{data.dbIntegrity.expiredOwnerSessions}</strong></p>
                <p>عدادات حدود الطلب المنتهية: <strong className="text-ink">{data.dbIntegrity.staleRateBuckets}</strong></p>
                <p>
                  الجداول الناقصة:{" "}
                  <strong className="text-ink">
                    {data.dbIntegrity.missingTables.length === 0 ? "لا يوجد — البنية مكتملة" : data.dbIntegrity.missingTables.join("، ")}
                  </strong>
                </p>
              </div>
            </div>
          )}

          {/* 7. Performance & Continuity */}
          {section === "performance" && (
            <div className="grid gap-2 sm:grid-cols-2">
              <KpiCard label="كمون الاستعلام الحالي" value={`${data.performance.dbLatencyMs} ms`} bad={data.performance.dbLatencyMs > 1200} />
              <KpiCard label="أعطال آخر ٢٤ ساعة" value={String(data.performance.faultsLast24h)} bad={data.performance.faultsLast24h >= 25} />
              <KpiCard label="ذاكرة العملية (RSS)" value={`${data.metrics.rssMb} MB`} />
              <KpiCard label="مدة التشغيل الحالية" value={`${data.metrics.uptimeSec} ث`} />
              <div className="rounded-2xl bg-sand/10 p-3 text-xs text-stone ring-1 ring-line sm:col-span-2">
                <p>محدد المعدل الموزع (Rate Limiter): <strong className="text-ink">{data.performance.rateLimiterMode} (جدول shield_rate_limits)</strong></p>
                <p>بيئة التشغيل: <strong dir="ltr" className="text-ink">{data.performance.vercelEnv} · Node {data.performance.nodeVersion}</strong></p>
                <p>الحد المعتمد لاستعلامات القاعدة: <strong className="text-ink">١٢ ثانية (statement_timeout / query_timeout)</strong></p>
              </div>
            </div>
          )}

          {/* 8. Security Scan Reports */}
          {section === "reports" && (
            <div className="grid gap-2">
              {data.reports.length === 0 ? (
                <EmptyBox text="لا توجد تقارير فحص سابقة." />
              ) : (
                data.reports.map((rep) => (
                  <div key={rep.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-sand/10 px-3 py-2.5 text-xs ring-1 ring-line">
                    <span className="font-bold text-ink">
                      {rep.overallStatus} · النتيجة {rep.score}/100
                    </span>
                    <span className="text-[11px] text-stone">
                      القاعدة: {rep.dbOk ? "متصلة" : "منقطعة"} ({rep.dbLatencyMs}ms) · {formatTime(rep.createdAt)}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}

          {/* 9. Vulnerabilities by Severity */}
          {section === "vulnerabilities" && (
            <div className="grid gap-3">
              <div className="flex flex-wrap gap-1.5">
                {(["الكل", ...SEVERITY_ORDER] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setSeverityFilter(lvl)}
                    className={cn(
                      "rounded-xl px-3 py-1.5 text-xs font-bold ring-1",
                      severityFilter === lvl
                        ? "bg-[#10233d] text-[#f0c014] ring-[#10233d]"
                        : "bg-white text-ink ring-line",
                    )}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
              {unifiedFindings.length === 0 ? (
                <EmptyBox text="لا توجد مشكلات مصنفة ضمن هذا المستوى حالياً." />
              ) : (
                unifiedFindings.map((item) => (
                  <article key={item.key} className="rounded-2xl bg-sand/10 p-3 ring-1 ring-line">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-2">
                        <span className={cn("rounded-lg px-2 py-0.5 text-[11px] font-bold", severityBadgeClass(item.severity))}>
                          {item.severity}
                        </span>
                        <span className="text-xs font-bold text-ink">{item.title}</span>
                      </span>
                      <span className="text-[11px] text-stone">
                        {item.sourceLabel} · {item.status}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-5 text-stone">{item.detail}</p>
                    <p className="mt-1 text-[11px] text-[#123a66]">النطاق المتأثر: {item.target}</p>
                  </article>
                ))
              )}
            </div>
          )}

          {/* 10. Proposed Repairs & 9-Stage Engine */}
          {section === "repairs" && (
            <div className="grid gap-3">
              <div className="rounded-2xl bg-[#10233d]/5 p-3 text-xs leading-5 text-stone ring-1 ring-line">
                <strong className="text-ink">مسار المحرك الإلزامي:</strong> {PIPELINE_STAGES.join(" ← ")}. كل موافقة مخصصة لمقترح واحد برمز فريد يُستهلك فوراً ولا يفتح أي تفويض لغيره.
              </div>
              {data.proposals.length === 0 ? (
                <EmptyBox text="لا توجد مقترحات إصلاح معلّقة أو مسجلة." />
              ) : (
                data.proposals.map((prop) => {
                  const stageIdx = proposalStageIndex(prop);
                  const isPending = prop.status === "pending";
                  const needsPin = prop.riskLevel !== "low";
                  return (
                    <article key={prop.id} className="grid gap-2.5 rounded-2xl bg-sand/10 p-3.5 ring-1 ring-line">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={cn("rounded-lg px-2 py-0.5 text-[11px] font-bold", severityBadgeClass(prop.severity))}>
                            {prop.severity}
                          </span>
                          <h3 className="text-sm font-bold text-ink">{prop.title}</h3>
                        </div>
                        <span className="rounded-lg bg-white px-2 py-0.5 text-[11px] font-bold text-ink ring-1 ring-line">
                          {prop.status === "pending"
                            ? "بانتظار موافقة المالك"
                            : prop.status === "executed"
                              ? "منفّذ ومختبر"
                              : prop.status === "rejected"
                                ? "مرفوض"
                                : prop.status === "rolled_back"
                                  ? "تم التراجع"
                                  : "معالج"}
                        </span>
                      </div>

                      {/* 9-stage visual progression */}
                      <div className="flex flex-wrap gap-1">
                        {PIPELINE_STAGES.map((stage, i) => (
                          <span
                            key={stage}
                            className={cn(
                              "rounded-md px-2 py-0.5 text-[10px] font-bold",
                              i <= stageIdx ? "bg-[#146c36]/15 text-[#146c36]" : "bg-white text-stone ring-1 ring-line",
                            )}
                          >
                            {i + 1}. {stage}
                          </span>
                        ))}
                      </div>

                      {/* All 9 required diagnostic attributes */}
                      <dl className="grid gap-1.5 rounded-xl bg-white p-3 text-xs ring-1 ring-line sm:grid-cols-2">
                        <div>
                          <dt className="font-bold text-ink">وصف المشكلة:</dt>
                          <dd className="text-stone">{prop.description}</dd>
                        </div>
                        <div>
                          <dt className="font-bold text-ink">السبب:</dt>
                          <dd className="text-stone">{prop.cause}</dd>
                        </div>
                        <div>
                          <dt className="font-bold text-ink">الدليل الفني:</dt>
                          <dd dir="ltr" className="text-start text-stone">{prop.evidence}</dd>
                        </div>
                        <div>
                          <dt className="font-bold text-ink">الخدمة أو الملف المتأثر:</dt>
                          <dd className="text-stone">{prop.affectedTarget}</dd>
                        </div>
                        <div>
                          <dt className="font-bold text-ink">الأثر على المستخدمين:</dt>
                          <dd className="text-stone">{prop.userImpact}</dd>
                        </div>
                        <div>
                          <dt className="font-bold text-ink">الحل المقترح:</dt>
                          <dd className="text-stone">{prop.proposedFix}</dd>
                        </div>
                        <div>
                          <dt className="font-bold text-ink">مخاطر التنفيذ:</dt>
                          <dd className="text-stone">{prop.executionRisk}</dd>
                        </div>
                        <div>
                          <dt className="font-bold text-ink">طريقة التراجع:</dt>
                          <dd className="text-stone">{prop.rollbackPlan}</dd>
                        </div>
                      </dl>

                      {prop.executionResult && (
                        <p className="rounded-xl bg-[#10233d]/10 px-3 py-2 text-xs font-bold text-[#10233d]">
                          النتيجة والتوثيق: {prop.executionResult}
                        </p>
                      )}

                      {isPending && (
                        <div className="grid gap-2 border-t border-line pt-2 sm:grid-cols-2">
                          <input
                            value={proposalNotes[prop.id] ?? ""}
                            onChange={(e) => setProposalNotes((p) => ({ ...p, [prop.id]: e.target.value }))}
                            placeholder="ملاحظة المالك (اختياري)"
                            className="h-10 rounded-xl bg-white px-3 text-xs ring-1 ring-line"
                          />
                          {needsPin && (
                            <input
                              value={proposalPins[prop.id] ?? ""}
                              onChange={(e) =>
                                setProposalPins((p) => ({
                                  ...p,
                                  [prop.id]: e.target.value.replace(/\D/g, "").slice(0, 6),
                                }))
                              }
                              type="password"
                              inputMode="numeric"
                              autoComplete="current-password"
                              placeholder="رمز المالك (6 أرقام للإجراء المؤثر)"
                              className="h-10 rounded-xl bg-white px-3 text-xs ring-1 ring-line"
                            />
                          )}
                          <div className="flex gap-2 sm:col-span-2">
                            <button
                              type="button"
                              disabled={busyId === prop.id}
                              onClick={() => void handleProposalDecision(prop, "approve")}
                              className="h-10 flex-1 rounded-xl bg-[#146c36] text-xs font-bold text-white disabled:opacity-50"
                            >
                              موافقة وتنفيذ هذا الإصلاح فقط
                            </button>
                            <button
                              type="button"
                              disabled={busyId === prop.id}
                              onClick={() => void handleProposalDecision(prop, "reject")}
                              className="h-10 rounded-xl bg-copper px-4 text-xs font-bold text-white disabled:opacity-50"
                            >
                              رفض
                            </button>
                          </div>
                        </div>
                      )}

                      {prop.status === "executed" && prop.rollbackAvailable && (
                        <div className="border-t border-line pt-2">
                          {rollbackPinId !== prop.id ? (
                            <button
                              type="button"
                              onClick={() => {
                                setRollbackPinId(prop.id);
                                setRollbackPin("");
                              }}
                              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white px-3 text-xs font-bold text-copper ring-1 ring-copper/40"
                            >
                              <RotateCcw className="size-3.5" />
                              التراجع عن هذا الإصلاح
                            </button>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                value={rollbackPin}
                                onChange={(e) => setRollbackPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                                type="password"
                                inputMode="numeric"
                                autoComplete="current-password"
                                placeholder="رمز المالك للتراجع"
                                className="h-9 flex-1 rounded-xl bg-white px-3 text-xs ring-1 ring-line"
                              />
                              <button
                                type="button"
                                disabled={busyId === `rb-${prop.id}`}
                                onClick={() => void handleRollback(prop.id)}
                                className="h-9 rounded-xl bg-copper px-3 text-xs font-bold text-white disabled:opacity-50"
                              >
                                تأكيد التراجع
                              </button>
                              <button
                                type="button"
                                onClick={() => setRollbackPinId("")}
                                className="h-9 rounded-xl bg-white px-3 text-xs font-bold text-ink ring-1 ring-line"
                              >
                                إلغاء
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </div>
          )}

          {/* 11. Owner Approvals Log */}
          {section === "approvals" && (
            <div className="grid gap-2">
              {data.approvals.length === 0 ? (
                <EmptyBox text="لا توجد قرارات مسجلة في سجل موافقات المالك بعد." />
              ) : (
                data.approvals.map((apr) => (
                  <article key={apr.id} className="rounded-2xl bg-sand/10 p-3 text-xs ring-1 ring-line">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-ink">
                        {apr.code} · {apr.decision === "approved" ? "موافقة وتنفيذ" : apr.decision === "rejected" ? "رفض" : "تراجع"}
                      </span>
                      <span className="text-[11px] text-stone">{formatTime(apr.createdAt)}</span>
                    </div>
                    <p className="mt-1 text-stone">{apr.result}</p>
                    {apr.note && <p className="mt-0.5 text-[11px] text-[#123a66]">ملاحظة: {apr.note}</p>}
                  </article>
                ))
              )}
            </div>
          )}

          {/* 12. Security Audit Ledger */}
          {section === "audit" && (
            <div className="grid gap-1.5">
              {data.auditLog.length === 0 ? (
                <EmptyBox text="سجل التدقيق الأمني فارغ." />
              ) : (
                data.auditLog.map((entry) => (
                  <div key={entry.id} className="rounded-2xl bg-sand/10 px-3 py-2 text-xs ring-1 ring-line">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-ink">
                        {entry.ok ? "✓" : "✕"} {entry.action}
                        {entry.target ? ` (${entry.target})` : ""}
                      </span>
                      <span className="text-[11px] text-stone">{formatTime(entry.createdAt)}</span>
                    </div>
                    {entry.detail && <p className="mt-0.5 text-[11px] text-stone">{entry.detail}</p>}
                  </div>
                ))
              )}
            </div>
          )}

          {/* 13. Backup & Restore Verification */}
          {section === "backups" && (
            <div className="grid gap-3">
              <div className="rounded-2xl bg-sand/10 p-3 ring-1 ring-line">
                <p className="text-xs font-bold text-ink">إنشاء لقطة تحقق احتياطية مشفّرة (SHA-256)</p>
                <p className="mt-1 text-[11px] leading-5 text-stone">
                  يُنشئ بصمة سلامة غير متلفة للجداول الـ ١٣ الأساسية بدون تعديل أو حذف بيانات، مع دعم اختبار الجاهزية للاستعادة (Dry-Run Restore). للنسخ اللحظي السحابي راجع Neon Console PITR.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <input
                    value={backupPin}
                    onChange={(e) => setBackupPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    type="password"
                    inputMode="numeric"
                    autoComplete="current-password"
                    placeholder="رمز المالك (6 أرقام)"
                    className="h-10 min-w-44 flex-1 rounded-xl bg-white px-3 text-xs ring-1 ring-line"
                  />
                  <button
                    type="button"
                    disabled={busyId === "backup-create" || backupPin.length !== 6}
                    onClick={() => void handleCreateBackup()}
                    className="h-10 rounded-xl bg-[#10233d] px-4 text-xs font-bold text-white disabled:opacity-50"
                  >
                    إنشاء لقطة تحقق الآن
                  </button>
                </div>
              </div>

              {data.backups.length === 0 ? (
                <EmptyBox text="لم تُنشأ أي لقطة تحقق احتياطية بعد." />
              ) : (
                data.backups.map((snap) => (
                  <article key={snap.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-sand/10 p-3 text-xs ring-1 ring-line">
                    <div>
                      <p className="font-bold text-ink">
                        {snap.id} · {snap.tableCount} جدول · {snap.rowCount} صف ({formatBytes(snap.byteSize)})
                      </p>
                      <p dir="ltr" className="mt-0.5 text-start text-[11px] text-stone">
                        SHA-256: {snap.sha256.slice(0, 18)}…
                      </p>
                      <p className="mt-0.5 text-[11px] text-stone">
                        الإنشاء: {formatTime(snap.createdAt)}
                        {snap.verifiedAt ? ` · آخر اختبار: ${formatTime(snap.verifiedAt)}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold",
                          snap.verifiedOk ? "bg-[#146c36]/15 text-[#146c36]" : "bg-copper/15 text-copper",
                        )}
                      >
                        <CheckCircle2 className="size-3.5" />
                        {snap.verifiedOk ? "جاهزة" : "تحتاج فحص"}
                      </span>
                      <button
                        type="button"
                        disabled={busyId === `verify-${snap.id}`}
                        onClick={() => void handleVerifyBackup(snap.id)}
                        className="h-9 rounded-xl bg-white px-3 text-xs font-bold text-ink ring-1 ring-line disabled:opacity-50"
                      >
                        اختبار الاستعادة
                      </button>
                    </div>
                  </article>
                ))
              )}
            </div>
          )}

          {/* 14. Tiered Shield Controls, Secrets Rotation, 2FA, Channels & Special Power */}
          {section === "controls" && (
            <div className="grid gap-4">
              {/* Alert Channels & Watchdog Status */}
              <div className="rounded-2xl bg-sand/10 p-3 ring-1 ring-line">
                <p className="text-xs font-bold text-ink">قنوات الإنذار الفوري والحارس الخارجي (Watchdog)</p>
                <div className="mt-2 grid gap-2 text-xs sm:grid-cols-3">
                  <div className="rounded-xl bg-white/75 p-2.5 ring-1 ring-line">
                    <p className="font-bold text-ink">إشعارات التطبيق (Push)</p>
                    <p className="mt-0.5 text-[11px] text-[#146c36]">{data.tiered.channels.push}</p>
                  </div>
                  <div className="rounded-xl bg-white/75 p-2.5 ring-1 ring-line">
                    <p className="font-bold text-ink">تلغرام (Telegram Bot)</p>
                    <p className="mt-0.5 text-[11px] text-stone">{data.tiered.channels.telegram}</p>
                  </div>
                  <div className="rounded-xl bg-white/75 p-2.5 ring-1 ring-line">
                    <p className="font-bold text-ink">البريد الإلكتروني (Email)</p>
                    <p className="mt-0.5 text-[11px] text-stone">{data.tiered.channels.email}</p>
                  </div>
                </div>
                <p className="mt-2 text-[11px] text-stone">
                  نقطة الحارس الخارجي: <span dir="ltr" className="font-mono font-bold text-ink">/api/shield/watchdog</span> ·
                  آخر نبضة: {formatTime(data.tiered.runtime.lastWatchdogAt)} ·
                  آخر نسخ مشفّر (كل ٦ ساعات): {formatTime(data.tiered.runtime.lastAutoBackupAt)}
                </p>
              </div>

              {/* Special Power Controls (Safaa Exclusive) */}
              <div className="rounded-2xl bg-[#10233d] p-4 text-white">
                <p className="text-xs font-bold text-[#f0c014]">صلاحية الرمز الخاص (التشغيل / الإيقاف المؤقت / الإطفاء النهائي)</p>
                <p className="mt-1 text-[11px] leading-5 text-white/80">
                  التشغيل والإيقاف المؤقت يحفظان كافة البيانات ويستجيبان فوراً للرمز الخاص. الإطفاء النهائي يتطلب الرمز الخاص + رمز 2FA ويمنح مهلة إلغاء ١٠ دقائق مع نسخة احتياطية مشفّرة كاملة قبل الإغلاق.
                </p>
                <div className="mt-3 grid gap-2 sm:grid-cols-3">
                  <input
                    value={specialCodeInput}
                    onChange={(e) => setSpecialCodeInput(e.target.value)}
                    type="password"
                    autoComplete="off"
                    placeholder="الرمز الخاص (SHIELD_SPECIAL_CODE)"
                    className="h-10 rounded-xl bg-white px-3 text-xs text-ink"
                  />
                  <input
                    value={specialTotpInput}
                    onChange={(e) => setSpecialTotpInput(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    type="text"
                    inputMode="numeric"
                    placeholder="رمز 2FA (٦ أرقام للإطفاء النهائي)"
                    className="h-10 rounded-xl bg-white px-3 text-xs text-ink"
                  />
                  <input
                    value={pauseReasonInput}
                    onChange={(e) => setPauseReasonInput(e.target.value)}
                    type="text"
                    placeholder="سبب الإيقاف المؤقت (اختياري)"
                    className="h-10 rounded-xl bg-white px-3 text-xs text-ink"
                  />
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyId === "power-start"}
                    onClick={() => void handleSpecialPower("start")}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#146c36] px-4 text-xs font-bold text-white disabled:opacity-50"
                  >
                    <PlayCircle className="size-4" />
                    تشغيل التطبيق
                  </button>
                  <button
                    type="button"
                    disabled={busyId === "power-pause"}
                    onClick={() => void handleSpecialPower("pause")}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#b47b07] px-4 text-xs font-bold text-white disabled:opacity-50"
                  >
                    <PauseCircle className="size-4" />
                    إيقاف مؤقت (حفظ البيانات)
                  </button>
                  <button
                    type="button"
                    disabled={busyId === "power-shutdown"}
                    onClick={() => void handleSpecialPower("shutdown")}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#9f1d1d] px-4 text-xs font-bold text-white disabled:opacity-50"
                  >
                    <PowerOff className="size-4" />
                    إطفاء نهائي (مهلة ١٠ دقائق)
                  </button>
                </div>
              </div>

              {/* Secrets Readiness & First-Time Initialization */}
              <div className="rounded-2xl bg-sand/10 p-3 ring-1 ring-line">
                <p className="text-xs font-bold text-ink">جاهزية الأسرار المشفّرة (Argon2id + 2FA) والتهيئة الأولى</p>
                <div className="mt-2 grid gap-2 text-[11px] sm:grid-cols-4">
                  <div className="rounded-xl bg-white/80 p-2 ring-1 ring-line">
                    <p className="font-bold text-ink">رمز الدرع الرئيسي</p>
                    <p className={data.tiered.secrets.masterConfigured ? "text-[#146c36]" : "text-copper"}>
                      {data.tiered.secrets.masterConfigured ? "مُهيأ ومحمي بـ Argon2id" : "غير مهيأ بعد"}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white/80 p-2 ring-1 ring-line">
                    <p className="font-bold text-ink">الرمز الخاص (صفاء)</p>
                    <p className={data.tiered.secrets.specialConfigured ? "text-[#146c36]" : "text-copper"}>
                      {data.tiered.secrets.specialConfigured ? "مُهيأ ومحمي بـ Argon2id" : "غير مهيأ بعد"}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white/80 p-2 ring-1 ring-line">
                    <p className="font-bold text-ink">مفتاح الاسترجاع</p>
                    <p className={data.tiered.secrets.recoveryConfigured ? "text-[#146c36]" : "text-copper"}>
                      {data.tiered.secrets.recoveryConfigured ? "مُهيأ" : "غير مهيأ بعد"}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white/80 p-2 ring-1 ring-line">
                    <p className="font-bold text-ink">المصادقة الثنائية 2FA</p>
                    <p className={data.tiered.secrets.totpConfigured ? "text-[#146c36]" : "text-copper"}>
                      {data.tiered.secrets.totpConfigured ? "مفعّلة (TOTP 6 أرقام)" : "غير مفعّلة"}
                    </p>
                  </div>
                </div>

                {(!data.tiered.secrets.masterConfigured ||
                  !data.tiered.secrets.specialConfigured ||
                  !data.tiered.secrets.recoveryConfigured) && (
                  <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
                    <select
                      value={initSecretKind}
                      onChange={(e) => setInitSecretKind(e.target.value as "master_code" | "special_code" | "recovery_key")}
                      className="h-9 rounded-xl bg-white px-3 text-xs ring-1 ring-line"
                    >
                      {!data.tiered.secrets.masterConfigured && <option value="master_code">رمز الدرع الرئيسي</option>}
                      {!data.tiered.secrets.specialConfigured && <option value="special_code">الرمز الخاص</option>}
                      {!data.tiered.secrets.recoveryConfigured && <option value="recovery_key">مفتاح الاسترجاع</option>}
                    </select>
                    <input
                      value={initSecretValue}
                      onChange={(e) => setInitSecretValue(e.target.value)}
                      type="password"
                      autoComplete="new-password"
                      placeholder="أدخل الرمز الجديد (٨ أحرف/أرقام فأكثر)"
                      className="h-9 min-w-52 flex-1 rounded-xl bg-white px-3 text-xs ring-1 ring-line"
                    />
                    <button
                      type="button"
                      disabled={busyId === "init-secret"}
                      onClick={() => void handleInitSecret()}
                      className="h-9 rounded-xl bg-[#10233d] px-4 text-xs font-bold text-white disabled:opacity-50"
                    >
                      حفظ وتشفير Argon2id
                    </button>
                  </div>
                )}

                {!data.tiered.secrets.totpConfigured && (
                  <div className="mt-3 border-t border-line pt-3">
                    <button
                      type="button"
                      disabled={busyId === "init-totp"}
                      onClick={() => void handleEnableTotp()}
                      className="h-9 rounded-xl bg-[#146c36] px-4 text-xs font-bold text-white disabled:opacity-50"
                    >
                      توليد وتفعيل مفتاح 2FA الآن
                    </button>
                  </div>
                )}

                {newTotpProvision && (
                  <div className="mt-3 rounded-xl bg-[#10233d] p-3 text-xs text-white">
                    <p className="font-bold text-[#f0c014]">مفتاح المصادقة الثنائية (يُعرض مرة واحدة فقط — احفظه الآن):</p>
                    <p dir="ltr" className="mt-1 select-all font-mono text-sm font-bold text-white">
                      {newTotpProvision.secret}
                    </p>
                    <p dir="ltr" className="mt-1 break-all font-mono text-[10px] text-white/75">
                      {newTotpProvision.otpauthUri}
                    </p>
                  </div>
                )}
              </div>

              {/* Rotate / Recover Master or Special Code */}
              <div className="rounded-2xl bg-sand/10 p-3 ring-1 ring-line">
                <p className="text-xs font-bold text-ink">تغيير رمز الدرع / الرمز الخاص أو استرجاعه (عبر 2FA)</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <select
                    value={rotateKind}
                    onChange={(e) => {
                      const val = e.target.value as "master_code" | "special_code";
                      setRotateKind(val);
                      if (val === "special_code") setRotateViaRecovery(false);
                    }}
                    className="h-10 rounded-xl bg-white px-3 text-xs ring-1 ring-line"
                  >
                    <option value="master_code">تغيير/استرجاع رمز الدرع الرئيسي</option>
                    <option value="special_code">تغيير الرمز الخاص</option>
                  </select>
                  {rotateKind === "master_code" && (
                    <label className="flex h-10 items-center gap-2 rounded-xl bg-white px-3 text-xs ring-1 ring-line">
                      <input
                        type="checkbox"
                        checked={rotateViaRecovery}
                        onChange={(e) => setRotateViaRecovery(e.target.checked)}
                      />
                      نسيت رمز الدرع الرئيسي (استخدام مفتاح الاسترجاع)
                    </label>
                  )}
                  <input
                    value={rotateCurrentInput}
                    onChange={(e) => setRotateCurrentInput(e.target.value)}
                    type="password"
                    autoComplete="off"
                    placeholder={rotateViaRecovery ? "مفتاح الاسترجاع (SHIELD_RECOVERY_KEY)" : "الرمز الحالي"}
                    className="h-10 rounded-xl bg-white px-3 text-xs ring-1 ring-line"
                  />
                  <input
                    value={rotateTotpInput}
                    onChange={(e) => setRotateTotpInput(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    type="text"
                    inputMode="numeric"
                    placeholder="رمز 2FA من تطبيق المصادقة (٦ أرقام)"
                    className="h-10 rounded-xl bg-white px-3 text-xs ring-1 ring-line"
                  />
                  <input
                    value={rotateNextInput}
                    onChange={(e) => setRotateNextInput(e.target.value)}
                    type="password"
                    autoComplete="new-password"
                    placeholder="الرمز الجديد (٨ أحرف/أرقام فأكثر)"
                    className="h-10 rounded-xl bg-white px-3 text-xs ring-1 ring-line sm:col-span-2"
                  />
                  <button
                    type="button"
                    disabled={busyId === "rotate-secret"}
                    onClick={() => void handleRotateSecret()}
                    className="h-10 rounded-xl bg-[#10233d] px-4 text-xs font-bold text-white disabled:opacity-50 sm:col-span-2"
                  >
                    تأكيد التغيير الفوري وحفظ Argon2id
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function KpiCard({ label, value, bad = false }: { label: string; value: string; bad?: boolean }) {
  return (
    <div className="rounded-2xl bg-sand/10 p-3 ring-1 ring-line">
      <p className="text-[11px] text-stone">{label}</p>
      <p className={cn("mt-1 text-base font-bold tabular-nums", bad ? "text-[#9f1d1d]" : "text-ink")}>{value}</p>
    </div>
  );
}

function EmptyBox({ text }: { text: string }) {
  return (
    <div className="rounded-2xl bg-sand/10 p-4 text-center text-xs text-stone ring-1 ring-line">{text}</div>
  );
}
