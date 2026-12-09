import { createServerFn } from "@tanstack/react-start";

function deviceOf(input: unknown) {
  const key = String((input as { deviceKey?: string } | null)?.deviceKey ?? "");
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(key)) throw new Error("تعذر تثبيت هذا الجهاز.");
  return key;
}

function orderOf(input: unknown) {
  const id = String((input as { orderId?: string } | null)?.orderId ?? "").slice(0, 80);
  if (id.length < 4) throw new Error("الطلب غير موجود.");
  return id;
}

export const rosterPulse = createServerFn({ method: "GET" }).handler(async () => {
  const { rosterPulse: run } = await import("@/lib/match-desk.server");
  return run();
});

export const listTradeCaptains = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const tradeId = String((input as { tradeId?: string } | null)?.tradeId ?? "").trim().slice(0, 48);
    if (!tradeId) throw new Error("الحرفة غير معروفة.");
    return { tradeId };
  })
  .handler(async ({ data }) => {
    const { listTradeCaptains: run } = await import("@/lib/captain-roster.server");
    return run(data.tradeId);
  });

export const setRadar = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { radarEnabled?: boolean; smartAlertsEnabled?: boolean };
    return { radarEnabled: Boolean(row.radarEnabled), smartAlertsEnabled: Boolean(row.smartAlertsEnabled), deviceKey: deviceOf(input) };
  })
  .handler(async ({ data }) => {
    const { setRadar: run } = await import("@/lib/match-desk.server");
    return run(data);
  });

export const heartbeat = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { lat?: number; lng?: number; accuracy?: number; tradeId?: string };
    const lat = Number(row.lat);
    const lng = Number(row.lng);
    const accuracy = Number(row.accuracy);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new Error("الموقع غير معروف.");
    const tradeId = String(row.tradeId ?? "").trim().slice(0, 40);
    return {
      lat,
      lng,
      accuracy: Number.isFinite(accuracy) && accuracy >= 0 && accuracy <= 5000 ? accuracy : null,
      tradeId,
      deviceKey: deviceOf(input),
    };
  })
  .handler(async ({ data }) => {
    const { heartbeat: run } = await import("@/lib/match-desk.server");
    return run(data);
  });

const inflight = new Set<string>();

export function searchRunning(orderId: string) {
  return inflight.has(orderId);
}

export function holdSearch(orderId: string) {
  inflight.add(orderId);
}

export function releaseSearch(orderId: string) {
  inflight.delete(orderId);
}

export const startSearch = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { clientKey?: string };
    const phone = String((input as { phone?: string } | null)?.phone ?? "").replace(/\s/g, "");
    const clientKey = String(row.clientKey ?? "").slice(0, 80);
    return { orderId: orderOf(input), deviceKey: deviceOf(input), clientKey, phone: /^07\d{9}$/.test(phone) ? phone : "" };
  })
  .handler(async ({ data }) => {
    const { startSearch: run } = await import("@/lib/match-desk.server");
    return run(data);
  });

export const respondOffer = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { offerId?: string; accept?: boolean };
    const offerId = String(row.offerId ?? "").slice(0, 80);
    if (offerId.length < 4) throw new Error("العرض غير موجود.");
    return { offerId, accept: Boolean(row.accept), deviceKey: deviceOf(input) };
  })
  .handler(async ({ data }) => {
    const { respondOffer: run } = await import("@/lib/match-desk.server");
    return run(data);
  });

export const settlePrice = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { offerId?: string; action?: string; amount?: number };
    const action = row.action;
    if (action !== "agree" && action !== "counter" && action !== "decline" && action !== "accept" && action !== "reject" && action !== "rebid") {
      throw new Error("إجراء السعر غير معروف.");
    }
    const kind: "agree" | "counter" | "decline" | "accept" | "reject" | "rebid" = action;
    return {
      orderId: orderOf(input),
      offerId: String(row.offerId ?? "").slice(0, 80),
      action: kind,
      amount: Math.max(0, Math.round(Number(row.amount) || 0)),
      deviceKey: deviceOf(input),
    };
  })
  .handler(async ({ data }) => {
    const { settlePrice: run } = await import("@/lib/match-desk.server");
    return run(data);
  });

export const customerRespond = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { accept?: boolean };
    return { orderId: orderOf(input), accept: Boolean(row.accept), deviceKey: deviceOf(input) };
  })
  .handler(async ({ data }) => {
    const { customerRespond: run } = await import("@/lib/match-desk.server");
    return run(data);
  });

export const customerWatch = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const phone = String((input as { phone?: string } | null)?.phone ?? "").replace(/\s/g, "");
    return { orderId: orderOf(input), deviceKey: deviceOf(input), phone: /^07\d{9}$/.test(phone) ? phone : "" };
  })
  .handler(async ({ data }) => {
    const { customerWatch: run } = await import("@/lib/match-desk.server");
    return run(data.orderId, data.deviceKey, data.phone);
  });

export const engageOpenOrder = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const phone = String((input as { phone?: string } | null)?.phone ?? "").replace(/\s/g, "");
    return { orderId: orderOf(input), deviceKey: deviceOf(input), phone: /^07\d{9}$/.test(phone) ? phone : "" };
  })
  .handler(async ({ data }) => {
    const { engageOpenOrder: run } = await import("@/lib/match-desk.server");
    return run(data);
  });

export const captainWatch = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ deviceKey: deviceOf(input) }))
  .handler(async ({ data }) => {
    const { captainWatch: run } = await import("@/lib/match-desk.server");
    return run(data.deviceKey);
  });
