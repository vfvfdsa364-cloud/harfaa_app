import { createServerFn } from "@tanstack/react-start";
import { toIraqiPhone } from "@/lib/phone";
import { normalizeDigits } from "@/lib/captain-identity";

export type { OfficialIdPhase, OfficialIdRecordStatus, OfficialIdStatusView } from "@/lib/official-id-guard";
export type { OwnerOfficialIdItem } from "@/lib/official-id-guard.server";

export const readMyOfficialIdStatus = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; deviceKey?: string };
    return {
      phone: toIraqiPhone(row.phone),
      deviceKey: String(row.deviceKey ?? "").slice(0, 128),
    };
  })
  .handler(async ({ data }) => {
    const { readMyOfficialIdStatusServer } = await import("@/lib/official-id-guard.server");
    return readMyOfficialIdStatusServer(data);
  });

export const submitMyOfficialNationalId = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as {
      phone?: string;
      deviceKey?: string;
      nationalId?: string;
      nationalIdImagePath?: string;
    };
    const phone = toIraqiPhone(row.phone);
    if (!phone) throw new Error("رقم الهاتف غير صالح.");
    const deviceKey = String(row.deviceKey ?? "").trim();
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(deviceKey)) {
      throw new Error("تعذر تثبيت هذا الجهاز.");
    }
    return {
      phone,
      deviceKey,
      nationalId: normalizeDigits(String(row.nationalId ?? "")).slice(0, 16),
      nationalIdImagePath: String(row.nationalIdImagePath ?? "").trim().slice(0, 180),
    };
  })
  .handler(async ({ data }) => {
    const { submitMyOfficialNationalIdServer } = await import("@/lib/official-id-guard.server");
    return submitMyOfficialNationalIdServer(data);
  });

export const listOwnerOfficialIds = createServerFn({ method: "GET" }).handler(async () => {
  const { listOwnerOfficialIdsServer } = await import("@/lib/official-id-guard.server");
  return listOwnerOfficialIdsServer();
});

export const decideOwnerOfficialId = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; action?: string; note?: string };
    const phone = toIraqiPhone(row.phone);
    if (!phone) throw new Error("رقم الهاتف غير صالح.");
    const action: "allow_team" | "revoke_team" | "approve" | "reject" | null =
      row.action === "allow_team" ||
      row.action === "revoke_team" ||
      row.action === "approve" ||
      row.action === "reject"
        ? row.action
        : null;
    if (!action) throw new Error("الإجراء غير معروف.");
    return {
      phone,
      action,
      note: String(row.note ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 240),
    };
  })
  .handler(async ({ data }) => {
    const { decideOwnerOfficialIdServer } = await import("@/lib/official-id-guard.server");
    return decideOwnerOfficialIdServer(data);
  });
