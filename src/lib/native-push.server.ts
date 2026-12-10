import { createSign } from "node:crypto";
import http2 from "node:http2";
import type { Sql } from "@/lib/db";
import { safeNotificationText, safeSameOriginPath } from "@/lib/security";

export type NativePlatform = "android" | "ios";

export type NativeTokenRow = {
  token: string;
  platform: NativePlatform;
  phone: string;
};

export type NativePushNote = {
  title: string;
  body: string;
  url: string;
  tag?: string;
  orderId?: string;
  tradeName?: string;
  area?: string;
  quote?: number;
};

const GATEWAY_TIMEOUT_MS = 10_000;

let cachedFcmToken: { token: string; expiresAt: number } | null = null;
let cachedApnsJwt: { jwt: string; issuedAt: number } | null = null;

export async function ensureNativePushTable(sql: Sql) {
  await sql`
    create table if not exists native_push_tokens (
      token text primary key,
      platform text not null,
      phone text not null default '',
      trade_id text not null default '',
      city_id text not null default '',
      updated_at bigint not null
    )
  `;
}

function base64Url(input: Buffer | string) {
  return Buffer.from(input).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function normalizePem(raw: string) {
  return raw.replace(/\\n/g, "\n").trim();
}

async function getFcmAccessToken(): Promise<{ projectId: string; accessToken: string } | null> {
  const projectId = (process.env.FCM_PROJECT_ID ?? "").trim();
  const clientEmail = (process.env.FCM_CLIENT_EMAIL ?? "").trim();
  const privateKey = normalizePem(process.env.FCM_PRIVATE_KEY ?? "");
  if (!projectId || !clientEmail || !privateKey) return null;

  const now = Math.floor(Date.now() / 1000);
  if (cachedFcmToken && cachedFcmToken.expiresAt > now + 60) {
    return { projectId, accessToken: cachedFcmToken.token };
  }

  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64Url(
    JSON.stringify({
      iss: clientEmail,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claim}`);
  const signature = base64Url(signer.sign(privateKey));
  const assertion = `${header}.${claim}.${signature}`;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
    signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) return null;
  cachedFcmToken = {
    token: json.access_token,
    expiresAt: now + Math.max(300, Number(json.expires_in ?? 3500)),
  };
  return { projectId, accessToken: json.access_token };
}

function getApnsConfig(): { jwt: string; bundleId: string; authority: string } | null {
  const teamId = (process.env.APNS_TEAM_ID ?? "").trim();
  const keyId = (process.env.APNS_KEY_ID ?? "").trim();
  const privateKey = normalizePem(process.env.APNS_PRIVATE_KEY ?? "");
  const bundleId = (process.env.APNS_BUNDLE_ID ?? "com.harfaa.app").trim();
  if (!teamId || !keyId || !privateKey || !bundleId) return null;

  const now = Math.floor(Date.now() / 1000);
  const authority =
    (process.env.APNS_ENV ?? "").trim().toLowerCase() === "sandbox"
      ? "https://api.sandbox.push.apple.com"
      : "https://api.push.apple.com";

  if (cachedApnsJwt && now - cachedApnsJwt.issuedAt < 45 * 60) {
    return { jwt: cachedApnsJwt.jwt, bundleId, authority };
  }

  const header = base64Url(JSON.stringify({ alg: "ES256", kid: keyId }));
  const payload = base64Url(JSON.stringify({ iss: teamId, iat: now }));
  const signer = createSign("SHA256");
  signer.update(`${header}.${payload}`);
  const sig = signer.sign({ key: privateKey, dsaEncoding: "ieee-p1363" });
  const jwt = `${header}.${payload}.${base64Url(sig)}`;
  cachedApnsJwt = { jwt, issuedAt: now };
  return { jwt, bundleId, authority };
}

async function sendFcmSingle(
  auth: { projectId: string; accessToken: string },
  deviceToken: string,
  note: NativePushNote,
): Promise<{ ok: boolean; remove?: boolean; detail?: string }> {
  const title = note.title.slice(0, 80) || "⚡ طلب حرفة جديد عاجل";
  const body = safeNotificationText({ body: note.body });
  const url = safeSameOriginPath(note.url);
  const tag = note.tag && /^harfaa-[a-z0-9-]{1,48}$/i.test(note.tag) ? note.tag : `harfaa-job-${Date.now()}`;

  // Data-only high-priority FCM message ensures Android HarfaaMessagingService.onMessageReceived
  // executes even when the app is backgrounded/terminated or the screen is locked, triggering
  // IncomingOrderActivity + full-screen intent + loud alarm immediately.
  const message = {
    message: {
      token: deviceToken,
      android: {
        priority: "HIGH",
        ttl: "60s",
        direct_boot_ok: true,
      },
      data: {
        kind: "jump_order",
        title,
        body,
        url,
        tag,
        orderId: String(note.orderId ?? "").slice(0, 64),
        tradeName: String(note.tradeName ?? "").slice(0, 60),
        area: String(note.area ?? "").slice(0, 80),
        quote: note.quote ? String(Math.round(note.quote)) : "",
        sentAt: String(Date.now()),
      },
    },
  };

  try {
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(auth.projectId)}/messages:send`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${auth.accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS),
    });
    if (res.ok) return { ok: true };
    const text = await res.text().catch(() => "");
    const remove = res.status === 404 || res.status === 410 || /UNREGISTERED|NotRegistered|INVALID_ARGUMENT/i.test(text);
    return { ok: false, remove, detail: `fcm-${res.status}` };
  } catch {
    return { ok: false, detail: "fcm-network" };
  }
}

