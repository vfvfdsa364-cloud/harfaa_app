import { randomUUID } from "node:crypto";
import { SignJWT } from "jose";

const PACKS = [5000, 10000, 15000, 20000, 25000, 50000, 100000];

function env(name: string) {
  const value = process.env[name];
  return typeof value === "string" ? value.trim() : "";
}

function config() {
  return {
    base: (env("ASIAPAY_BASE_URL") || "https://apitest.asiapay.iq:5443/apiaccess").replace(/\/+$/, ""),
    appKey: env("ASIAPAY_APP_KEY"),
    appSecret: env("ASIAPAY_APP_SECRET"),
    appId: env("ASIAPAY_APP_ID"),
    merch: env("ASIAPAY_MERCH_CODE"),
    privateKey: env("ASIAPAY_PRIVATE_KEY"),
  };
}

export function asiaHawalaGate() {
  const row = config();
  const ready = row.base.startsWith("https://") && Boolean(row.appKey && row.appSecret && row.appId && row.merch && row.privateKey);
  return { ready };
}

async function signed(method: string, biz: Record<string, string>, secret: string) {
  const body = {
    biz_content: biz,
    method,
    nonce_str: randomUUID().replace(/-/g, ""),
    sign_type: "JWTSecret",
    timestamp: String(Math.floor(Date.now() / 1000)),
    version: "1.0",
  };
  const sign = await new SignJWT(body).setProtectedHeader({ alg: "HS256" }).sign(new TextEncoder().encode(secret));
  return { ...body, sign };
}

const GATEWAY_TIMEOUT_MS = 15_000;

async function token(row: ReturnType<typeof config>) {
  const response = await fetch(`${row.base}/payment/gateway/payment/v1/token`, {
    method: "POST",
    headers: { "content-type": "application/json", "X-APP-Key": row.appKey },
    body: JSON.stringify({ appSecret: row.appSecret }),
    signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS),
  });
  const payload = (await response.json().catch(() => null)) as { token?: unknown } | null;
  const raw = String(payload?.token ?? "").trim();
  if (!response.ok || raw.length < 8) throw new Error("تعذر إتمام الدفع");
  return raw.toLowerCase().startsWith("bearer ") ? raw : `Bearer ${raw}`;
}

function redirectOf(payload: unknown, base: string) {
  if (!payload || typeof payload !== "object") return "";
  const biz = (payload as { biz_content?: { redirect_url?: unknown } }).biz_content;
  const raw = String(biz?.redirect_url ?? "").trim();
  try {
    const parsed = new URL(raw);
    const baseHost = new URL(base).hostname.toLowerCase();
    const host = parsed.hostname.toLowerCase();
    const trusted = host === baseHost || host === "asiapay.iq" || host.endsWith(".asiapay.iq");
    return parsed.protocol === "https:" && trusted ? parsed.toString() : "";
  } catch {
    return "";
  }
}

