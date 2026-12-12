import { createServerFn } from "@tanstack/react-start";
import { toIraqiPhone } from "@/lib/phone";

function cleanPhone(value: unknown) {
  const phone = toIraqiPhone(value);
  if (!phone) throw new Error("رقم الهاتف عراقي من 11 خانة ويبدأ بـ 07.");
  return phone;
}

function validKey(value: unknown) {
  const key = String(value ?? "");
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(key)) throw new Error("تعذر تثبيت هذا الجهاز.");
  return key;
}

export const submitResidentVerification = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as {
      phone?: string;
      purpose?: string;
      deviceKey?: string;
      passportNumber?: string;
      residencyExpiryDate?: string;
      passportImagePath?: string;
      residencyImagePath?: string;
      selfieWithPassportPath?: string;
    };
    return {
      phone: cleanPhone(row.phone),
      purpose: row.purpose === "captain" ? ("captain" as const) : ("customer" as const),
      deviceKey: validKey(row.deviceKey),
      passportNumber: String(row.passportNumber ?? "").trim().slice(0, 32),
      residencyExpiryDate: String(row.residencyExpiryDate ?? "").trim().slice(0, 16),
      passportImagePath: String(row.passportImagePath ?? "").trim().slice(0, 160),
      residencyImagePath: String(row.residencyImagePath ?? "").trim().slice(0, 160),
      selfieWithPassportPath: String(row.selfieWithPassportPath ?? "").trim().slice(0, 160),
    };
  })
  .handler(async ({ data }) => {
    const { createHash } = await import("node:crypto");
    const { getSql } = await import("@/lib/db");
    const { submitForeignVerification } = await import("@/lib/resident-verification.server");
    const sql = await getSql();
    const deviceHash = createHash("sha256").update(data.deviceKey).digest("hex");
    return submitForeignVerification(sql, {
      phone: data.phone,
      purpose: data.purpose,
      deviceHash,
      passportNumber: data.passportNumber,
      residencyExpiryDate: data.residencyExpiryDate,
      passportImagePath: data.passportImagePath,
      residencyImagePath: data.residencyImagePath,
      selfieWithPassportPath: data.selfieWithPassportPath,
    });
  });

export const listResidentVerifications = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { status?: string };
    const status =
      row.status === "approved" || row.status === "rejected" || row.status === "all"
        ? row.status
        : "pending";
    return { status: status as "pending" | "approved" | "rejected" | "all" };
  })
  .handler(async ({ data }) => {
    const { requireOwner } = await import("@/lib/owner-guard.server");
    const { ownerListResidentVerifications } = await import("@/lib/resident-verification.server");
    const sql = await requireOwner("resident-verifications");
    return ownerListResidentVerifications(sql, data.status);
  });

export const getResidentVerificationDetail = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { id?: string };
    const id = String(row.id ?? "").trim();
    if (!/^uv-[a-f0-9]{8,32}$/i.test(id)) throw new Error("معرف الطلب غير صالح.");
    return { id };
  })
  .handler(async ({ data }) => {
    const { requireOwner } = await import("@/lib/owner-guard.server");
    const { ownerGetResidentVerificationDetail } = await import("@/lib/resident-verification.server");
    const sql = await requireOwner("resident-verifications");
    return ownerGetResidentVerificationDetail(sql, data.id);
  });

export const decideResidentVerification = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { id?: string; decision?: string; rejectionReason?: string };
    const id = String(row.id ?? "").trim();
    if (!/^uv-[a-f0-9]{8,32}$/i.test(id)) throw new Error("معرف الطلب غير صالح.");
    const decision = row.decision === "approved" ? ("approved" as const) : row.decision === "rejected" ? ("rejected" as const) : null;
    if (!decision) throw new Error("اختر الموافقة أو الرفض.");
    const rejectionReason = String(row.rejectionReason ?? "").trim().slice(0, 300);
    if (decision === "rejected" && rejectionReason.length < 3) {
      throw new Error("اكتب سبب الرفض (3 أحرف على الأقل).");
    }
    return { id, decision, rejectionReason };
  })
  .handler(async ({ data }) => {
    const { requireOwner } = await import("@/lib/owner-guard.server");
    const { ownerDecideResidentVerification } = await import("@/lib/resident-verification.server");
    const sql = await requireOwner("resident-verifications");
    return ownerDecideResidentVerification(sql, data);
  });

export const setAutoPruneForeignPassports = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { enabled?: boolean };
    return { enabled: row.enabled === true };
  })
  .handler(async ({ data }) => {
    const { requireOwner } = await import("@/lib/owner-guard.server");
    const { ownerSetAutoPruneForeignPassports } = await import("@/lib/resident-verification.server");
    const sql = await requireOwner("resident-verifications");
    return ownerSetAutoPruneForeignPassports(sql, data.enabled);
  });
