import { createServerFn } from "@tanstack/react-start";
import { toIraqiPhone } from "@/lib/phone";
import { cleanFullName, normalizeDigits } from "@/lib/captain-identity";

export type {
  CaptainIdentityRecord,
  SupportMessageItem,
  SupportThread,
} from "@/lib/profile-support.server";

export const readCaptainIdentityProfile = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; deviceKey?: string };
    return {
      phone: toIraqiPhone(row.phone),
      deviceKey: String(row.deviceKey ?? "").slice(0, 128),
    };
  })
  .handler(async ({ data }) => {
    const { readCaptainIdentityProfileServer } = await import("@/lib/profile-support.server");
    return readCaptainIdentityProfileServer(data);
  });

export const submitCaptainIdentityProfile = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as {
      phone?: string;
      deviceKey?: string;
      fullName?: string;
      nationalId?: string;
      tradeId?: string;
      cityId?: string;
      address?: string;
      age?: number | string | null;
      years?: number | string;
      bio?: string;
      photo?: string;
    };
    const ageVal = row.age === "" || row.age == null ? null : Number(row.age);
    return {
      phone: toIraqiPhone(row.phone),
      deviceKey: String(row.deviceKey ?? "").slice(0, 128),
      fullName: cleanFullName(String(row.fullName ?? "")),
      nationalId: normalizeDigits(String(row.nationalId ?? "")).slice(0, 20),
      tradeId: String(row.tradeId ?? "").trim().slice(0, 40),
      cityId: String(row.cityId ?? "").trim().slice(0, 40),
      address: String(row.address ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 140),
      age: ageVal != null && Number.isFinite(ageVal) ? Math.trunc(ageVal) : null,
      years: Math.max(0, Math.min(60, Math.trunc(Number(row.years) || 0))),
      bio: String(row.bio ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 260),
      photo: String(row.photo ?? "").trim().slice(0, 160_000),
    };
  })
  .handler(async ({ data }) => {
    const { submitCaptainIdentityProfileServer } = await import("@/lib/profile-support.server");
    return submitCaptainIdentityProfileServer(data);
  });

export const listOwnerCaptainIdentityForms = createServerFn({ method: "GET" }).handler(async () => {
  const { listOwnerCaptainIdentityFormsServer } = await import("@/lib/profile-support.server");
  return listOwnerCaptainIdentityFormsServer();
});

export const decideOwnerCaptainIdentityForm = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; decision?: string; ownerNote?: string };
    const phone = toIraqiPhone(row.phone);
    if (!phone) throw new Error("رقم الهاتف غير صالح.");
    const decision = row.decision === "APPROVED" ? ("APPROVED" as const) : ("REJECTED" as const);
    return {
      phone,
      decision,
      ownerNote: String(row.ownerNote ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 240),
    };
  })
  .handler(async ({ data }) => {
    const { decideOwnerCaptainIdentityFormServer } = await import("@/lib/profile-support.server");
    return decideOwnerCaptainIdentityFormServer(data);
  });

export const listMySupportMessages = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; role?: string; deviceKey?: string };
    return {
      phone: toIraqiPhone(row.phone),
      role: row.role === "captain" ? ("captain" as const) : ("customer" as const),
      deviceKey: String(row.deviceKey ?? "").slice(0, 128),
    };
  })
  .handler(async ({ data }) => {
    const { listMySupportMessagesServer } = await import("@/lib/profile-support.server");
    return listMySupportMessagesServer(data);
  });

export const sendMySupportMessage = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as {
      phone?: string;
      role?: string;
      senderName?: string;
      body?: string;
      deviceKey?: string;
    };
    const body = String(row.body ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 800);
    if (body.length < 2) throw new Error("اكتب رسالتك لفريق حرفة أولاً.");
    return {
      phone: toIraqiPhone(row.phone),
      role: row.role === "captain" ? ("captain" as const) : ("customer" as const),
      senderName: String(row.senderName ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 80),
      body,
      deviceKey: String(row.deviceKey ?? "").slice(0, 128),
    };
  })
  .handler(async ({ data }) => {
    const { sendMySupportMessageServer } = await import("@/lib/profile-support.server");
    return sendMySupportMessageServer(data);
  });

export const listOwnerSupportInbox = createServerFn({ method: "GET" }).handler(async () => {
  const { listOwnerSupportInboxServer } = await import("@/lib/profile-support.server");
  return listOwnerSupportInboxServer();
});

export const replyOwnerSupportThread = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; body?: string };
    const phone = toIraqiPhone(row.phone);
    if (!phone) throw new Error("رقم الهاتف غير صالح.");
    const body = String(row.body ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 800);
    if (body.length < 2) throw new Error("اكتب الرد قبل الإرسال.");
    return { phone, body };
  })
  .handler(async ({ data }) => {
    const { replyOwnerSupportThreadServer } = await import("@/lib/profile-support.server");
    return replyOwnerSupportThreadServer(data);
  });

export const deleteOwnerSupportEntry = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { mode?: string; id?: string; phone?: string };
    const mode = row.mode === "thread" ? ("thread" as const) : ("message" as const);
    if (mode === "thread") {
      const phone = toIraqiPhone(row.phone);
      if (!phone) throw new Error("رقم الهاتف غير صالح.");
      return { mode, phone };
    }
    const id = String(row.id ?? "").trim();
    if (!id || id.length > 128 || !/^[a-z0-9_.:|-]+$/i.test(id)) {
      throw new Error("معرّف الرسالة غير صالح.");
    }
    return { mode, id };
  })
  .handler(async ({ data }) => {
    const { deleteOwnerSupportEntryServer } = await import("@/lib/profile-support.server");
    return deleteOwnerSupportEntryServer(data);
  });

