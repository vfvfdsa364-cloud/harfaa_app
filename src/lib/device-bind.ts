import { createServerFn } from "@tanstack/react-start";

function pair(input: unknown) {
  const row = (input ?? {}) as { phone?: string; deviceKey?: string };
  const phone = String(row.phone ?? "").replace(/\s/g, "");
  const deviceKey = String(row.deviceKey ?? "");
  if (!/^07\d{9}$/.test(phone)) throw new Error("سجّل دخول الكابتن أولاً");
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(deviceKey)) throw new Error("تعذر تثبيت هذا الجهاز.");
  return { phone, deviceKey };
}

export const deviceLinkStatus = createServerFn({ method: "POST" })
  .inputValidator(pair)
  .handler(async ({ data }) => {
    const { deviceLinkState } = await import("./device-bind.server");
    return deviceLinkState(data.phone, data.deviceKey);
  });

export const askDeviceLink = createServerFn({ method: "POST" })
  .inputValidator(pair)
  .handler(async ({ data }) => {
    const { requestDeviceLink } = await import("./device-bind.server");
    return requestDeviceLink(data.phone, data.deviceKey);
  });

export const useDeviceCode = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const base = pair(input);
    const code = String((input as { code?: string } | null)?.code ?? "").replace(/\s/g, "");
    if (!/^\d{6}$/.test(code)) throw new Error("الرمز غير صالح");
    return { ...base, code };
  })
  .handler(async ({ data }) => {
    const { redeemDeviceCode } = await import("./device-bind.server");
    return redeemDeviceCode(data.phone, data.deviceKey, data.code);
  });

export const ownerDeviceLinks = createServerFn({ method: "POST" })
  .inputValidator(() => ({}))
  .handler(async () => {
    const { listDeviceLinks } = await import("./device-bind.server");
    return listDeviceLinks();
  });

export const ownerDeviceDecide = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const row = (input ?? {}) as { id?: string; approve?: boolean };
    const id = String(row.id ?? "");
    if (!/^[0-9]+-[a-f0-9]{8}$/.test(id)) throw new Error("الطلب غير موجود");
    return { id, approve: Boolean(row.approve) };
  })
  .handler(async ({ data }) => {
    const { decideDeviceLink } = await import("./device-bind.server");
    return decideDeviceLink(data.id, data.approve);
  });

export const ownerDeviceCode = createServerFn({ method: "POST" })
  .inputValidator(() => ({}))
  .handler(async () => {
    const { issueDeviceCode } = await import("./device-bind.server");
    return issueDeviceCode();
  });

export async function deviceReady(phone: string) {
  const { deviceKey } = await import("@/lib/device-key");
  const key = deviceKey();
  const row = await deviceLinkStatus({ data: { phone: phone.replace(/\s/g, ""), deviceKey: key } });
  if (row.state === "locked") return "محاولات كثيرة. حاول لاحقاً.";
  if (row.state === "none" || row.state === "rejected") {
    void askDeviceLink({ data: { phone: phone.replace(/\s/g, ""), deviceKey: key } }).catch(() => undefined);
  }
  return "";
}