async function sendApnsSingle(
  cfg: { jwt: string; bundleId: string; authority: string },
  deviceToken: string,
  note: NativePushNote,
): Promise<{ ok: boolean; remove?: boolean; detail?: string }> {
  const title = note.title.slice(0, 80) || "⚡ طلب حرفة جديد عاجل";
  const body = safeNotificationText({ body: note.body });
  const url = safeSameOriginPath(note.url);
  const tag = note.tag && /^harfaa-[a-z0-9-]{1,48}$/i.test(note.tag) ? note.tag : "harfaa-job";

  const payload = JSON.stringify({
    aps: {
      alert: {
        title,
        body,
      },
      sound: "default",
      "interruption-level": "time-sensitive",
      "relevance-score": 1.0,
      category: "HARFAA_ORDER_JUMP",
      "mutable-content": 1,
      "thread-id": "harfaa-orders",
    },
    url,
    tag,
    orderId: String(note.orderId ?? "").slice(0, 64),
  });

  return new Promise((resolve) => {
    let settled = false;
    const finish = (out: { ok: boolean; remove?: boolean; detail?: string }) => {
      if (settled) return;
      settled = true;
      resolve(out);
    };

    const client = http2.connect(cfg.authority);
    const timer = setTimeout(() => {
      client.destroy();
      finish({ ok: false, detail: "apns-timeout" });
    }, GATEWAY_TIMEOUT_MS);

    client.on("error", () => {
      clearTimeout(timer);
      client.destroy();
      finish({ ok: false, detail: "apns-connect" });
    });

    const req = client.request({
      ":method": "POST",
      ":path": `/3/device/${encodeURIComponent(deviceToken)}`,
      authorization: `bearer ${cfg.jwt}`,
      "apns-topic": cfg.bundleId,
      "apns-push-type": "alert",
      "apns-priority": "10",
      "apns-expiration": String(Math.floor(Date.now() / 1000) + 60),
      "content-type": "application/json",
    });

    let status = 0;
    let bodyText = "";
    req.setEncoding("utf8");
    req.on("response", (headers) => {
      status = Number(headers[":status"] ?? 0);
    });
    req.on("data", (chunk) => {
      bodyText += chunk;
    });
    req.on("end", () => {
      clearTimeout(timer);
      client.close();
      if (status >= 200 && status < 300) {
        finish({ ok: true });
      } else {
        const remove = status === 410 || /BadDeviceToken|Unregistered/i.test(bodyText);
        finish({ ok: false, remove, detail: `apns-${status || "err"}` });
      }
    });
    req.on("error", () => {
      clearTimeout(timer);
      client.destroy();
      finish({ ok: false, detail: "apns-req" });
    });
    req.end(payload);
  });
}

export async function dispatchNativeTokens(
  sql: Sql,
  rows: NativeTokenRow[],
  note: NativePushNote,
): Promise<Array<{ state: "accepted" | "failed" | "skipped"; detail: string }>> {
  if (!rows.length) return [];
  const androidRows = rows.filter((r) => r.platform === "android");
  const iosRows = rows.filter((r) => r.platform === "ios");

  const [fcmAuth, apnsCfg] = await Promise.all([
    androidRows.length ? getFcmAccessToken().catch(() => null) : Promise.resolve(null),
    iosRows.length ? Promise.resolve(getApnsConfig()) : Promise.resolve(null),
  ]);

  const tasks = rows.map(async (row) => {
    if (row.platform === "android") {
      if (!fcmAuth) return { state: "skipped" as const, detail: "fcm-unconfigured" };
      const res = await sendFcmSingle(fcmAuth, row.token, note);
      if (res.remove) {
        await sql`delete from native_push_tokens where token = ${row.token}`.catch(() => undefined);
      }
      return res.ok
        ? { state: "accepted" as const, detail: "fcm" }
        : { state: "failed" as const, detail: res.detail ?? "fcm-failed" };
    }
    if (!apnsCfg) return { state: "skipped" as const, detail: "apns-unconfigured" };
    const res = await sendApnsSingle(apnsCfg, row.token, note);
    if (res.remove) {
      await sql`delete from native_push_tokens where token = ${row.token}`.catch(() => undefined);
    }
    return res.ok
      ? { state: "accepted" as const, detail: "apns" }
      : { state: "failed" as const, detail: res.detail ?? "apns-failed" };
  });

  return Promise.all(tasks);
}
