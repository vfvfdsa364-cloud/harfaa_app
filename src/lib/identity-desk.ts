import { createServerFn } from "@tanstack/react-start";
import { toIraqiPhone } from "@/lib/phone";
import { normalizeDigits } from "@/lib/captain-identity";

function phoneOf(input: unknown) {
  const phone = toIraqiPhone((input as { phone?: string } | null)?.phone);
  if (!phone) throw new Error("رقم الهاتف غير صالح.");
  return phone;
}

export const listIdentityDesk = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const filter = String((input as { filter?: string } | null)?.filter ?? "all");
    if (!["all", "none", "active", "soon", "expired"].includes(filter)) throw new Error("تصفية غير صالحة.");
    return { filter: filter as "all" | "none" | "active" | "soon" | "expired" };
  })
  .handler(async ({ data }) => {
    const { listIdentityDeskServer } = await import("@/lib/identity-dossier.server");
    return listIdentityDeskServer(data.filter);
  });

export const revealNationalId = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ phone: phoneOf(input) }))
  .handler(async ({ data }) => {
    const { revealNationalIdServer } = await import("@/lib/identity-dossier.server");
    return revealNationalIdServer(data.phone);
  });

export const downloadDossier = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ phone: phoneOf(input) }))
  .handler(async ({ data }) => {
    const { downloadDossierServer } = await import("@/lib/identity-dossier.server");
    return downloadDossierServer(data.phone);
  });

export const exportJudicialFile = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; orderNo?: string; orderDate?: string; court?: string; requester?: string; officer?: string };
    const clean = (value: unknown, max: number) => String(value ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
    return {
      phone: phoneOf(row),
      orderNo: clean(row.orderNo, 80),
      orderDate: clean(row.orderDate, 40),
      court: clean(row.court, 120),
      requester: clean(row.requester, 120),
      officer: clean(row.officer, 120),
    };
  })
  .handler(async ({ data }) => {
    const { exportJudicialServer } = await import("@/lib/identity-dossier.server");
    return exportJudicialServer(data);
  });

export const ownerCorrectNationalId = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; nationalId?: string; reason?: string };
    return {
      phone: phoneOf(row),
      nationalId: normalizeDigits(String(row.nationalId ?? "")).slice(0, 12),
      reason: String(row.reason ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 300),
    };
  })
  .handler(async ({ data }) => {
    const { ownerCorrectNationalIdServer } = await import("@/lib/identity-dossier.server");
    return ownerCorrectNationalIdServer(data.phone, data.nationalId, data.reason);
  });

export const readMyIdentity = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; deviceKey?: string; role?: string };
    return {
      phone: toIraqiPhone(row.phone),
      deviceKey: String(row.deviceKey ?? "").slice(0, 128),
      role: row.role === "captain" ? "captain" as const : "customer" as const,
    };
  })
  .handler(async ({ data }) => {
    const { readMyIdentityServer } = await import("@/lib/identity-dossier.server");
    return readMyIdentityServer(data.phone, data.deviceKey, data.role);
  });

export const renewMyFile = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; deviceKey?: string; role?: string };
    return {
      phone: toIraqiPhone(row.phone),
      deviceKey: String(row.deviceKey ?? "").slice(0, 128),
      role: row.role === "captain" ? "captain" as const : "customer" as const,
    };
  })
  .handler(async ({ data }) => {
    const { renewMyFileServer } = await import("@/lib/identity-dossier.server");
    return renewMyFileServer(data.phone, data.deviceKey, data.role);
  });
