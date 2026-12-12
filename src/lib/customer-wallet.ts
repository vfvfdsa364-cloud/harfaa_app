import { createServerFn } from "@tanstack/react-start";
import { MAX_ONLINE_PAY_IQD, MIN_ONLINE_PAY_IQD } from "@/lib/finance-ledger";

function cleanDevice(input: unknown) {
  const key = String((input as { deviceKey?: unknown } | null)?.deviceKey ?? "");
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(key)) throw new Error("تعذر تثبيت هذا الجهاز.");
  return key;
}

function cleanPhone(input: unknown) {
  const phone = String((input as { phone?: unknown } | null)?.phone ?? "").replace(/\s/g, "");
  if (!/^07\d{9}$/.test(phone)) throw new Error("سجّل رقم هاتف عراقي أولاً.");
  return phone;
}

function cleanReceiptImage(raw: string) {
  if (!raw) return "";
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(raw);
  if (!match) throw new Error("يُسمح بالصور فقط (JPG / PNG / WEBP).");
  const bytes = Math.floor((match[2].length * 3) / 4);
  if (bytes <= 0 || bytes >= 5 * 1024 * 1024) throw new Error("حجم الصورة أكبر من 5 ميغابايت.");
  return raw;
}

export const readCustomerWallet = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({
    phone: cleanPhone(input),
    deviceKey: cleanDevice(input),
  }))
  .handler(async ({ data }) => {
    const { readCustomerWalletServer } = await import("./customer-wallet.server");
    return readCustomerWalletServer(data.phone, data.deviceKey);
  });

export const submitCustomerTopUpReceipt = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: unknown; amount?: unknown; reference?: unknown; image?: unknown; deviceKey?: unknown };
    const phone = cleanPhone(row);
    const deviceKey = cleanDevice(row);
    const amount = Math.round(Number(row.amount) || 0);
    if (!Number.isFinite(amount) || amount < MIN_ONLINE_PAY_IQD || amount > MAX_ONLINE_PAY_IQD) {
      throw new Error("المبلغ يجب أن يكون بين 1,000 و 5,000,000 دينار.");
    }
    const reference = String(row.reference ?? "").replace(/\s/g, "").slice(0, 40);
    if (!/^[A-Za-z0-9-]{6,40}$/.test(reference)) {
      throw new Error("رقم عملية زين كاش يجب أن يكون 6 خانات على الأقل.");
    }
    const image = cleanReceiptImage(String(row.image ?? ""));
    return { phone, deviceKey, amount, reference, image };
  })
  .handler(async ({ data }) => {
    const { submitCustomerReceiptServer } = await import("./customer-wallet.server");
    return submitCustomerReceiptServer(data);
  });

export const payCaptainOnline = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { jobId?: unknown; amount?: unknown; phone?: unknown; deviceKey?: unknown };
    const phone = cleanPhone(row);
    const deviceKey = cleanDevice(row);
    const jobId = String(row.jobId ?? "").trim().slice(0, 80);
    if (!/^[A-Za-z0-9_-]{4,80}$/.test(jobId)) throw new Error("رقم الطلب غير صالح.");
    const amount = Math.round(Number(row.amount) || 0);
    if (!Number.isFinite(amount) || amount < MIN_ONLINE_PAY_IQD || amount > MAX_ONLINE_PAY_IQD) {
      throw new Error("المبلغ يجب أن يكون بين 1,000 و 5,000,000 دينار.");
    }
    return { jobId, amount, phone, deviceKey };
  })
  .handler(async ({ data }) => {
    const { payCaptainFromCustomerWalletServer } = await import("./customer-wallet.server");
    return payCaptainFromCustomerWalletServer(data);
  });

export const readOwnerZainCashTreasury = createServerFn({ method: "POST" })
  .validator(() => ({}))
  .handler(async () => {
    const { readOwnerZainCashTreasuryServer } = await import("./customer-wallet.server");
    return readOwnerZainCashTreasuryServer();
  });

export const approveCustomerTopUpReceipt = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const id = String((input as { id?: unknown } | null)?.id ?? "").trim().slice(0, 100);
    if (id.length < 4) throw new Error("الوصل غير موجود.");
    return { id };
  })
  .handler(async ({ data }) => {
    const { approveCustomerReceiptServer } = await import("./customer-wallet.server");
    return approveCustomerReceiptServer(data.id);
  });

export const rejectCustomerTopUpReceipt = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const id = String((input as { id?: unknown } | null)?.id ?? "").trim().slice(0, 100);
    if (id.length < 4) throw new Error("الوصل غير موجود.");
    return { id };
  })
  .handler(async ({ data }) => {
    const { rejectCustomerReceiptServer } = await import("./customer-wallet.server");
    return rejectCustomerReceiptServer(data.id);
  });

export const recordOwnerZainCashWithdrawal = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { amount?: unknown; destinationPhone?: unknown; reference?: unknown; note?: unknown; clientKey?: unknown };
    const amount = Math.round(Number(row.amount) || 0);
    if (!Number.isFinite(amount) || amount < MIN_ONLINE_PAY_IQD) {
      throw new Error("أقل مبلغ للسحب هو 1,000 دينار.");
    }
    const destinationPhone = String(row.destinationPhone ?? "").replace(/\s/g, "");
    if (destinationPhone && !/^07\d{9}$/.test(destinationPhone)) {
      throw new Error("رقم محفظة زين كاش غير صالح.");
    }
    const reference = String(row.reference ?? "").replace(/[<>]/g, "").trim().slice(0, 80);
    if (reference && !/^ZC[A-Za-z0-9_-]{0,40}$/.test(reference)) {
      throw new Error("رقم المرجع اختياري ويبدأ بـ ZC.");
    }
    const note = String(row.note ?? "").replace(/[<>]/g, "").trim().slice(0, 200);
    const clientKey = String(row.clientKey ?? "").replace(/[^A-Za-z0-9]/g, "").slice(0, 64);
    if (clientKey && clientKey.length < 8) throw new Error("تعذر تثبيت عملية السحب.");
    return { amount, destinationPhone, reference, note, clientKey };
  })
  .handler(async ({ data }) => {
    const { recordOwnerZainCashWithdrawalServer } = await import("./customer-wallet.server");
    return recordOwnerZainCashWithdrawalServer(data);
  });
