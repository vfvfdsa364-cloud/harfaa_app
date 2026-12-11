import { createServerFn } from "@tanstack/react-start";

export const vapidPublic = createServerFn({ method: "GET" }).handler(async () => {
  const { getVapidPublicKey } = await import("@/lib/push-dispatch.server");
  return getVapidPublicKey();
});

const ALLOWED_PUSH_HOST_SUFFIXES = [
  "fcm.googleapis.com",
  "android.googleapis.com",
  "updates.push.services.mozilla.com",
  ".push.services.mozilla.com",
  ".push.apple.com",
  ".notify.windows.com",
  ".push.samsungosp.com",
  ".push.huawei.com",
];

export function isTrustedPushEndpoint(raw: string) {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_PUSH_HOST_SUFFIXES.some((suffix) =>
      suffix.startsWith(".") ? host.endsWith(suffix) : host === suffix,
    );
  } catch {
    return false;
  }
}

export const savePushSub = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as {
      endpoint?: string;
      p256dh?: string;
      auth?: string;
      phone?: string;
      tradeId?: string;
      cityId?: string;
      ping?: boolean;
      deviceKey?: string;
    };
    const endpoint = String(row.endpoint ?? "").trim();
    if (!isTrustedPushEndpoint(endpoint)) throw new Error("اشتراك إشعارات غير صالح");
    const deviceKey = String(row.deviceKey ?? "");
    return {
      endpoint: endpoint.slice(0, 500),
      p256dh: String(row.p256dh ?? "").slice(0, 200),
      auth: String(row.auth ?? "").slice(0, 200),
      phone: String(row.phone ?? "").replace(/\s/g, "").slice(0, 16),
      tradeId: String(row.tradeId ?? "").slice(0, 40),
      cityId: String(row.cityId ?? "").slice(0, 40),
      deviceKey: /^[A-Za-z0-9_-]{43,128}$/.test(deviceKey) ? deviceKey : "",
    };
  })
  .handler(async ({ data }) => {
    const { savePushSubImpl } = await import("@/lib/push-dispatch.server");
    return savePushSubImpl(data);
  });

export const saveNativePushToken = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as {
      token?: string;
      platform?: string;
      phone?: string;
      tradeId?: string;
      cityId?: string;
      deviceKey?: string;
    };
    const platform = row.platform === "ios" ? "ios" : row.platform === "android" ? "android" : "";
    if (!platform) throw new Error("منصة الجهاز غير صالحة");
    const token = String(row.token ?? "").trim();
    if (!/^[A-Za-z0-9:_\-.]{32,512}$/.test(token)) throw new Error("رمز إشعارات الجهاز غير صالح");
    const deviceKey = String(row.deviceKey ?? "");
    return {
      token,
      platform: platform as "android" | "ios",
      phone: String(row.phone ?? "").replace(/\s/g, "").slice(0, 16),
      tradeId: String(row.tradeId ?? "").slice(0, 40),
      cityId: String(row.cityId ?? "").slice(0, 40),
      deviceKey: /^[A-Za-z0-9_-]{43,128}$/.test(deviceKey) ? deviceKey : "",
    };
  })
  .handler(async ({ data }) => {
    const { saveNativePushTokenImpl } = await import("@/lib/push-dispatch.server");
    return saveNativePushTokenImpl(data);
  });
