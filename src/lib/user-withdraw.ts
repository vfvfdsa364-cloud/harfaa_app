import { createServerFn } from "@tanstack/react-start";
import { isUserPayoutMethod } from "@/lib/user-payout";

export const withdrawOwnBalance = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; amount?: number; method?: string; wallet?: string; clientKey?: string; deviceKey?: string };
    const phone = String(row.phone ?? "").replace(/\s/g, "");
    const wallet = String(row.wallet ?? "").replace(/\s/g, "");
    const method = String(row.method ?? "");
    const clientKey = String(row.clientKey ?? "");
    const deviceKey = String(row.deviceKey ?? "");
    if (!/^07\d{9}$/.test(phone) || !/^07\d{9}$/.test(wallet)) throw new Error("رقم المحفظة عراقي من 11 خانة ويبدأ بـ 07.");
    if (!isUserPayoutMethod(method)) throw new Error("اختر زين كاش أو آسيا حوالة أو سوبر كي.");
    if (!/^[A-Za-z0-9]{16,80}$/.test(clientKey)) throw new Error("تعذر تثبيت عملية السحب.");
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(deviceKey)) throw new Error("تعذر تثبيت هذا الجهاز.");
    return { phone, wallet, method, clientKey, deviceKey, amount: Math.round(Number(row.amount) || 0) };
  })
  .handler(async ({ data }) => {
    const { withdrawOwnBalance: run } = await import("./user-payout.server");
    return run(data);
  });
