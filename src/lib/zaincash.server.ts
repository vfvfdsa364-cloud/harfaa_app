import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { jwtVerify } from "jose";
import { getRequest, setResponseStatus } from "@tanstack/react-start/server";
import { consumeRate, type RateBucket } from "@/lib/security";
import {
  FAILURE_URL,
  PAYMENT_LIMIT,
  PAYMENT_WINDOW_MS,
  SUCCESS_URL,
  claimsFromJwtPayload,
  decideSettlement,
  gatewayLanguage,
  isGatewayRedirect,
  isUuid,
  officialGatewayHost,
  publicMessage,
  readInit,
  readInquiry,
  shouldReuse,
  tokenFresh,
  webhookClaims,
  type PayStatus,
} from "@/lib/zaincash-policy";
import { WELCOME_CREDIT } from "@/lib/credit";
import { liveMerchant } from "@/lib/zaincash-merchant.server";

const SANDBOX_ORDER_ID = "harfaa-sandbox";
const SANDBOX_ORDER_IQD = 1000;

const OWNER_ID = "owner";
const hits = new Map<string, RateBucket>();

function loadZaincashFile() {
  const paths = [
    resolve(process.cwd(), ".env"),
    resolve(dirname(fileURLToPath(import.meta.url)), "../../.env"),
  ];
  for (const path of paths) {
    try {
      if (!existsSync(path)) continue;
      for (const line of readFileSync(path, "utf8").split("\n")) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const cut = trimmed.indexOf("=");
        if (cut < 1) continue;
        const key = trimmed.slice(0, cut).trim();
        if (!key.startsWith("ZAINCASH_") || process.env[key]) continue;
        process.env[key] = trimmed.slice(cut + 1).trim().replace(/^["']|["']$/g, "");
      }
      return;
    } catch {
      /* جرّب المسار التالي */
    }
  }
}

loadZaincashFile();

type TokenCache = { accessToken: string; expiresAt: number };
const cache = globalThis as typeof globalThis & { __zaincashToken?: TokenCache };

type PaymentRow = {
  id: string;
  order_id: string;
  external_reference_id: string;
  transaction_id: string | null;
  amount: number;
  status: string;
  user_id: string;
  redirect_url: string | null;
};

function envValue(name: string) {
  const value = process.env[name];
  return typeof value === "string" ? value.trim() : "";
}

export function zaincashConfig() {
  loadZaincashFile();
  const explicit = envValue("ZAINCASH_MODE");
  const baseUrl = (envValue("ZAINCASH_BASE_URL") || liveMerchant.baseUrl).replace(/\/+$/, "");
  const clientId = envValue("ZAINCASH_CLIENT_ID") || liveMerchant.clientId;
  const clientSecret = envValue("ZAINCASH_CLIENT_SECRET") || liveMerchant.client_secret;
  const hasKeys = Boolean(baseUrl && clientId && clientSecret);
  const mode = explicit === "test" || explicit === "live" || explicit === "off"
    ? explicit
    : hasKeys
      ? "live"
      : "off";
  return {
    baseUrl,
    clientId,
    clientSecret,
    apiKey: envValue("ZAINCASH_API_KEY") || liveMerchant.api_key,
    msisdn: envValue("ZAINCASH_MSISDN") || liveMerchant.msisdn,
    mode,
    language: gatewayLanguage(envValue("ZAINCASH_LANGUAGE") || "ar"),
    serviceType: (envValue("ZAINCASH_SERVICE_TYPE") || "HARFAA").slice(0, 64),
  };
}

function ownerHandset() {
  const raw = zaincashConfig().msisdn.replace(/\D/g, "");
  if (/^9647\d{9}$/.test(raw)) return `0${raw.slice(3)}`;
  if (/^07\d{9}$/.test(raw)) return raw;
  return "";
}

export function testButtonVisible() {
  const config = zaincashConfig();
  return config.mode === "test" && Boolean(config.baseUrl && config.clientId && config.clientSecret);
}

function assertConfigured() {
  const config = zaincashConfig();
  if (config.mode === "off" || !config.baseUrl || !config.clientId || !config.clientSecret || !officialGatewayHost(config.baseUrl)) {
    throw new Error("تعذر إتمام الدفع");
  }
  if (/[+,]/.test(config.serviceType)) throw new Error("تعذر إتمام الدفع");
  return config;
}

function logGateway(op: string, detail: string) {
  const clean = detail.replace(/client_secret|access_token|refresh_token/gi, "[redacted]").slice(0, 240);
  console.error("[zaincash]", op, clean);
}

async function readBody(response: Response) {
  const text = await response.text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return {};
  }
}

