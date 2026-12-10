import { saveNativePushToken, savePushSub, vapidPublic } from "@/lib/push-server";

export type NativeJumpStatus = {
  runtime: "android-app" | "ios-app" | "web";
  notifications: boolean;
  fullScreen: boolean;
  overlay: boolean;
  batteryUnrestricted: boolean;
  hasNativeToken: boolean;
};

type AndroidBridge = {
  incoming?: (title: string, body: string) => void;
  testJump?: (title: string, body: string) => void;
  getJumpStatus?: () => string;
  openFullScreenSettings?: () => void;
  openOverlaySettings?: () => void;
  requestBatteryExemption?: () => void;
  requestNotificationPermission?: () => void;
  getPushToken?: () => string;
  exitApp?: () => void;
};

type IosBridge = {
  messageHandlers?: {
    HarfaaBridge?: {
      postMessage: (msg: Record<string, unknown>) => void;
    };
  };
};

function androidBridge(): AndroidBridge | null {
  if (typeof window === "undefined") return null;
  const b = (window as unknown as { HarfaaAlert?: AndroidBridge }).HarfaaAlert;
  return b && typeof b === "object" ? b : null;
}

function iosBridge(): NonNullable<NonNullable<IosBridge["messageHandlers"]>["HarfaaBridge"]> | null {
  if (typeof window === "undefined") return null;
  const wk = (window as unknown as { webkit?: IosBridge }).webkit;
  return wk?.messageHandlers?.HarfaaBridge ?? null;
}

export function readNativeJumpStatus(): NativeJumpStatus {
  const webNotif = typeof Notification !== "undefined" && Notification.permission === "granted";
  const ab = androidBridge();
  if (ab) {
    try {
      const raw = ab.getJumpStatus?.();
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<NativeJumpStatus>;
        return {
          runtime: "android-app",
          notifications: Boolean(parsed.notifications),
          fullScreen: Boolean(parsed.fullScreen),
          overlay: Boolean(parsed.overlay),
          batteryUnrestricted: Boolean(parsed.batteryUnrestricted),
          hasNativeToken: Boolean(parsed.hasNativeToken || ab.getPushToken?.()),
        };
      }
    } catch {
      /* fallback */
    }
    return {
      runtime: "android-app",
      notifications: webNotif,
      fullScreen: true,
      overlay: false,
      batteryUnrestricted: false,
      hasNativeToken: Boolean(ab.getPushToken?.()),
    };
  }
  const ib = iosBridge();
  if (ib) {
    const cached = typeof window !== "undefined" ? (window as unknown as { __harfaaIosToken?: string }).__harfaaIosToken : "";
    return {
      runtime: "ios-app",
      notifications: webNotif || Boolean(cached),
      fullScreen: false,
      overlay: false,
      batteryUnrestricted: true,
      hasNativeToken: Boolean(cached),
    };
  }
  return {
    runtime: "web",
    notifications: webNotif,
    fullScreen: false,
    overlay: false,
    batteryUnrestricted: true,
    hasNativeToken: false,
  };
}

export function requestNativeJumpPermission(kind: "notifications" | "fullScreen" | "overlay" | "battery") {
  const ab = androidBridge();
  if (ab) {
    if (kind === "fullScreen") ab.openFullScreenSettings?.();
    else if (kind === "overlay") ab.openOverlaySettings?.();
    else if (kind === "battery") ab.requestBatteryExemption?.();
    else ab.requestNotificationPermission?.();
    return true;
  }
  const ib = iosBridge();
  if (ib) {
    ib.postMessage({ action: kind === "notifications" ? "requestNotifications" : "openSettings" });
    return true;
  }
  return false;
}

export async function syncNativePushToken(who: { phone: string; tradeId?: string; cityId?: string; role?: "captain" | "customer" }) {
  if (typeof window === "undefined" || !who.phone) return false;
  const ab = androidBridge();
  const iosToken = (window as unknown as { __harfaaIosToken?: string }).__harfaaIosToken || "";
  const androidToken = ab?.getPushToken?.() || (window as unknown as { __harfaaAndroidToken?: string }).__harfaaAndroidToken || "";
  const token = androidToken || iosToken;
  const platform: "android" | "ios" | "" = androidToken ? "android" : iosToken ? "ios" : "";
  if (!token || !platform) return false;
  const { captainDeviceKey, deviceKey } = await import("@/lib/device-key");
  const key =
    who.role === "captain" || who.tradeId
      ? await captainDeviceKey(who.phone).catch(() => deviceKey("captain"))
      : deviceKey("customer");
  await saveNativePushToken({
    data: {
      token,
      platform,
      phone: who.phone,
      tradeId: who.tradeId ?? "",
      cityId: who.cityId ?? "",
      deviceKey: key,
    },
  });
  return true;
}

export async function triggerJumpTest(tradeName = "طلب حرفة تجريبي") {
  const title = "⚡ اختبار قفزة طلب حرفة";
  const body = `${tradeName} · هكذا يقفز الطلب الجديد فوراً على هاتفك للموافقة`;
  const ab = androidBridge();
  if (ab?.testJump) {
    ab.testJump(title, body);
    return "android-jump";
  }
  if (ab?.incoming) {
    ab.incoming(title, body);
    return "android-jump";
  }
  const ib = iosBridge();
  if (ib) {
    ib.postMessage({ action: "testJump", title, body });
    return "ios-jump";
  }
  await showJobNotice(title, body, "harfaa-jump-test").catch(() => undefined);
  return "web-jump";
}

