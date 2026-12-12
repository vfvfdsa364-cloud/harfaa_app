import { createServerFn } from "@tanstack/react-start";
import { normalizeDigits } from "@/lib/captain-identity";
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

export const requestAccessCode = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as {
      phone?: string;
      purpose?: string;
      name?: string;
      deviceKey?: string;
      code?: string;
      email?: string;
      address?: string;
      revise?: boolean;
      nationalityType?: string;
      captainNationalId?: string;
      captainNationalIdImagePath?: string;
      resident?: {
        passportNumber?: string;
        residencyExpiryDate?: string;
        passportImagePath?: string;
        residencyImagePath?: string;
        selfieWithPassportPath?: string;
      };
    };
    const purpose = row.purpose === "captain" ? "captain" : "customer";
    const name = String(row.name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
    const deviceKey = String(row.deviceKey ?? "");
    const raw = String(row.code ?? "").replace(/\s/g, "");
    const code = /^\d{6}$/.test(raw) ? raw : "";
    const email = String(row.email ?? "").trim().toLowerCase().slice(0, 80);
    const address = String(row.address ?? "").replace(/\s+/g, " ").trim().slice(0, 240);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("البريد غير صحيح، أو اتركه فارغاً.");
    const nationalityType = row.nationalityType === "foreign" ? ("foreign" as const) : ("iraqi" as const);
    const captainNationalId =
      nationalityType === "iraqi" && purpose === "captain"
        ? normalizeDigits(String(row.captainNationalId ?? "")).slice(0, 16)
        : "";
    const captainNationalIdImagePath =
      nationalityType === "iraqi" && purpose === "captain"
        ? String(row.captainNationalIdImagePath ?? "").trim().slice(0, 180)
        : "";
    const resident =
      nationalityType === "foreign" && row.resident && typeof row.resident === "object"
        ? {
            passportNumber: String(row.resident.passportNumber ?? "").trim().slice(0, 32),
            residencyExpiryDate: String(row.resident.residencyExpiryDate ?? "").trim().slice(0, 16),
            passportImagePath: String(row.resident.passportImagePath ?? "").trim().slice(0, 160),
            residencyImagePath: String(row.resident.residencyImagePath ?? "").trim().slice(0, 160),
            selfieWithPassportPath: String(row.resident.selfieWithPassportPath ?? "").trim().slice(0, 160),
          }
        : undefined;
    return {
      phone: cleanPhone(row.phone),
      purpose,
      name,
      deviceKey: /^[A-Za-z0-9_-]{43,128}$/.test(deviceKey) ? deviceKey : "",
      code,
      email,
      address,
      revise: row.revise === true,
      nationalityType,
      captainNationalId,
      captainNationalIdImagePath,
      resident,
    } as const;
  })
  .handler(async ({ data }) => {
    const { sendAccessCode } = await import("@/lib/access.server");
    return sendAccessCode(data);
  });

export const deskByDevice = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { purpose?: string; deviceKey?: string };
    const purpose = row.purpose === "captain" ? "captain" : "customer";
    return { purpose, deviceKey: validKey(row.deviceKey) } as const;
  })
  .handler(async ({ data }) => {
    const { readDeskByDevice } = await import("@/lib/access.server");
    return readDeskByDevice(data);
  });

export const deskStatus = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; purpose?: string; deviceKey?: string };
    const purpose = row.purpose === "captain" ? "captain" : "customer";
    return { phone: cleanPhone(row.phone), purpose, deviceKey: validKey(row.deviceKey) } as const;
  })
  .handler(async ({ data }) => {
    const { readDeskStatus } = await import("@/lib/access.server");
    return readDeskStatus(data);
  });

export const ownerDeskCodes = createServerFn({ method: "POST" })
  .validator(() => ({}))
  .handler(async () => {
    const { listDeskCodes } = await import("@/lib/access.server");
    return listDeskCodes();
  });

export const ownerApproveDesk = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; purpose?: string };
    const purpose = row.purpose === "captain" ? "captain" : "customer";
    return { phone: cleanPhone(row.phone), purpose } as const;
  })
  .handler(async ({ data }) => {
    const { approveDeskCode } = await import("@/lib/access.server");
    return approveDeskCode(data);
  });

