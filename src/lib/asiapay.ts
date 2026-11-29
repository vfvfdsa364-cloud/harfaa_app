import { createServerFn } from "@tanstack/react-start";

export const asiaHawalaGate = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    if (input && typeof input === "object" && Object.keys(input as object).length > 0) throw new Error("طلب غير صالح");
    return {};
  })
  .handler(async () => {
    const { asiaHawalaGate: gate } = await import("./asiapay.server");
    return gate();
  });

export const startAsiaTopup = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const amount = Number((input as { amount?: unknown } | null)?.amount);
    const deviceKey = String((input as { deviceKey?: unknown } | null)?.deviceKey ?? "");
    if (![5000, 10000, 15000, 20000, 25000].includes(amount)) throw new Error("الفئة غير معتمدة");
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(deviceKey)) throw new Error("تعذر التحقق من هذا الجهاز.");
    return { amount, deviceKey };
  })
  .handler(async ({ data }) => {
    const { startAsiaTopup: begin } = await import("./asiapay.server");
    return begin(data.amount, data.deviceKey);
  });

export const confirmAsiaTopup = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const orderId = String((input as { orderId?: unknown } | null)?.orderId ?? "");
    const deviceKey = String((input as { deviceKey?: unknown } | null)?.deviceKey ?? "");
    if (!/^asia[a-z0-9]{10,24}$/.test(orderId)) throw new Error("عملية غير صالحة");
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(deviceKey)) throw new Error("تعذر التحقق من هذا الجهاز.");
    return { orderId, deviceKey };
  })
  .handler(async ({ data }) => {
    const { confirmAsiaTopup: confirm } = await import("./asiapay.server");
    return confirm(data.orderId, data.deviceKey);
  });