function workerFor(kind: "captain" | "customer" | "owner") {
  if (kind === "captain") return { script: "/captain/sw.js", scope: "/captain" };
  if (kind === "owner") return { script: "/owner/sw.js", scope: "/owner" };
  return { script: "/sw.js", scope: "/" };
}

function kindOf(who: { tradeId?: string }, explicit?: "captain" | "customer" | "owner") {
  if (explicit) return explicit;
  if (typeof location !== "undefined" && location.pathname.startsWith("/owner")) return "owner" as const;
  if (who.tradeId || (typeof location !== "undefined" && location.pathname.startsWith("/captain"))) return "captain" as const;
  return "customer" as const;
}
function keyBytes(value: string) {
  const pad = "=".repeat((4 - (value.length % 4)) % 4);
  const raw = atob(value.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

export async function enableLivePush(
  who: { phone: string; tradeId?: string; cityId?: string },
  quiet = false,
  kind?: "captain" | "customer" | "owner",
) {
  if (typeof window === "undefined") return "هذا المتصفح ما يدعم تنبيه الشاشة المقفلة.";
  const syncedNative = await syncNativePushToken({
    phone: who.phone,
    tradeId: who.tradeId,
    cityId: who.cityId,
    role: kind === "captain" || who.tradeId ? "captain" : "customer",
  }).catch(() => false);
  if (syncedNative && (androidBridge() || iosBridge())) {
    if (!quiet) requestNativeJumpPermission("notifications");
    return "on";
  }
  if (!("Notification" in window)) return "هذا المتصفح ما يدعم تنبيه الشاشة المقفلة.";
  const iphone = /iPhone|iPad/.test(navigator.userAgent);
  const standalone = window.matchMedia("(display-mode: standalone)").matches || ("standalone" in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
  if (iphone && !standalone) {
    return "على آيفون: من مشاركة اختر إضافة إلى الشاشة الرئيسية، ثم افتح التطبيق من الأيقونة حتى يصل التنبيه والشاشة مقفلة.";
  }
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return "هذا الهاتف ما يدعم إيقاظ الشاشة المقفلة.";
  const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (permission !== "granted") return "ما انسمح بالإشعارات. فعّلها من إعدادات الهاتف للتطبيق.";
  try {
    const target = workerFor(kindOf(who, kind));
    const reg = await navigator.serviceWorker.register(target.script, { scope: target.scope, updateViaCache: "none" });
    await navigator.serviceWorker.ready;
    const owned = (await navigator.serviceWorker.getRegistration(target.scope)) ?? reg;
    const { publicKey } = await vapidPublic();
    const current = await owned.pushManager.getSubscription();
    const sub =
      current ??
      (await owned.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(publicKey),
      }));
    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) return "لم يكتمل الاشتراك. أعد المحاولة.";
    const resolvedKind = kindOf(who, kind);
    let key = "";
    if (resolvedKind !== "owner" && who.phone) {
      const { captainDeviceKey, deviceKey } = await import("@/lib/device-key");
      key = resolvedKind === "captain" ? await captainDeviceKey(who.phone).catch(() => deviceKey("captain")) : deviceKey("customer");
    }
    await savePushSub({
      data: {
        endpoint: json.endpoint,
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
        phone: who.phone,
        tradeId: who.tradeId ?? "",
        cityId: who.cityId ?? "",
        deviceKey: key,
        ping: true,
      },
    });
    if (!quiet) {
      await reg.showNotification("التنبيه شغّال", {
        body: "يصل الطلب حتى لو الشاشة مقفلة. الإشعار يبقى حتى تفتحه.",
        icon: "/icon-192.png",
        tag: "harfaa-wake",
        renotify: true,
        requireInteraction: true,
        vibrate: [120, 60, 120],
      } as NotificationOptions);
    }
    return "on";
  } catch (error) {
    const detail = error instanceof Error ? error.message : "";
    return `إيقاظ الشاشة المقفلة انرفض من الهاتف. ${detail}`.trim();
  }
}

export async function enableCaptainPush(captain: { phone: string; tradeId: string; cityId: string }, quiet = false) {
  return enableLivePush(captain, quiet, "captain");
}

export async function showJobNotice(title: string, body: string, tag: string) {
  if (typeof window === "undefined" || !("Notification" in window) || Notification.permission !== "granted") return;
  if (!("serviceWorker" in navigator)) return;
  const safe = /^harfaa-[a-z0-9-]{1,48}$/i.test(tag) ? tag : "harfaa-job";
  const captain = typeof location !== "undefined" && (location.pathname.startsWith("/captain") || location.pathname.startsWith("/c/"));
  const scope = captain ? "/captain" : "/";
  const script = captain ? "/captain/sw.js" : "/sw.js";
  const reg = (await navigator.serviceWorker.getRegistration(scope)) ?? (await navigator.serviceWorker.register(script, { scope, updateViaCache: "none" }));
  const icon = captain ? "/captain-icon-192.png" : "/icon-192.png";
  const image = captain ? "/captain-icon-512.png" : "/icon-512.png";
  await reg.showNotification(title.slice(0, 80), {
    body: body.replace(/[<>]/g, "").slice(0, 180),
    icon,
    badge: icon,
    image,
    tag: safe,
    renotify: true,
    requireInteraction: true,
    silent: false,
    data: { url: "/captain/jobs" },
    vibrate: [500, 150, 500, 150, 500, 150, 800, 200, 800],
    actions: [{ action: "open", title: "⚡ فتح الطلب والموافقة فوراً" }],
  } as NotificationOptions);
}
