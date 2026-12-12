import { Link } from "@tanstack/react-router";
import { AlertTriangle, BadgeCheck, Clock3, ShieldAlert, Upload } from "lucide-react";
import { useCallback, useEffect, useState, type ChangeEvent } from "react";
import { normalizeDigits, validateIraqiNationalId } from "@/lib/captain-identity";
import { cn } from "@/lib/cn";
import { captainDeviceKey, deviceKey } from "@/lib/device-key";
import {
  formatGraceRemainingArabic,
  type OfficialIdStatusView,
} from "@/lib/official-id-guard";
import { readMyOfficialIdStatus, submitMyOfficialNationalId } from "@/lib/official-id";
import { isIraqiPhone, toIraqiPhone } from "@/lib/phone";

async function resolveRoleDeviceKey(phone: string, role: "customer" | "captain"): Promise<string> {
  if (role === "captain") {
    return captainDeviceKey(phone).catch(() => deviceKey("captain"));
  }
  return deviceKey("customer");
}

export function useOfficialIdStatus(
  phoneRaw: string,
  role: "customer" | "captain" = "customer",
  enabled = true,
) {
  const cleanPhone = toIraqiPhone(phoneRaw);
  const [status, setStatus] = useState<OfficialIdStatusView | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!enabled || !isIraqiPhone(cleanPhone)) {
      setStatus(null);
      return;
    }
    setLoading(true);
    try {
      const key = await resolveRoleDeviceKey(cleanPhone, role);
      const res = await readMyOfficialIdStatus({ data: { phone: cleanPhone, deviceKey: key } });
      setStatus(res);
    } catch {
      /* ignore silent fallback when session not opened yet */
    } finally {
      setLoading(false);
    }
  }, [cleanPhone, role, enabled]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { status, loading, refresh, setStatus };
}

