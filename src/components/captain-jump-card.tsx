import { BellRing, CheckCircle2, ShieldAlert, Smartphone, Zap } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { tradeById } from "@/data/catalog";
import { primeAudio } from "@/lib/chime";
import { cn } from "@/lib/cn";
import { buildNewOrderFx, emitOrderFx, resetOrderFxDedupe } from "@/lib/order-fx";
import type { CaptainProfile } from "@/lib/store";
import {
  enableCaptainPush,
  readNativeJumpStatus,
  requestNativeJumpPermission,
  syncNativePushToken,
  triggerJumpTest,
  type NativeJumpStatus,
} from "@/lib/wake-push";

export function CaptainJumpCard({ captain, defaultOpen }: { captain: CaptainProfile; defaultOpen?: boolean }) {
  const [status, setStatus] = useState<NativeJumpStatus>(() => readNativeJumpStatus());
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [note, setNote] = useState("");
  const tradeName = tradeById(captain.tradeId)?.name ?? "طلب حرفة";

  const refresh = useCallback(async () => {
    const next = readNativeJumpStatus();
    setStatus(next);
    if (next.runtime !== "web" && captain.phone) {
      await syncNativePushToken({
        phone: captain.phone,
        tradeId: captain.tradeId,
        cityId: captain.cityId,
        role: "captain",
      }).catch(() => false);
      setStatus(readNativeJumpStatus());
    }
  }, [captain.cityId, captain.phone, captain.tradeId]);

  useEffect(() => {
    void refresh();
    const onRefresh = () => {
      void refresh();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("harfaa:native-token", onRefresh);
    window.addEventListener("harfaa:app-resume", onRefresh);
    window.addEventListener("focus", onRefresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("harfaa:native-token", onRefresh);
      window.removeEventListener("harfaa:app-resume", onRefresh);
      window.removeEventListener("focus", onRefresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  const androidReady =
    status.runtime === "android-app" &&
    status.notifications &&
    status.fullScreen &&
    status.overlay &&
    status.batteryUnrestricted;
  const iosReady = status.runtime === "ios-app" && status.notifications;
  const webReady = status.runtime === "web" && status.notifications;
  const fullyReady = androidReady || iosReady || webReady;

  async function enableAll() {
    setBusy(true);
    setNote("");
    try {
      const result = await enableCaptainPush(captain, false);
      await refresh();
      if (result === "on") {
        setNote("تم تفعيل التنبيه الفوري بنجاح.");
      } else {
        setNote(result);
      }
    } finally {
      setBusy(false);
    }
  }

  async function runTestJump() {
    setTesting(true);
    setNote("");
    try {
      await primeAudio();
      resetOrderFxDedupe();
      emitOrderFx(
        buildNewOrderFx({
          orderId: `jump-test-${Date.now()}`,
          tradeName,
          customerName: "اختبار القفز الفوري",
          isSubOrder: false,
          role: "captain",
        }),
      );
      const mode = await triggerJumpTest(tradeName);
      if (mode === "android-jump") {
        setNote("تم إرسال قفزة طلب فورية على شاشة الأندرويد.");
      } else if (mode === "ios-jump") {
        setNote("تم إرسال تنبيه عاجل (Time-Sensitive) على الآيفون.");
      } else {
        setNote("تم تشغيل اختبار القفزة الفوري على جهازك.");
      }
    } finally {
      setTesting(false);
    }
  }

  return (
    <details
      open={defaultOpen ?? !fullyReady}
      className="group mt-3 overflow-hidden rounded-2xl bg-[#10233d] text-white shadow-sm ring-1 ring-[#f0c014]/35"
    >
      <summary className="harfaa-tap flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-2.5">
          <span
            className={cn(
              "grid size-9 shrink-0 place-items-center rounded-xl",
              fullyReady ? "bg-[#146c36] text-white" : "bg-[#f0c014] text-[#10233d]",
            )}
          >
            <Zap className="size-4" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-bold">ميزة القفز الفوري للطلبات</span>
            <span className="block truncate text-[11px] text-white/75">
              {fullyReady
                ? "جاهزة · يظهر الطلب الجديد حتى لو الهاتف مقفل أو داخل تطبيق آخر"
                : "فعّل الصلاحيات لتقفز طلبات حرفة فوراً فوق شاشة القفل والتطبيقات"}
            </span>
          </span>
        </span>
        <span
          className={cn(
            "shrink-0 rounded-xl px-2.5 py-1 text-[11px] font-bold",
            fullyReady ? "bg-[#146c36] text-white" : "bg-[#f0c014]/20 text-[#f0c014]",
          )}
        >
          {fullyReady ? "جاهز ✓" : "تفعيل"}
        </span>
      </summary>

      <div className="space-y-2.5 border-t border-white/10 bg-[#152d4f] px-4 py-3.5 text-xs">
        {status.runtime === "android-app" && (
          <div className="grid gap-2">
            <JumpRow
              label="إشعارات الطلبات العاجلة"
              ok={status.notifications}
              actionLabel="تفعيل"
              onAction={() => requestNativeJumpPermission("notifications")}
            />
            <JumpRow
              label="القفز فوق شاشة القفل (ملء الشاشة)"
              ok={status.fullScreen}
              actionLabel="فتح الإذن"
              onAction={() => requestNativeJumpPermission("fullScreen")}
            />
            <JumpRow
              label="الظهور فوق التطبيقات الأخرى (القفز)"
              ok={status.overlay}
              actionLabel="تفعيل القفز"
              onAction={() => requestNativeJumpPermission("overlay")}
            />
            <JumpRow
              label="استثناء توفير البطارية بالخلفية"
              ok={status.batteryUnrestricted}
              actionLabel="استثناء"
              onAction={() => requestNativeJumpPermission("battery")}
            />
            <JumpRow
              label="قناة FCM الفورية (عند إغلاق التطبيق)"
              ok={status.hasNativeToken}
              actionLabel="مزامنة"
              onAction={() => void enableAll()}
            />
          </div>
        )}

        {status.runtime === "ios-app" && (
          <div className="grid gap-2">
            <JumpRow
              label="التنبيهات العاجلة فوق شاشة القفل (Time-Sensitive)"
              ok={status.notifications}
              actionLabel="تفعيل"
              onAction={() => requestNativeJumpPermission("notifications")}
            />
            <JumpRow
              label="قناة APNs الفورية لآبل"
              ok={status.hasNativeToken}
              actionLabel="إعدادات الآيفون"
              onAction={() => requestNativeJumpPermission("fullScreen")}
            />
          </div>
        )}

        {status.runtime === "web" && (
          <div className="space-y-2">
            <JumpRow
              label="إشعارات الشاشة المقفلة (Web Push)"
              ok={status.notifications}
              actionLabel={busy ? "..." : "تفعيل الآن"}
              onAction={() => void enableAll()}
            />
            <p className="flex items-start gap-2 rounded-xl bg-white/5 px-3 py-2 text-[11px] leading-5 text-white/80">
              <Smartphone className="mt-0.5 size-4 shrink-0 text-[#f0c014]" />
              <span>
                للحصول على القفز الكامل فوق شاشة القفل وأثناء استخدام التطبيقات الأخرى، ثبّت تطبيق حرفة الرسمي من غوغل بلاي أو آب ستور.
              </span>
            </p>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            disabled={testing}
            onClick={() => void runTestJump()}
            className="harfaa-tap flex h-11 items-center justify-center gap-1.5 rounded-xl bg-[#f0c014] px-3 text-xs font-extrabold text-[#10233d] disabled:opacity-60"
          >
            <BellRing className="size-4 shrink-0" />
            <span>{testing ? "جارٍ الاختبار..." : "اختبار قفزة الطلب الآن"}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void enableAll()}
            className="harfaa-tap flex h-11 items-center justify-center gap-1.5 rounded-xl bg-[#146c36] px-3 text-xs font-bold text-white disabled:opacity-60"
          >
            <span>{busy ? "جارٍ التحديث..." : "تحديث الربط الفوري"}</span>
          </button>
        </div>

        {note && <p className="rounded-xl bg-black/25 px-3 py-2 text-[11px] font-semibold text-[#f0c014]">{note}</p>}
      </div>
    </details>
  );
}

function JumpRow({
  label,
  ok,
  actionLabel,
  onAction,
}: {
  label: string;
  ok: boolean;
  actionLabel: string;
  onAction: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-3 py-2">
      <span className="flex min-w-0 items-center gap-2">
        {ok ? (
          <CheckCircle2 className="size-4 shrink-0 text-[#34d399]" />
        ) : (
          <ShieldAlert className="size-4 shrink-0 text-[#f0c014]" />
        )}
        <span className="truncate font-semibold text-white/95">{label}</span>
      </span>
      {ok ? (
        <span className="shrink-0 text-[11px] font-bold text-[#34d399]">مفعّل</span>
      ) : (
        <button
          type="button"
          onClick={onAction}
          className="harfaa-tap shrink-0 rounded-lg bg-[#f0c014] px-2.5 py-1 text-[11px] font-extrabold text-[#10233d]"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