export const ownerRejectDesk = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; purpose?: string };
    const purpose = row.purpose === "captain" ? "captain" : "customer";
    return { phone: cleanPhone(row.phone), purpose } as const;
  })
  .handler(async ({ data }) => {
    const { rejectDeskCode } = await import("@/lib/access.server");
    return rejectDeskCode(data);
  });

export const ownerDropDesk = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; purpose?: string };
    const purpose = row.purpose === "captain" ? "captain" : "customer";
    return { phone: cleanPhone(row.phone), purpose } as const;
  })
  .handler(async ({ data }) => {
    const { dropDeskCode } = await import("@/lib/access.server");
    return dropDeskCode(data);
  });

export const ownerMarkDesk = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; purpose?: string };
    const purpose = row.purpose === "captain" ? "captain" : "customer";
    return { phone: cleanPhone(row.phone), purpose } as const;
  })
  .handler(async ({ data }) => {
    const { markDeskReviewed } = await import("@/lib/access.server");
    return markDeskReviewed(data);
  });

export const ownerAskDeskFix = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; purpose?: string };
    const purpose = row.purpose === "captain" ? "captain" : "customer";
    return { phone: cleanPhone(row.phone), purpose } as const;
  })
  .handler(async ({ data }) => {
    const { askDeskFix } = await import("@/lib/access.server");
    return askDeskFix(data);
  });

export const releaseDevice = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; deviceKey?: string };
    return { phone: cleanPhone(row.phone), deviceKey: validKey(row.deviceKey) };
  })
  .handler(async ({ data }) => {
    const { releaseThisDevice } = await import("@/lib/access.server");
    return releaseThisDevice(data);
  });

export const resumeAccess = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; deviceKey?: string };
    return { phone: cleanPhone(row.phone), deviceKey: validKey(row.deviceKey) };
  })
  .handler(async ({ data }) => {
    const { resumeDeviceSession } = await import("@/lib/access.server");
    return resumeDeviceSession(data);
  });

export const lockAccount = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; deviceKey?: string };
    return { phone: cleanPhone(row.phone), deviceKey: validKey(row.deviceKey) };
  })
  .handler(async ({ data }) => {
    const { lockAccountToDevice } = await import("@/lib/access.server");
    return lockAccountToDevice(data);
  });

export const ownerLockAccount = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string };
    return { phone: cleanPhone(row.phone) };
  })
  .handler(async ({ data }) => {
    const { ownerLockAccount } = await import("@/lib/access.server");
    return ownerLockAccount(data);
  });

export const confirmAccess = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; code?: string; deviceKey?: string; purpose?: string };
    const code = String(row.code ?? "").replace(/\s/g, "");
    if (!/^\d{6}$/.test(code)) throw new Error("تعذرت الموافقة. أعد إرسال الطلب.");
    const purpose = row.purpose === "captain" ? "captain" : "customer";
    return { phone: cleanPhone(row.phone), code, deviceKey: validKey(row.deviceKey), purpose } as const;
  })
  .handler(async ({ data }) => {
    const { confirmAccessCode } = await import("@/lib/access.server");
    return confirmAccessCode(data);
  });

export const signOutAccount = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; deviceKey?: string; release?: boolean };
    const phone = toIraqiPhone(row.phone) || "";
    const key = String(row.deviceKey ?? "");
    const deviceKey = /^[A-Za-z0-9_-]{43,128}$/.test(key) ? key : "";
    return { phone, deviceKey, release: row.release === true };
  })
  .handler(async ({ data }) => {
    const { signOutAccountSession } = await import("@/lib/access.server");
    return signOutAccountSession(data);
  });

export const checkSessionStatus = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; deviceKey?: string };
    return { phone: cleanPhone(row.phone), deviceKey: validKey(row.deviceKey) };
  })
  .handler(async ({ data }) => {
    const { checkAccountSessionStatus } = await import("@/lib/access.server");
    return checkAccountSessionStatus(data);
  });

