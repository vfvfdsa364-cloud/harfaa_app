import { createServerFn } from "@tanstack/react-start";
import { isAllowedPushPayload, safeNotificationText, safeSameOriginPath } from "@/lib/security";
import type { Sql } from "@/lib/db";

type PushRow = { endpoint: string; p256dh: string; auth: string };

async function keys(sql: Sql) {
  await sql`
    create table if not exists push_keys (
      id text primary key,
      public_key text not null,
      private_key text not null
    )
  `;
  await sql`
    create table if not exists push_subs (
      endpoint text primary key,
      p256dh text not null,
      auth text not null,
      phone text not null default '',
      trade_id text not null default '',
      city_id text not null default ''
    )
  `;
  const fromEnv = process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
    ? { public_key: process.env.VAPID_PUBLIC_KEY, private_key: process.env.VAPID_PRIVATE_KEY }
    : null;
  if (fromEnv) return fromEnv;
  const existing = await sql<{ public_key: string; private_key: string }>`select public_key, private_key from push_keys where id = 'vapid'`;
  if (existing[0]) return existing[0];
  const webpush = (await import("web-push")).default;
  const made = webpush.generateVAPIDKeys();
  await sql`insert into push_keys (id, public_key, private_key) values ('vapid', ${made.publicKey}, ${made.privateKey}) on conflict (id) do nothing`;
  const again = await sql<{ public_key: string; private_key: string }>`select public_key, private_key from push_keys where id = 'vapid'`;
  return again[0] ?? { public_key: made.publicKey, private_key: made.privateKey };
}

export const vapidPublic = createServerFn({ method: "GET" }).handler(async () => {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const row = await keys(sql);
  return { publicKey: row.public_key };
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
    const row = (input ?? {}) as { endpoint?: string; p256dh?: string; auth?: string; phone?: string; tradeId?: string; cityId?: string; ping?: boolean; deviceKey?: string };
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
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await keys(sql);
    let verifiedPhone = "";
    if (data.phone) {
      if (!/^07\d{9}$/.test(data.phone)) throw new Error("رقم الهاتف غير صالح");
      const { requireOwner } = await import("@/lib/owner-guard.server");
      const isOwner = await requireOwner("mail").then(() => true, () => false);
      if (isOwner) {
        verifiedPhone = data.phone;
      } else {
        const { readActor, requireActor } = await import("@/lib/access.server");
        const session = await readActor().catch(() => null);
        if (session && session.phone === data.phone) {
          verifiedPhone = session.phone;
        } else if (data.deviceKey) {
          const actor = await requireActor(data.deviceKey, data.phone);
          verifiedPhone = actor.phone;
        } else {
          throw new Error("هذه العملية لصاحب الحساب فقط.");
        }
      }
    }
    await sql`
      insert into push_subs (endpoint, p256dh, auth, phone, trade_id, city_id)
      values (${data.endpoint}, ${data.p256dh}, ${data.auth}, ${verifiedPhone}, ${data.tradeId}, ${data.cityId})
      on conflict (endpoint) do update set
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        phone = excluded.phone,
        trade_id = excluded.trade_id,
        city_id = excluded.city_id
    `;
    return { ok: true as const };
  });

async function sendSubs(subs: PushRow[], note: { title: string; body: string; url: string; tag?: string }) {
  if (!subs.length) return [] as Array<{ state: "accepted" | "failed"; detail: string }>;
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const pair = await keys(sql);
  const webpush = (await import("web-push")).default;
  webpush.setVapidDetails("mailto:alerts@harfaa.com", pair.public_key, pair.private_key);
  const tag = note.tag && /^harfaa-[a-z0-9-]{1,48}$/i.test(note.tag) ? note.tag : "harfaa-job";
  const payload = JSON.stringify({
    type: "request_update",
    title: note.title,
    body: safeNotificationText({ body: note.body }),
    url: safeSameOriginPath(note.url),
    tag,
  });
  if (!isAllowedPushPayload(JSON.parse(payload))) {
    return subs.map(() => ({ state: "failed" as const, detail: "payload-rejected" }));
  }
  return Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, {
          TTL: 3600,
          urgency: "high",
        });
        return { state: "accepted" as const, detail: "" };
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await sql`delete from push_subs where endpoint = ${sub.endpoint}`;
        return { state: "failed" as const, detail: status ? String(status) : "send-failed" };
      }
    }),
  );
}

export async function alertCaptains(job: { id: string; tradeId: string; cityId: string; area: string; note: string }) {
  const { getSql } = await import("@/lib/db");
  const { tradeOf } = await import("@/data/catalog");
  const sql = await getSql();
  const known = tradeOf(job.tradeId);
  const tradeId = known?.id ?? job.tradeId;
  const tradeName = known?.name ?? "";
  const subs = await sql<PushRow>`
    select endpoint, p256dh, auth from push_subs
    where trade_id = ${tradeId} or (${tradeName} <> '' and trade_id = ${tradeName})
  `;
  await sendSubs(subs, {
    title: "طلب جديد",
    body: job.note || "موقع هاتف الزبون. افتح التطبيق ووافق على الطلب",
    url: "/captain/jobs",
    tag: `harfaa-${job.id.replace(/[^a-z0-9-]/gi, "").slice(0, 40)}`,
  });
}

export async function alertPhoneList(phones: string[], note: { title: string; body: string; url: string; tag?: string }) {
  const wanted = new Set(phones.map((phone) => phone.replace(/\s/g, "")).filter((phone) => /^07\d{9}$/.test(phone)));
  if (!wanted.size) return;
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const subs = await sql<PushRow & { phone: string }>`select endpoint, p256dh, auth, phone from push_subs`.catch(() => []);
  await sendSubs(
    subs.filter((row) => wanted.has(row.phone)),
    { ...note, tag: note.tag ?? "harfaa-mail" },
  );
}

export async function alertPhones(phones: string[], note: { title: string; body: string; url: string; tag?: string }) {
  const list = [...new Set(phones.map((phone) => phone.replace(/\s/g, "")).filter((phone) => /^07\d{9}$/.test(phone)))];
  if (!list.length) return [] as Array<{ phone: string; state: "accepted" | "no-subscription" | "failed"; detail: string }>;
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const results: Array<{ phone: string; state: "accepted" | "no-subscription" | "failed"; detail: string }> = [];
  for (const phone of list) {
    const subs = await sql<PushRow>`
      select endpoint, p256dh, auth from push_subs where phone = ${phone}
    `.catch(() => []);
    if (!subs.length) {
      results.push({ phone, state: "no-subscription", detail: "no-subscription" });
      continue;
    }
    const sent = await sendSubs(subs, note);
    if (sent.some((row) => row.state === "accepted")) {
      results.push({ phone, state: "accepted", detail: "" });
      continue;
    }
    results.push({ phone, state: "failed", detail: sent.find((row) => row.detail)?.detail || "send-failed" });
  }
  return results;
}