export function OfficialIdWarningBanner({
  status,
  compact = false,
  onNavigateProfile,
}: {
  status: OfficialIdStatusView | null;
  compact?: boolean;
  onNavigateProfile?: () => void;
}) {
  if (!status || !status.showWarning) return null;
  const blocked = status.blocked;

  return (
    <div
      role="alert"
      className={cn(
        "rounded-2xl p-3.5 text-start shadow-xs ring-1",
        blocked
          ? "bg-[#9f1d1d] text-white ring-[#9f1d1d]"
          : "bg-[#fff6dc] text-[#4c3300] ring-[#c89612]",
        compact && "p-3",
      )}
    >
      <div className="flex items-start gap-2.5">
        {blocked ? (
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-[#f0c014]" />
        ) : (
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-[#a56f00]" />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-extrabold leading-5">{status.warningTitle}</p>
          <p className={cn("mt-1 text-xs leading-5", blocked ? "text-white/95" : "text-[#5a3d00]")}>
            {status.warningBody}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <Link
              to="/settings"
              onClick={() => onNavigateProfile?.()}
              className={cn(
                "harfaa-tap inline-flex h-9 items-center justify-center rounded-xl px-3.5 text-xs font-bold",
                blocked
                  ? "bg-[#f0c014] text-[#10233d]"
                  : "bg-[#10233d] text-white",
              )}
            >
              {status.phase === "CAPTAIN_ID_REQUIRED"
                ? "إرفاق الرقم الوطني وفتح الحساب"
                : "إكمال التسجيل ورفع الرقم الوطني"}
            </Link>
            {!blocked && status.remainingMs > 0 && (
              <span className="inline-flex items-center gap-1 rounded-xl bg-white/80 px-2.5 py-1 text-[11px] font-bold text-[#4c3300] ring-1 ring-[#c89612]/40">
                <Clock3 className="size-3.5" />
                المتبقي: {formatGraceRemainingArabic(status.remainingMs)}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function OfficialNationalIdSection({
  phone,
  role,
  initialNationalId = "",
  harfaaCode = "",
  onUpdated,
}: {
  phone: string;
  role: "customer" | "captain";
  initialNationalId?: string;
  harfaaCode?: string;
  onUpdated?: (next: OfficialIdStatusView) => void;
}) {
  const cleanPhone = toIraqiPhone(phone);
  const registered = role === "captain" && isIraqiPhone(cleanPhone);
  const { status, loading, setStatus } = useOfficialIdStatus(cleanPhone, role, registered);

  const [nationalId, setNationalId] = useState(initialNationalId);
  const [imagePath, setImagePath] = useState("");
  const [imageName, setImageName] = useState("");
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    if (initialNationalId && !nationalId) {
      setNationalId(normalizeDigits(initialNationalId).slice(0, 12));
    }
  }, [initialNationalId, nationalId]);

  if (!registered) return null;

  async function onPickNationalIdImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    if (file.size > 5 * 1024 * 1024) {
      setFeedback({ kind: "err", text: "حجم صورة البطاقة الوطنية يتجاوز 5MB." });
      return;
    }
    setUploading(true);
    try {
      const key = await resolveRoleDeviceKey(cleanPhone, role);
      const fd = new FormData();
      fd.set("phone", cleanPhone);
      fd.set("deviceKey", key);
      fd.set("slot", "national_id");
      fd.set("file", file);

      const res = await fetch("/api/verification-upload", {
        method: "POST",
        body: fd,
        credentials: "same-origin",
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        storagePath?: string;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.storagePath) {
        throw new Error(json.error || "تعذر رفع صورة البطاقة الوطنية.");
      }
      setImagePath(json.storagePath);
      setImageName(file.name);
      setFeedback({ kind: "ok", text: "تم رفع صورة البطاقة الوطنية بنجاح إلى الخزنة السرية." });
    } catch (reason) {
      setFeedback({
        kind: "err",
        text: reason instanceof Error ? reason.message : "تعذر رفع صورة البطاقة الوطنية.",
      });
    } finally {
      setUploading(false);
    }
  }

  async function onSubmitNationalId() {
    setFeedback(null);
    const idCheck = validateIraqiNationalId(nationalId);
    if (!idCheck.ok) {
      setFeedback({ kind: "err", text: idCheck.issue });
      return;
    }
    if (!imagePath) {
      setFeedback({ kind: "err", text: "يرجى رفع صورة البطاقة الوطنية (JPG أو PNG أو WEBP) أولاً." });
      return;
    }
    setSubmitting(true);
    try {
      const key = await resolveRoleDeviceKey(cleanPhone, role);
      const next = await submitMyOfficialNationalId({
        data: {
          phone: cleanPhone,
          deviceKey: key,
          nationalId: idCheck.clean,
          nationalIdImagePath: imagePath,
        },
      });
      setStatus(next);
      onUpdated?.(next);
      setFeedback({
        kind: "ok",
        text: "تم استلام الرقم الوطني وصورة البطاقة الوطنية بنجاح. حسابك مفعّل للطلبات.",
      });
    } catch (reason) {
      setFeedback({
        kind: "err",
        text: reason instanceof Error ? reason.message : "تعذر حفظ الرقم الوطني.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  const phase = status?.phase ?? "CAPTAIN_ID_REQUIRED";
  const isDone = phase === "COMPLETED" || phase === "FOREIGN_EXEMPT";
  const isBlocked = phase === "BLOCKED_EXPIRED" || phase === "CAPTAIN_ID_REQUIRED";
  const isCaptainRequired = phase === "CAPTAIN_ID_REQUIRED";
  const isTeamAllowed = phase === "TEAM_ALLOWED";

  return (
    <section
      id="official-national-id"
      className={cn(
        "rounded-[1.5rem] bg-paper p-4 text-ink shadow-sm ring-1",
        isBlocked
          ? "ring-[#9f1d1d]"
          : status?.showWarning
            ? "ring-[#c89612]"
            : "ring-line",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-ink">الرقم الوطني ورمز التعريف (خاص بالكابتن فقط)</h3>
          <p className="mt-0.5 text-xs leading-5 text-stone">
            يظهر في ملفك الشخصي وحده، ومشفر بالكامل إلى جانب رمز التعريف الخاص بك ككابتن ولا يراه أي مستخدم آخر.
          </p>
        </div>
        {status && (
          <span
            className={cn(
              "shrink-0 rounded-full px-3 py-1 text-[11px] font-bold",
              isDone
                ? "bg-[#146c36] text-white"
                : isTeamAllowed
                  ? "bg-[#123a66] text-white"
                  : isBlocked
                    ? "bg-[#9f1d1d] text-white"
                    : "bg-[#f0c014] text-[#10233d]",
            )}
          >
            {isDone
              ? "مكتمل وموثّق ✓"
              : isTeamAllowed
                ? "مسموح من فريق حرفة ✓"
                : isCaptainRequired
                  ? "مطلوب الرقم الوطني لفتح الحساب"
                  : "بانتظار الرقم الوطني"}
          </span>
        )}
      </div>

      {harfaaCode && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-2xl bg-[#10233d] px-3.5 py-2.5 text-white">
          <span className="text-xs font-bold text-white/85">رمز التعريف الخاص بالكابتن</span>
          <span dir="ltr" className="font-mono text-sm font-extrabold tracking-wider text-[#f0c014]">
            {harfaaCode}
          </span>
        </div>
      )}

      {loading && !status && (
        <p className="mt-3 text-xs text-stone">جاري التحقق من حالة التسجيل الرسمي…</p>
      )}

      {status?.showWarning && (
        <div
          role="alert"
          className={cn(
            "mt-3 rounded-2xl p-3 text-xs leading-5 ring-1",
            isBlocked
              ? "bg-[#9f1d1d] text-white ring-[#9f1d1d]"
              : "bg-[#fff6dc] text-[#4c3300] ring-[#c89612]/60",
          )}
        >
          <p className="flex items-center gap-1.5 text-sm font-extrabold">
            {isBlocked ? (
              <ShieldAlert className="size-4 shrink-0 text-[#f0c014]" />
            ) : (
              <AlertTriangle className="size-4 shrink-0 text-[#a56f00]" />
            )}
            <span>{status.warningTitle}</span>
          </p>
          <p className="mt-1">{status.warningBody}</p>
        </div>
      )}

      {isTeamAllowed && status && (
        <div className="mt-3 rounded-2xl bg-[#123a66]/10 p-3 text-xs leading-5 text-[#123a66] ring-1 ring-[#123a66]/20">
          <p className="font-bold">{status.warningTitle}</p>
          <p className="mt-0.5">{status.warningBody}</p>
        </div>
      )}

      {isDone && status ? (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-[#146c36]/10 px-3.5 py-3 text-xs font-bold text-[#146c36] ring-1 ring-[#146c36]/20">
          <div className="flex items-center gap-2">
            <BadgeCheck className="size-5 shrink-0" />
            <div>
              <p>
                {phase === "FOREIGN_EXEMPT"
                  ? "تم التوثيق المعتمد للإقامة الأجنبية."
                  : "تم إكمال التسجيل الرسمي ورفع الرقم الوطني."}
              </p>
              {status.maskedNationalId && (
                <p dir="ltr" className="mt-0.5 font-mono text-[11px] text-[#10233d]">
                  {status.maskedNationalId}
                </p>
              )}
            </div>
          </div>
          <span className="rounded-lg bg-[#146c36] px-2.5 py-1 text-[11px] text-white">
            ساري المفعول
          </span>
        </div>
      ) : (
        <div className="mt-3 grid gap-2.5 border-t border-line/70 pt-3">
          <label className="grid gap-1 text-xs font-bold">
            <span>الرقم الوطني (١٢ رقماً — البطاقة الوطنية الموحدة)</span>
            <input
              value={nationalId}
              onChange={(e) => setNationalId(normalizeDigits(e.target.value).slice(0, 12))}
              inputMode="numeric"
              dir="ltr"
              placeholder="199512345678"
              className="h-11 rounded-xl bg-sand/50 px-3 text-sm font-bold tracking-widest outline-none ring-1 ring-line focus:ring-[#146c36]"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-sand/40 px-3.5 py-2.5 ring-1 ring-line/70">
            <div className="min-w-0">
              <p className="text-xs font-bold text-ink">صورة البطاقة الوطنية (إلزامية)</p>
              <p className="truncate text-[11px] text-stone">
                {imagePath
                  ? `تم الرفع بنجاح${imageName ? ` (${imageName})` : ""}`
                  : "JPG أو PNG أو WEBP بحد أقصى 5MB — محفوظة بمجلد سري مشفر"}
              </p>
            </div>
            <label className="harfaa-tap inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#123a66] px-3 py-2 text-xs font-bold text-white">
              <Upload className="size-3.5" />
              <span>{uploading ? "جاري الرفع…" : imagePath ? "تغيير الصورة" : "رفع البطاقة"}</span>
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                disabled={uploading || submitting}
                onChange={(e) => void onPickNationalIdImage(e)}
                className="hidden"
              />
            </label>
          </div>

          <button
            type="button"
            disabled={uploading || submitting}
            onClick={() => void onSubmitNationalId()}
            className="harfaa-tap inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#146c36] text-sm font-bold text-white shadow-sm disabled:opacity-50"
          >
            {submitting ? "جاري حفظ الرقم الوطني…" : "حفظ وإكمال التسجيل الرسمي"}
          </button>

          {feedback && (
            <p
              role={feedback.kind === "err" ? "alert" : "status"}
              className={cn(
                "rounded-xl px-3 py-2 text-xs font-bold leading-5",
                feedback.kind === "ok"
                  ? "bg-[#146c36]/10 text-[#146c36]"
                  : "bg-[#9f1d1d]/10 text-[#9f1d1d]",
              )}
            >
              {feedback.text}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
