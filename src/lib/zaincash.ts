import { createServerFn } from "@tanstack/react-start";
import { parseConfirm, rejectClientMoney } from "@/lib/zaincash-policy";

export const zaincashGate = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (input && typeof input === "object" && Object.keys(input as object).length > 0) {
      throw new Error("طلب غير صالح");
    }
    return {};
  })
  .handler(async () => {
    const { gateForOwner } = await import("./zaincash.server");
    return gateForOwner();
  });

export const startZaincashPayment = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    rejectClientMoney(input);
    const orderId = String((input as { orderId?: unknown } | null)?.orderId ?? "").trim();
    if (orderId && !/^[A-Za-z0-9_-]{1,64}$/.test(orderId)) throw new Error("طلب غير صالح");
    return { orderId };
  })
  .handler(async ({ data }) => {
    const { startPayment } = await import("./zaincash.server");
    return startPayment(data.orderId);
  });

export const startWalletTopup = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const amount = Number((input as { amount?: unknown } | null)?.amount);
    const rawKey = String((input as { deviceKey?: unknown } | null)?.deviceKey ?? "");
    const deviceKey = /^[A-Za-z0-9_-]{43,128}$/.test(rawKey) ? rawKey : "";
    const phone = String((input as { phone?: unknown } | null)?.phone ?? "").replace(/\s/g, "");
    if (![5000, 10000, 15000, 20000, 25000].includes(amount)) throw new Error("الفئة غير معتمدة");
    if (phone && !/^07\d{9}$/.test(phone)) throw new Error("رقم الكابتن غير صالح");
    return { amount, deviceKey, phone };
  })
  .handler(async ({ data }) => {
    const { startWalletTopup: begin } = await import("./zaincash.server");
    return begin(data.amount, data.deviceKey, data.phone);
  });

export const startCustomerWalletTopup = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const amount = Number((input as { amount?: unknown } | null)?.amount);
    const rawKey = String((input as { deviceKey?: unknown } | null)?.deviceKey ?? "");
    const deviceKey = /^[A-Za-z0-9_-]{43,128}$/.test(rawKey) ? rawKey : "";
    const phone = String((input as { phone?: unknown } | null)?.phone ?? "").replace(/\s/g, "");
    if (![5000, 10000, 15000, 20000, 25000, 50000, 100000].includes(amount)) throw new Error("الفئة غير معتمدة");
    if (phone && !/^07\d{9}$/.test(phone)) throw new Error("رقم الهاتف غير صالح");
    return { amount, deviceKey, phone };
  })
  .handler(async ({ data }) => {
    const { startCustomerWalletTopup: begin } = await import("./zaincash.server");
    return begin(data.amount, data.deviceKey, data.phone);
  });

export const walletTopupGate = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (input && typeof input === "object" && Object.keys(input as object).length > 0) throw new Error("طلب غير صالح");
    return {};
  })
  .handler(async () => {
    const { walletTopupGate: gate } = await import("./zaincash.server");
    return gate();
  });

export const confirmZaincashPayment = createServerFn({ method: "POST" })
  .validator((input: unknown) => parseConfirm(input))
  .handler(async ({ data }) => {
    const { confirmPayment } = await import("./zaincash.server");
    return confirmPayment(data);
  });

export const listZaincashPayments = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (input && typeof input === "object" && Object.keys(input as object).length > 0) throw new Error("طلب غير صالح");
    return {};
  })
  .handler(async () => {
    const { listForOwner } = await import("./zaincash.server");
    return listForOwner();
  });

export const verifyZaincashPayment = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const id = String((input as { id?: unknown } | null)?.id ?? "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      throw new Error("عملية غير صالحة");
    }
    return { id };
  })
  .handler(async ({ data }) => {
    const { verifyForOwner } = await import("./zaincash.server");
    return verifyForOwner(data.id);
  });