export async function startAsiaTopup(amount: number, deviceKey: string) {
  const { requireActor } = await import("@/lib/access.server");
  const actor = await requireActor(deviceKey);
  if (actor.role !== "captain" && actor.role !== "owner" && actor.role !== "customer") throw new Error("هذه المحفظة لصاحب الحساب فقط.");
  if (!/^07\d{9}$/.test(actor.phone)) throw new Error("سجّل دخولك أولاً");
  if (!PACKS.includes(amount)) throw new Error("الفئة غير معتمدة");
  const row = config();
  if (!asiaHawalaGate().ready) throw new Error("آسيا حوالة غير مفعّلة. لا يتحرك أي رصيد قبل وصول مفاتيح التاجر.");
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const now = Date.now();
  const id = randomUUID();
  const orderId = `asia${randomUUID().replace(/-/g, "").slice(0, 20)}`;
  await sql`
    create table if not exists asiapay_payments (
      id text primary key,
      order_id text not null unique,
      amount integer not null,
      status text not null,
      user_id text not null,
      created_at bigint not null,
      updated_at bigint not null
    )
  `;
  await sql`
    insert into asiapay_payments (id, order_id, amount, status, user_id, created_at, updated_at)
    values (${id}, ${orderId}, ${amount}, ${"CREATED"}, ${actor.phone}, ${now}, ${now})
  `;
  const access = await token(row);
  const body = await signed("payment.preorder", {
    appid: row.appId,
    business_type: "BuyGoods",
    merch_code: row.merch,
    merch_order_id: orderId,
    redirect_url: "https://harfaa.com/pay/asia/success",
    notify_url: "https://harfaa.com/pay/asia/success",
    timeout_express: "30m",
    title: "شحن محفظة حرفة",
    total_amount: amount.toFixed(2),
    trade_type: "Checkout",
    trans_currency: "IQD",
  }, row.privateKey);
  const response = await fetch(`${row.base}/payment/gateway/payment/v1/merchant/preOrder`, {
    method: "POST",
    headers: { "content-type": "application/json", "X-APP-Key": row.appKey, authorization: access },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS),
  });
  const payload = await response.json().catch(() => null);
  const redirectUrl = redirectOf(payload, row.base);
  if (!response.ok || !redirectUrl) {
    await sql`update asiapay_payments set status = ${"FAILED"}, updated_at = ${Date.now()} where id = ${id} and user_id = ${actor.phone}`;
    throw new Error("تعذر إتمام الدفع");
  }
  await sql`update asiapay_payments set status = ${"PENDING"}, updated_at = ${Date.now()} where id = ${id} and user_id = ${actor.phone}`;
  return { ok: true as const, redirectUrl };
}

function paid(payload: unknown, amount: number) {
  const text = JSON.stringify(payload ?? {});
  const success = /PAY_SUCCESS|"trade_status"\s*:\s*"Completed"/i.test(text);
  const found = text.match(/"total_amount"\s*:\s*"([0-9]+(?:\.[0-9]+)?)"/);
  const value = found ? Number(found[1]) : NaN;
  return success && value === amount;
}

export async function confirmAsiaTopup(orderId: string, deviceKey: string) {
  if (!/^asia[a-z0-9]{10,24}$/.test(orderId)) throw new Error("عملية غير صالحة");
  const { requireActor } = await import("@/lib/access.server");
  const actor = await requireActor(deviceKey);
  const row = config();
  if (!asiaHawalaGate().ready) throw new Error("تعذر إتمام الدفع");
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const rows = await sql<{ id: string; amount: number; status: string; user_id: string }>`
    select id, amount, status, user_id from asiapay_payments where order_id = ${orderId} limit 1
  `;
  const payment = rows[0];
  if (!payment || payment.user_id !== actor.phone) throw new Error("تعذر إتمام الدفع");
  if (payment.status === "SUCCESS") return { ok: true as const, message: "تم الدفع بنجاح" };
  const access = await token(row);
  const body = await signed("payment.queryorder", {
    appid: row.appId,
    merch_code: row.merch,
    merch_order_id: orderId,
  }, row.privateKey);
  const response = await fetch(`${row.base}/payment/gateway/payment/v1/merchant/queryOrder`, {
    method: "POST",
    headers: { "content-type": "application/json", "X-APP-Key": row.appKey, authorization: access },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !paid(payload, Number(payment.amount))) {
    await sql`update asiapay_payments set status = ${"REVIEW"}, updated_at = ${Date.now()} where id = ${payment.id} and user_id = ${actor.phone}`;
    return { ok: false as const, message: "العملية قيد المراجعة" };
  }
  const members = await sql<{ role: string }>`select role from members where phone = ${actor.phone} limit 1`;
  if (members[0]?.role === "customer") {
    const { creditCustomerWalletOnce } = await import("./customer-wallet.server");
    await creditCustomerWalletOnce(sql, actor.phone, Number(payment.amount), orderId, "شحن محفظة الزبون عبر آسيا حوالة");
  } else {
    const { creditWalletOnce } = await import("./zaincash.server");
    await creditWalletOnce(sql, actor.phone, Number(payment.amount), orderId);
  }
  await sql`update asiapay_payments set status = ${"SUCCESS"}, updated_at = ${Date.now()} where id = ${payment.id} and user_id = ${actor.phone}`;
  return { ok: true as const, message: "تم الدفع بنجاح" };
}