function clientAddress() {
  const request = getRequest();
  const forwarded = request?.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request?.headers.get("x-real-ip") || "0";
}

function hashKey(value: string) {
  return createHash("sha256").update(value).digest("hex").slice(0, 16);
}

function limitPayer(userId: string) {
  const now = Date.now();
  const userGate = consumeRate(hits, `zc:user:${userId}`, PAYMENT_LIMIT, PAYMENT_WINDOW_MS, now);
  const ipGate = consumeRate(hits, `zc:ip:${hashKey(clientAddress())}`, PAYMENT_LIMIT, PAYMENT_WINDOW_MS, now);
  if (!userGate.ok || !ipGate.ok) {
    setResponseStatus(429);
    throw new Error("محاولات كثيرة. انتظر ثم أعد المحاولة.");
  }
}

async function ownerSql() {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  return requireOwner("zaincash");
}

export async function accessToken() {
  const config = assertConfigured();
  const now = Date.now();
  const cached = cache.__zaincashToken;
  if (cached && tokenFresh(cached.expiresAt, now)) return cached.accessToken;
  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: config.clientId,
    client_secret: config.clientSecret,
    scope: "payment:read payment:write",
  });
  let response: Response;
  try {
    response = await fetch(`${config.baseUrl}/oauth2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body,
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    logGateway("token", err instanceof Error ? err.message : "network");
    throw new Error("تعذر إتمام الدفع");
  }
  const payload = (await readBody(response)) as { access_token?: string; expires_in?: number; error?: string };
  if (!response.ok || !payload.access_token) {
    logGateway("token", payload.error || `http ${response.status}`);
    throw new Error("تعذر إتمام الدفع");
  }
  const ttl = Number(payload.expires_in);
  const expiresAt = now + (Number.isFinite(ttl) && ttl > 0 ? ttl * 1000 : 60_000);
  cache.__zaincashToken = { accessToken: payload.access_token, expiresAt };
  return payload.access_token;
}

async function gateway(path: string, init?: RequestInit) {
  const config = assertConfigured();
  const token = await accessToken();
  try {
    return await fetch(`${config.baseUrl}${path}`, {
      ...init,
      headers: {
        accept: "application/json",
        authorization: `Bearer ${token}`,
        ...(init?.headers ?? {}),
      },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    logGateway(path, err instanceof Error ? err.message : "network");
    throw new Error("تعذر إتمام الدفع");
  }
}

async function inquire(transactionId: string) {
  if (!isUuid(transactionId)) throw new Error("عملية غير صالحة");
  const response = await gateway(`/api/v2/payment-gateway/transaction/inquiry/${encodeURIComponent(transactionId)}`);
  const payload = await readBody(response);
  if (!response.ok) {
    logGateway("inquiry", `http ${response.status}`);
    throw new Error("تعذر إتمام الدفع");
  }
  return readInquiry(payload);
}

type CallbackClaims = ReturnType<typeof claimsFromJwtPayload> & { invalid?: boolean };

async function verifiedClaims(token: string): Promise<CallbackClaims | null> {
  const apiKey = zaincashConfig().apiKey;
  if (!token) return null;
  if (!apiKey) {
    return { transactionId: "", orderId: "", status: "REVIEW", amount: null, invalid: true };
  }
  try {
    const checked = await jwtVerify(token, new TextEncoder().encode(apiKey), { algorithms: ["HS256"] });
    return claimsFromJwtPayload(checked.payload as Record<string, unknown>);
  } catch (err) {
    logGateway("jwt", err instanceof Error ? err.message : "verify");
    return { transactionId: "", orderId: "", status: "REVIEW", amount: null, invalid: true };
  }
}

async function ensureSandboxOrder(sql: Awaited<ReturnType<typeof ownerSql>>) {
  const now = Date.now();
  await sql`
    insert into zaincash_orders (id, user_id, amount, title, created_at)
    values (${SANDBOX_ORDER_ID}, ${OWNER_ID}, ${SANDBOX_ORDER_IQD}, ${"طلب تجريبي لبوابة زين كاش"}, ${now})
    on conflict (id) do nothing
  `;
}

async function loadOrder(sql: Awaited<ReturnType<typeof ownerSql>>, orderId: string) {
  if (orderId === SANDBOX_ORDER_ID && zaincashConfig().mode === "test") await ensureSandboxOrder(sql);
  const rows = await sql<{ id: string; user_id: string; amount: number }>`
    select id, user_id, amount from zaincash_orders where id = ${orderId} limit 1
  `;
  const order = rows[0];
  if (!order || order.user_id !== OWNER_ID || !Number.isInteger(Number(order.amount)) || Number(order.amount) <= 0) {
    throw new Error("طلب غير صالح");
  }
  return { id: order.id, userId: order.user_id, amount: Number(order.amount) };
}

async function latestPayment(sql: Awaited<ReturnType<typeof ownerSql>>, orderId: string) {
  const rows = await sql<PaymentRow>`
    select id, order_id, external_reference_id, transaction_id, amount, status, user_id, redirect_url
    from zaincash_payments
    where order_id = ${orderId} and user_id = ${OWNER_ID}
    order by created_at desc
    limit 1
  `;
  return rows[0] ?? null;
}

async function saveStatus(sql: Awaited<ReturnType<typeof ownerSql>>, id: string, status: PayStatus, transactionId?: string) {
  const now = Date.now();
  if (transactionId) {
    await sql`
      update zaincash_payments
      set status = ${status}, transaction_id = ${transactionId}, updated_at = ${now}
      where id = ${id} and user_id = ${OWNER_ID}
    `;
    return;
  }
  await sql`update zaincash_payments set status = ${status}, updated_at = ${now} where id = ${id} and user_id = ${OWNER_ID}`;
}

function outcome(status: PayStatus, redirectUrl = "") {
  const safeRedirect = redirectUrl && isGatewayRedirect(redirectUrl) ? redirectUrl : "";
  return {
    ok: true as const,
    status,
    message: publicMessage(status),
    redirectUrl: status === "PENDING" || status === "CREATED" ? safeRedirect : "",
  };
}

async function settleRow(sql: Awaited<ReturnType<typeof ownerSql>>, row: PaymentRow) {
  if (!row.transaction_id) return outcome(row.status === "REVIEW" ? "REVIEW" : "PENDING", row.redirect_url ?? "");
  const inquiry = await inquire(row.transaction_id);
  if (inquiry.orderId && inquiry.orderId !== row.order_id) {
    await saveStatus(sql, row.id, "REVIEW");
    return outcome("REVIEW");
  }
  const status = decideSettlement({
    inquiryStatus: inquiry.status,
    inquiryAmount: inquiry.amount,
    storedAmount: Number(row.amount),
    storedUserId: row.user_id,
    actorUserId: OWNER_ID,
  });
  await saveStatus(sql, row.id, status, inquiry.transactionId || row.transaction_id);
  return outcome(status, row.redirect_url ?? "");
}

export async function gateForOwner() {
  try {
    await ownerSql();
  } catch {
    return { show: false as const };
  }
  return { show: testButtonVisible() };
}

export async function startPayment(orderId: string) {
  limitPayer(OWNER_ID);
  const config = assertConfigured();
  if (config.mode !== "test" && config.mode !== "live") throw new Error("تعذر إتمام الدفع");
  const chosen = orderId || (config.mode === "test" ? SANDBOX_ORDER_ID : "");
  if (!chosen || (config.mode === "live" && chosen === SANDBOX_ORDER_ID)) throw new Error("تعذر إتمام الدفع");
  const sql = await ownerSql();
  const order = await loadOrder(sql, chosen);
  const existing = await latestPayment(sql, order.id);
  if (existing && shouldReuse(existing.status)) {
    if (existing.transaction_id) return settleRow(sql, existing);
    if (existing.status === "CREATED") return finishInit(sql, existing, order.amount, config);
    if (existing.redirect_url && isGatewayRedirect(existing.redirect_url)) return outcome("PENDING", existing.redirect_url);
    if (existing.status === "SUCCESS") return outcome("SUCCESS");
  }
  const now = Date.now();
  const id = randomUUID();
  const externalReferenceId = randomUUID();
  try {
    await sql`
      insert into zaincash_payments (
        id, order_id, external_reference_id, transaction_id, amount, status, user_id, redirect_url, created_at, updated_at
      ) values (
        ${id}, ${order.id}, ${externalReferenceId}, ${null}, ${order.amount}, ${"CREATED"}, ${OWNER_ID}, ${null}, ${now}, ${now}
      )
    `;
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "23505") {
      const again = await latestPayment(sql, order.id);
      if (again?.transaction_id) return settleRow(sql, again);
      if (again?.status === "CREATED") return finishInit(sql, again, order.amount, config);
      if (again?.redirect_url) return outcome("PENDING", again.redirect_url);
    }
    logGateway("insert", err instanceof Error ? err.message : "db");
    throw new Error("تعذر إتمام الدفع");
  }
  const response = await gateway("/api/v2/payment-gateway/transaction/init", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      language: config.language,
      externalReferenceId,
      orderId: order.id,
      serviceType: config.serviceType,
      amount: { value: order.amount, currency: "IQD" },
      redirectUrls: { successUrl: SUCCESS_URL, failureUrl: FAILURE_URL },
    }),
  });
  return storeInit(sql, id, response);
}

async function finishInit(
  sql: Awaited<ReturnType<typeof ownerSql>>,
  row: PaymentRow,
  amount: number,
  config: ReturnType<typeof assertConfigured>,
) {
  const response = await gateway("/api/v2/payment-gateway/transaction/init", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      language: config.language,
      externalReferenceId: row.external_reference_id,
      orderId: row.order_id,
      serviceType: config.serviceType,
      amount: { value: amount, currency: "IQD" },
      redirectUrls: { successUrl: SUCCESS_URL, failureUrl: FAILURE_URL },
    }),
  });
  return storeInit(sql, row.id, response);
}

async function storeInit(sql: Awaited<ReturnType<typeof ownerSql>>, id: string, response: Response) {
  const payload = await readBody(response);
  const created = readInit(payload);
  if (!response.ok || created.error || !isUuid(created.transactionId) || !isGatewayRedirect(created.redirectUrl)) {
    await saveStatus(sql, id, "FAILED");
    logGateway("init", created.error || `http ${response.status}`);
    throw new Error("تعذر إتمام الدفع");
  }
  const stamped = Date.now();
  await sql`
    update zaincash_payments
    set transaction_id = ${created.transactionId}, redirect_url = ${created.redirectUrl}, status = ${"PENDING"}, updated_at = ${stamped}
    where id = ${id} and user_id = ${OWNER_ID}
  `;
  return outcome("PENDING", created.redirectUrl);
}

export async function confirmPayment(input: { orderId: string; transactionId: string; token: string }) {
  assertConfigured();
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const claims = await verifiedClaims(input.token);
  const tokenRejected = Boolean(claims?.invalid);
  const transactionId = tokenRejected ? input.transactionId : input.transactionId || claims?.transactionId || "";
  const orderId = tokenRejected ? input.orderId : input.orderId || claims?.orderId || "";
  let row: PaymentRow | null = null;
  if (transactionId && isUuid(transactionId)) {
    const rows = await sql<PaymentRow>`
      select id, order_id, external_reference_id, transaction_id, amount, status, user_id, redirect_url
      from zaincash_payments
      where transaction_id = ${transactionId}
      limit 1
    `;
    row = rows[0] ?? null;
  }
  if (!row && orderId) {
    const rows = await sql<PaymentRow>`
      select id, order_id, external_reference_id, transaction_id, amount, status, user_id, redirect_url
      from zaincash_payments
      where order_id = ${orderId}
      order by created_at desc
      limit 1
    `;
    row = rows[0] ?? null;
  }
  if (!row) {
    setResponseStatus(403);
    throw new Error("تعذر إتمام الدفع");
  }
  if (row.user_id === OWNER_ID) {
    await ownerSql();
    limitPayer(OWNER_ID);
    if (!row.transaction_id) return outcome("REVIEW");
    return settleRow(sql, row);
  }
  if (!/^07\d{9}$/.test(row.user_id)) {
    setResponseStatus(403);
    throw new Error("تعذر إتمام الدفع");
  }
  const owner = ownerHandset();
  if (owner && row.user_id === owner) {
    const isOwner = await ownerSql().then(() => true, () => false);
    if (!isOwner) {
      const { accountPhone } = await import("@/lib/account-session.server");
      const own = await accountPhone().catch(() => "");
      if (own !== owner) {
        setResponseStatus(403);
        throw new Error("تعذر إتمام الدفع");
      }
    }
    limitPayer(owner);
    if (!row.transaction_id) return outcome("REVIEW");
    return settleOwnerPayment(sql, row);
  }
  const { accountPhone } = await import("@/lib/account-session.server");
  const phone = await accountPhone();
  if (!phone || phone !== row.user_id) {
    setResponseStatus(403);
    throw new Error("تعذر إتمام الدفع");
  }
  limitPayer(phone);
  return settleWalletPayment(sql, row, phone);
}

const TOPUP_AMOUNTS = [5000, 10000, 15000, 20000, 25000];

async function payableCaptain(sql: Awaited<ReturnType<typeof import("@/lib/db").getSql>>, session: string, handset: string) {
  const phone = session.replace(/\s/g, "");
  const asked = handset.replace(/\s/g, "");
  if (!/^07\d{9}$/.test(phone)) return "";
  if (asked && asked !== phone) return "";
  const phones = [phone];
  for (const phone of phones) {
    const rows = await sql<{ role: string; trashed_at: number | null }>`select role, trashed_at from members where phone = ${phone} limit 1`;
    const role = rows[0]?.role;
    if (rows[0] && !rows[0].trashed_at && (role === "captain" || role === "owner")) return phone;
  }
  for (const phone of phones) {
    let desk: { phone: string }[] = [];
    try {
      desk = await sql<{ phone: string }>`
        select phone from desk_codes
        where phone = ${phone} and purpose = ${"captain"}
          and coalesce(approved_at, 0) > 0
          and coalesce(rejected_at, 0) <= 0
        limit 1
      `;
    } catch {
      desk = [];
    }
    if (!desk[0]) continue;
    const now = Date.now();
    await sql`
      insert into members (phone, name, role, trade_id, city_id, address, age, fitness, photo, created_at, updated_at, trashed_at)
      values (${phone}, ${""}, ${"captain"}, ${""}, ${""}, ${""}, ${null}, ${""}, ${""}, ${now}, ${now}, null)
      on conflict (phone) do update set
        role = case when members.role = 'owner' then members.role else 'captain' end,
        trashed_at = null,
        updated_at = ${now}
    `;
    return phone;
  }
  return "";
}

export function walletTopupGate() {
  const config = zaincashConfig();
  const ready = config.mode !== "off" && officialGatewayHost(config.baseUrl) && Boolean(config.clientId && config.clientSecret);
  return { ready, test: config.mode === "test" };
}

export async function startWalletTopup(amount: number, deviceKey = "", handset = "") {
  const clean = handset.replace(/\s/g, "");
  const { accountPhone } = await import("@/lib/account-session.server");
  const session = await accountPhone().catch(() => "");
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  let phone = await payableCaptain(sql, session, clean);
  const keyOk = /^[A-Za-z0-9_-]{43,128}$/.test(deviceKey);
  if (!phone && keyOk && /^07\d{9}$/.test(clean)) {
    const { openCaptain } = await import("@/lib/access.server");
    try {
      const actor = await openCaptain(clean, deviceKey);
      if (actor.role === "captain" || actor.role === "owner") phone = actor.phone;
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message === "هذه العملية للكابتن فقط.") {
        phone = await payableCaptain(sql, clean, clean);
        if (phone) await openCaptain(clean, deviceKey);
      } else if (message) {
        throw error;
      }
    }
  }
  if (!phone) throw new Error("سجّل دخول الكابتن أولاً");
  if (!TOPUP_AMOUNTS.includes(amount)) throw new Error("الفئة غير معتمدة");
  limitPayer(phone);
  const config = assertConfigured();
  const now = Date.now();
  const orderId = `wlt${randomUUID().replace(/-/g, "").slice(0, 20)}`;
  const id = randomUUID();
  const externalReferenceId = randomUUID();
  await sql`
    insert into zaincash_orders (id, user_id, amount, title, created_at)
    values (${orderId}, ${phone}, ${amount}, ${"شحن محفظة حرفة"}, ${now})
  `;
  await sql`
    insert into zaincash_payments (
      id, order_id, external_reference_id, transaction_id, amount, status, user_id, redirect_url, created_at, updated_at
    ) values (
      ${id}, ${orderId}, ${externalReferenceId}, ${null}, ${amount}, ${"CREATED"}, ${phone}, ${null}, ${now}, ${now}
    )
  `;
  const response = await gateway("/api/v2/payment-gateway/transaction/init", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      language: config.language,
      externalReferenceId,
      orderId,
      serviceType: config.serviceType,
      amount: { value: amount, currency: "IQD" },
      redirectUrls: { successUrl: SUCCESS_URL, failureUrl: FAILURE_URL },
    }),
  });
  const payload = await readBody(response);
  const created = readInit(payload);
  if (!response.ok || created.error || !isUuid(created.transactionId) || !isGatewayRedirect(created.redirectUrl)) {
    await sql`update zaincash_payments set status = ${"FAILED"}, updated_at = ${Date.now()} where id = ${id} and user_id = ${phone}`;
    logGateway("wallet-init", created.error || `http ${response.status}`);
    throw new Error("تعذر إتمام الدفع");
  }
  await sql`
    update zaincash_payments
    set transaction_id = ${created.transactionId}, redirect_url = ${created.redirectUrl}, status = ${"PENDING"}, updated_at = ${Date.now()}
    where id = ${id} and user_id = ${phone}
  `;
  return { ok: true as const, status: "PENDING" as const, message: publicMessage("PENDING"), redirectUrl: created.redirectUrl, test: config.mode === "test" };
}

const CUSTOMER_TOPUP_AMOUNTS = [5000, 10000, 15000, 20000, 25000, 50000, 100000];

export async function startCustomerWalletTopup(amount: number, deviceKey = "", handset = "") {
  const clean = handset.replace(/\s/g, "");
  const { verifyCustomerActor } = await import("@/lib/customer-wallet.server");
  const actor = await verifyCustomerActor(clean, deviceKey);
  const phone = actor.phone;
  if (!CUSTOMER_TOPUP_AMOUNTS.includes(amount)) throw new Error("الفئة غير معتمدة");
  limitPayer(phone);
  const config = assertConfigured();
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const now = Date.now();
  const orderId = `cwlt${randomUUID().replace(/-/g, "").slice(0, 19)}`;
  const id = randomUUID();
  const externalReferenceId = randomUUID();
  await sql`
    insert into zaincash_orders (id, user_id, amount, title, created_at)
    values (${orderId}, ${phone}, ${amount}, ${"شحن محفظة الزبون · حرفة"}, ${now})
  `;
  await sql`
    insert into zaincash_payments (
      id, order_id, external_reference_id, transaction_id, amount, status, user_id, redirect_url, created_at, updated_at
    ) values (
      ${id}, ${orderId}, ${externalReferenceId}, ${null}, ${amount}, ${"CREATED"}, ${phone}, ${null}, ${now}, ${now}
    )
  `;
  const response = await gateway("/api/v2/payment-gateway/transaction/init", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      language: config.language,
      externalReferenceId,
      orderId,
      serviceType: config.serviceType,
      amount: { value: amount, currency: "IQD" },
      redirectUrls: { successUrl: SUCCESS_URL, failureUrl: FAILURE_URL },
    }),
  });
  const payload = await readBody(response);
  const created = readInit(payload);
  if (!response.ok || created.error || !isUuid(created.transactionId) || !isGatewayRedirect(created.redirectUrl)) {
    await sql`update zaincash_payments set status = ${"FAILED"}, updated_at = ${Date.now()} where id = ${id} and user_id = ${phone}`;
    logGateway("customer-wallet-init", created.error || `http ${response.status}`);
    throw new Error("تعذر إتمام الدفع");
  }
  await sql`
    update zaincash_payments
    set transaction_id = ${created.transactionId}, redirect_url = ${created.redirectUrl}, status = ${"PENDING"}, updated_at = ${Date.now()}
    where id = ${id} and user_id = ${phone}
  `;
  return { ok: true as const, status: "PENDING" as const, message: publicMessage("PENDING"), redirectUrl: created.redirectUrl, test: config.mode === "test" };
}

async function settleWalletPayment(sql: Awaited<ReturnType<typeof import("@/lib/db").getSql>>, row: PaymentRow, phone: string) {
  if (!row.transaction_id) return outcome("REVIEW");
  const inquiry = await inquire(row.transaction_id);
  if (inquiry.orderId && inquiry.orderId !== row.order_id) {
    await sql`update zaincash_payments set status = ${"REVIEW"}, updated_at = ${Date.now()} where id = ${row.id} and user_id = ${phone}`;
    return outcome("REVIEW");
  }
  const status = decideSettlement({
    inquiryStatus: inquiry.status,
    inquiryAmount: inquiry.amount,
    storedAmount: Number(row.amount),
    storedUserId: row.user_id,
    actorUserId: phone,
  });
  const now = Date.now();
  const txn = inquiry.transactionId || row.transaction_id;
  await sql`
    update zaincash_payments
    set status = ${status}, transaction_id = ${txn}, updated_at = ${now}
    where id = ${row.id} and user_id = ${phone}
  `;
  if (status === "SUCCESS") await creditTargetWalletOnce(sql, row.order_id, phone, Number(row.amount), txn);
  return outcome(status);
}

export async function acceptPaymentNotice(token: string) {
  const secret = zaincashConfig().apiKey || zaincashConfig().clientSecret;
  if (!token || !secret) return { http: 401 as const, ok: false as const };
  let claims: ReturnType<typeof webhookClaims>;
  try {
    const checked = await jwtVerify(token, new TextEncoder().encode(secret), { algorithms: ["HS256"] });
    claims = webhookClaims(checked.payload as Record<string, unknown>);
  } catch {
    return { http: 401 as const, ok: false as const };
  }
  if (!claims.eventId || (!isUuid(claims.transactionId) && !/^[A-Za-z0-9_-]{1,64}$/.test(claims.orderId))) {
    return { http: 400 as const, ok: false as const };
  }
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await sql`
    create table if not exists zaincash_events (
      id text primary key,
      created_at bigint not null
    )
  `;
  const seen = await sql<{ id: string }>`select id from zaincash_events where id = ${claims.eventId} limit 1`;
  if (seen[0]) return { http: 200 as const, ok: true as const };
  let row: PaymentRow | null = null;
  if (isUuid(claims.transactionId)) {
    const rows = await sql<PaymentRow>`
      select id, order_id, external_reference_id, transaction_id, amount, status, user_id, redirect_url
      from zaincash_payments
      where transaction_id = ${claims.transactionId}
      limit 1
    `;
    row = rows[0] ?? null;
  }
  if (!row && claims.orderId) {
    const rows = await sql<PaymentRow>`
      select id, order_id, external_reference_id, transaction_id, amount, status, user_id, redirect_url
      from zaincash_payments
      where order_id = ${claims.orderId}
      order by created_at desc
      limit 1
    `;
    row = rows[0] ?? null;
  }
  if (!row) {
    await sql`insert into zaincash_events (id, created_at) values (${claims.eventId}, ${Date.now()}) on conflict (id) do nothing`;
    return { http: 200 as const, ok: true as const };
  }
  if (!row.transaction_id && isUuid(claims.transactionId)) {
    await sql`
      update zaincash_payments
      set transaction_id = ${claims.transactionId}, updated_at = ${Date.now()}
      where id = ${row.id} and transaction_id is null
    `;
    row = { ...row, transaction_id: claims.transactionId };
  }
  const before = row.status;
  const owner = ownerHandset();
  let result: ReturnType<typeof outcome>;
  try {
    if (row.user_id === OWNER_ID) result = await settleRow(sql, row);
    else if (owner && row.user_id === owner) result = await settleOwnerPayment(sql, row);
    else if (/^07\d{9}$/.test(row.user_id)) result = await settleWalletPayment(sql, row, row.user_id);
    else result = outcome("REVIEW");
  } catch {
    return { http: 500 as const, ok: false as const };
  }
  await sql`insert into zaincash_events (id, created_at) values (${claims.eventId}, ${Date.now()}) on conflict (id) do nothing`;
  const phone = /^07\d{9}$/.test(row.user_id) ? row.user_id : owner;
  const isCustomerOrder = row.order_id.startsWith("cwlt");
  const targetUrl = isCustomerOrder ? "/wallet" : "/captain/earn";
  if (phone && result.status === "SUCCESS" && before !== "SUCCESS") {
    const body = isCustomerOrder
      ? `وصل ${Number(row.amount)} دينار عبر زين كاش إلى محفظتك الرقمية في حرفة.`
      : `وصل ${Number(row.amount)} دينار عبر زين كاش إلى محفظة حرفة.`;
    await sql`
      insert into admin_notices (id, phone, title, body, created_at)
      values (${`pay-${claims.eventId}`.slice(0, 80)}, ${phone}, ${"تم الدفع"}, ${body}, ${Date.now()})
    `.catch(() => undefined);
    const { alertPhones } = await import("@/lib/push-dispatch.server");
    await alertPhones([phone], { title: "تم الدفع", body, url: targetUrl }).catch(() => undefined);
  }
  if (phone && (result.status === "FAILED" || result.status === "CANCELLED")) {
    const { alertPhones } = await import("@/lib/push-dispatch.server");
    await alertPhones([phone], {
      title: "تعذر إتمام الدفع",
      body: "لم يكتمل دفع زين كاش. لم يُضف رصيد.",
      url: targetUrl,
    }).catch(() => undefined);
  }
  return { http: 200 as const, ok: true as const };
}

export async function listForOwner() {
  const sql = await ownerSql();
  const hour = 60 * 60 * 1000;
  const cutoff = Date.now() - hour;
  try {
    await sql`
      delete from zaincash_payments
      where status in ('SUCCESS', 'FAILED', 'CANCELLED')
        and coalesce(updated_at, created_at) < ${cutoff}
    `;
    const rows = await sql<{
      id: string;
      order_id: string;
      amount: number;
      status: string;
      user_id: string;
      transaction_id: string | null;
      created_at: number;
    }>`
      select id, order_id, amount, status, user_id, transaction_id, created_at
      from zaincash_payments
      order by created_at desc
      limit 40
    `;
    return rows.map((row) => ({
      id: row.id,
      orderId: row.order_id,
      amount: Number(row.amount),
      status: row.status,
      phone: row.user_id,
      transactionId: row.transaction_id ?? "",
      createdAt: Number(row.created_at),
    }));
  } catch {
    return [];
  }
}

export async function verifyForOwner(id: string) {
  const sql = await ownerSql();
  const rows = await sql<PaymentRow>`
    select id, order_id, external_reference_id, transaction_id, amount, status, user_id, redirect_url
    from zaincash_payments
    where id = ${id}
    limit 1
  `;
  const row = rows[0];
  if (!row) throw new Error("العملية غير موجودة");
  if (!row.transaction_id || !isUuid(row.transaction_id)) {
    await sql`update zaincash_payments set status = ${"REVIEW"}, updated_at = ${Date.now()} where id = ${row.id}`;
    return { status: "REVIEW" as const, message: publicMessage("REVIEW") };
  }
  const inquiry = await inquire(row.transaction_id);
  if (inquiry.orderId && inquiry.orderId !== row.order_id) {
    await sql`update zaincash_payments set status = ${"REVIEW"}, updated_at = ${Date.now()} where id = ${row.id}`;
    return { status: "REVIEW" as const, message: publicMessage("REVIEW") };
  }
  const status = decideSettlement({
    inquiryStatus: inquiry.status,
    inquiryAmount: inquiry.amount,
    storedAmount: Number(row.amount),
    storedUserId: row.user_id,
    actorUserId: row.user_id,
  });
  const txn = inquiry.transactionId || row.transaction_id;
  await sql`
    update zaincash_payments
    set status = ${status}, transaction_id = ${txn}, updated_at = ${Date.now()}
    where id = ${row.id}
  `;
  if (status === "SUCCESS" && /^07\d{9}$/.test(row.user_id)) await creditTargetWalletOnce(sql, row.order_id, row.user_id, Number(row.amount), txn);
  return { status, message: publicMessage(status) };
}

async function settleOwnerPayment(sql: Awaited<ReturnType<typeof import("@/lib/db").getSql>>, row: PaymentRow) {
  const phone = ownerHandset();
  if (!row.transaction_id || phone !== row.user_id) return outcome("REVIEW");
  const inquiry = await inquire(row.transaction_id);
  if (inquiry.orderId && inquiry.orderId !== row.order_id) {
    await sql`update zaincash_payments set status = ${"REVIEW"}, updated_at = ${Date.now()} where id = ${row.id}`;
    return outcome("REVIEW");
  }
  const status = decideSettlement({
    inquiryStatus: inquiry.status,
    inquiryAmount: inquiry.amount,
    storedAmount: Number(row.amount),
    storedUserId: row.user_id,
    actorUserId: phone,
  });
  const txn = inquiry.transactionId || row.transaction_id;
  await sql`
    update zaincash_payments
    set status = ${status}, transaction_id = ${txn}, updated_at = ${Date.now()}
    where id = ${row.id} and user_id = ${phone}
  `;
  if (status === "SUCCESS") await creditTargetWalletOnce(sql, row.order_id, phone, Number(row.amount), txn);
  return outcome(status);
}

async function creditTargetWalletOnce(
  sql: Awaited<ReturnType<typeof import("@/lib/db").getSql>>,
  orderId: string,
  phone: string,
  amount: number,
  transactionId: string,
) {
  if (orderId.startsWith("cwlt")) {
    const { creditCustomerWalletOnce } = await import("@/lib/customer-wallet.server");
    await creditCustomerWalletOnce(sql, phone, amount, `zc-${transactionId}`, "شحن محفظة الزبون عبر بوابة زين كاش");
    return;
  }
  await creditWalletOnce(sql, phone, amount, transactionId);
}

export async function creditWalletOnce(sql: Awaited<ReturnType<typeof import("@/lib/db").getSql>>, phone: string, amount: number, transactionId: string) {
  await sql`
    create table if not exists wallet_logs (
      id text primary key,
      phone text not null,
      amount integer not null,
      kind text not null,
      reference text not null unique,
      created_at bigint not null
    )
  `;
  const reference = `zc-${transactionId}`;
  const used = await sql<{ id: string }>`select id from wallet_logs where reference = ${reference} limit 1`;
  if (used[0]) return;
  const now = Date.now();
  await sql`
    insert into captain_wallet (phone, balance, updated_at)
    values (${phone}, ${WELCOME_CREDIT}, ${now})
    on conflict (phone) do nothing
  `;
  await sql`
    insert into wallet_logs (id, phone, amount, kind, reference, created_at)
    values (${reference}, ${phone}, ${amount}, ${"TOPUP"}, ${reference}, ${now})
  `;
  await sql`update captain_wallet set balance = balance + ${amount}, updated_at = ${now} where phone = ${phone}`;
  const { recordOwnerZainCashEntry } = await import("@/lib/customer-wallet.server");
  await recordOwnerZainCashEntry(sql, {
    source: "CAPTAIN_TOPUP",
    phone,
    amount,
    reference: `cap-log-${reference}`,
    note: "شحن محفظة الكابتن عبر بوابة زين كاش",
    createdAt: now,
  }).catch(() => undefined);
}
