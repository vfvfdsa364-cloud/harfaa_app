/** Pure ZainCash v2 rules. No credentials and no I/O. */

export const PUBLIC_ORIGIN = "https://harfaa.com";
export const SUCCESS_URL = `${PUBLIC_ORIGIN}/pay/zaincash/success`;
export const FAILURE_URL = `${PUBLIC_ORIGIN}/pay/zaincash/failure`;
export const NOTIFY_URL = `${PUBLIC_ORIGIN}/pay/zaincash/notify`;
export const PAYMENT_LIMIT = 5;
export const PAYMENT_WINDOW_MS = 60_000;
export const TOKEN_SKEW_MS = 60_000;

const AMOUNT_KEYS = new Set(["amount", "value", "currency", "price", "total", "iqd"]);
const IDENTITY_KEYS = new Set(["userid", "user_id", "client_secret", "clientsecret", "apikey", "api_key"]);

export type PayStatus = "CREATED" | "PENDING" | "SUCCESS" | "FAILED" | "CANCELLED" | "REVIEW";

export function gatewayLanguage(raw: string | undefined) {
  const value = String(raw ?? "ar").trim().toLowerCase();
  if (value === "en" || value === "ku") return value;
  return "ar";
}

export function tokenFresh(expiresAtMs: number, now: number) {
  return expiresAtMs - TOKEN_SKEW_MS > now;
}

export function normalizeStatus(raw: unknown): PayStatus {
  const value = String(raw ?? "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (["SUCCESS", "SUCCESSFUL", "COMPLETED", "PAID", "COMPLETE"].includes(value)) return "SUCCESS";
  if (["FAILED", "FAILURE", "DECLINED", "ERROR", "REJECTED"].includes(value)) return "FAILED";
  if (["CANCELLED", "CANCELED", "CANCEL"].includes(value)) return "CANCELLED";
  if (["PENDING", "PROCESSING", "CREATED", "INITIATED", "IN_PROGRESS"].includes(value)) return "PENDING";
  return "REVIEW";
}

export function publicMessage(status: PayStatus | string) {
  if (status === "SUCCESS") return "تم الدفع بنجاح";
  if (status === "FAILED" || status === "CANCELLED") return "تعذر إتمام الدفع";
  return "العملية قيد المراجعة";
}

export function rejectClientMoney(input: unknown) {
  if (!input || typeof input !== "object") return;
  for (const key of Object.keys(input as Record<string, unknown>)) {
    const name = key.toLowerCase();
    if (AMOUNT_KEYS.has(name) || IDENTITY_KEYS.has(name)) {
      throw new Error("المبلغ يُحسب على السيرفر فقط");
    }
  }
}

export function parseOrderId(input: unknown) {
  rejectClientMoney(input);
  const row = (input ?? {}) as { orderId?: unknown };
  const orderId = String(row.orderId ?? "").trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(orderId)) throw new Error("طلب غير صالح");
  return { orderId };
}

export function parseConfirm(input: unknown) {
  rejectClientMoney(input);
  const row = (input ?? {}) as { orderId?: unknown; transactionId?: unknown; token?: unknown; id?: unknown };
  const orderId = String(row.orderId ?? "").trim();
  const transactionId = String(row.transactionId ?? row.id ?? "").trim();
  const token = String(row.token ?? "").trim();
  if (orderId && !/^[A-Za-z0-9_-]{1,64}$/.test(orderId)) throw new Error("طلب غير صالح");
  if (transactionId && !isUuid(transactionId)) throw new Error("عملية غير صالحة");
  if (token.length > 8000) throw new Error("عملية غير صالحة");
  return { orderId, transactionId, token };
}

export function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function iqdAmount(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 100_000_000) return value;
  if (typeof value === "string" && /^\d{1,9}$/.test(value)) {
    const parsed = Number(value);
    return parsed > 0 ? parsed : null;
  }
  if (value && typeof value === "object" && "value" in value) {
    return iqdAmount((value as { value: unknown }).value);
  }
  return null;
}

export function readInquiry(payload: unknown) {
  const row = (payload ?? {}) as {
    status?: unknown;
    transactionDetails?: { transactionId?: unknown; orderId?: unknown; amount?: unknown };
  };
  const details = row.transactionDetails ?? {};
  return {
    status: normalizeStatus(row.status),
    amount: iqdAmount(details.amount),
    transactionId: typeof details.transactionId === "string" ? details.transactionId : "",
    orderId: typeof details.orderId === "string" ? details.orderId : "",
  };
}

export function readInit(payload: unknown) {
  const row = (payload ?? {}) as {
    redirectUrl?: unknown;
    transactionDetails?: { transactionId?: unknown };
    err?: { msg?: unknown };
  };
  return {
    redirectUrl: typeof row.redirectUrl === "string" ? row.redirectUrl : "",
    transactionId: typeof row.transactionDetails?.transactionId === "string" ? row.transactionDetails.transactionId : "",
    error: typeof row.err?.msg === "string" ? row.err.msg : "",
  };
}

export function officialGatewayHost(baseUrl: string) {
  try {
    const parsed = new URL(baseUrl);
    const host = parsed.hostname.toLowerCase();
    const official = host === "pg-api.zaincash.iq" || host === "test.zaincash.iq" || host === "pg-api-test.zaincash.iq";
    return parsed.protocol === "https:" && official;
  } catch {
    return false;
  }
}

export function isGatewayRedirect(url: string) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return parsed.protocol === "https:" && (host === "zaincash.iq" || host.endsWith(".zaincash.iq"));
  } catch {
    return false;
  }
}

export function shouldReuse(status: string) {
  return status === "CREATED" || status === "PENDING" || status === "SUCCESS" || status === "REVIEW";
}

export function decideSettlement(input: {
  inquiryStatus: PayStatus;
  inquiryAmount: number | null;
  storedAmount: number;
  storedUserId: string;
  actorUserId: string;
}) {
  if (!input.actorUserId || input.actorUserId !== input.storedUserId) return "REVIEW" as const;
  if (input.inquiryStatus === "SUCCESS") {
    if (input.inquiryAmount !== null && input.inquiryAmount === input.storedAmount) return "SUCCESS" as const;
    return "REVIEW" as const;
  }
  if (input.inquiryStatus === "FAILED") return "FAILED" as const;
  if (input.inquiryStatus === "CANCELLED") return "CANCELLED" as const;
  if (input.inquiryStatus === "PENDING" || input.inquiryStatus === "CREATED") return "PENDING" as const;
  return "REVIEW" as const;
}

export function claimsFromJwtPayload(payload: Record<string, unknown>) {
  const amount = iqdAmount(payload.amount ?? payload.value);
  return {
    transactionId: stringClaim(payload, ["transactionId", "transaction_id", "id"]),
    orderId: stringClaim(payload, ["orderId", "order_id"]),
    status: normalizeStatus(payload.status),
    amount,
  };
}

export function webhookClaims(payload: Record<string, unknown>) {
  const nested = payload.data;
  const data = nested && typeof nested === "object" ? (nested as Record<string, unknown>) : payload;
  const money = data.amount;
  const value = money && typeof money === "object" ? (money as { value?: unknown }).value : money;
  return {
    eventId: stringClaim(payload, ["eventId", "event_id"]).slice(0, 80),
    transactionId: stringClaim(data, ["transactionId", "transaction_id", "id"]),
    orderId: stringClaim(data, ["orderId", "order_id"]),
    status: normalizeStatus(data.currentStatus ?? data.status),
    amount: iqdAmount(value),
  };
}

function stringClaim(payload: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = payload[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}
