import { createServerFn } from "@tanstack/react-start";

export const saveMember = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as {
      phone?: string;
      name?: string;
      role?: string;
      tradeId?: string;
      cityId?: string;
      address?: string;
      age?: number | null;
      fitness?: string;
      photo?: string;
    };
    const phone = String(row.phone ?? "").replace(/\s/g, "");
    if (!/^07\d{9}$/.test(phone)) throw new Error("رقم غير صالح");
    const role = row.role === "captain" ? "captain" : "customer";
    const age = Number(row.age);
    const photo = String(row.photo ?? "");
    const deviceKey = String((row as { deviceKey?: string }).deviceKey ?? "");
    if (photo && (!photo.startsWith("data:image/jpeg;base64,") || photo.length > 200_000)) throw new Error("الصورة كبيرة");
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(deviceKey)) throw new Error("تعذر تثبيت هذا الجهاز.");
    return {
      phone,
      name: String(row.name ?? "").trim().slice(0, 80),
      role,
      tradeId: String(row.tradeId ?? "").slice(0, 40),
      cityId: String(row.cityId ?? "").slice(0, 40),
      address: String(row.address ?? "").trim().slice(0, 120),
      age: Number.isFinite(age) && age >= 16 && age <= 90 ? Math.round(age) : null,
      fitness: String(row.fitness ?? "").trim().slice(0, 40),
      photo,
      deviceKey,
    };
  })
  .handler(async ({ data }) => {
    const { requireActor } = await import("@/lib/access.server");
    const actor = await requireActor(data.deviceKey, data.phone);
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const now = Date.now();
    const prior = await sql<{ role: string }>`select role from members where phone = ${actor.phone} limit 1`;
    const existingRole = prior[0]?.role;
    let role: "customer" | "captain" | "owner" = data.role === "captain" ? "captain" : "customer";
    if (existingRole === "owner") {
      role = "owner";
    } else if (role === "captain" && actor.role !== "captain" && actor.role !== "owner") {
      const approved = await sql<{ phone: string }>`
        select phone from desk_codes
        where phone = ${actor.phone} and purpose = 'captain'
          and coalesce(approved_at, 0) > 0
          and (coalesce(rejected_at, 0) <= 0 or coalesce(approved_at, 0) >= coalesce(rejected_at, 0))
        limit 1
      `.catch(() => []);
      if (!approved[0]) role = existingRole === "captain" ? "captain" : "customer";
    }
    await sql`
      insert into members (phone, name, role, trade_id, city_id, address, age, fitness, photo, created_at, updated_at, trashed_at)
      values (${actor.phone}, ${data.name}, ${role}, ${data.tradeId}, ${data.cityId}, ${data.address}, ${data.age}, ${data.fitness}, ${data.photo}, ${now}, ${now}, null)
      on conflict (phone) do update set
        name = case when excluded.name <> '' then excluded.name else members.name end,
        role = case when members.role = 'owner' then 'owner' else excluded.role end,
        trade_id = case when excluded.trade_id <> '' then excluded.trade_id else members.trade_id end,
        city_id = case when excluded.city_id <> '' then excluded.city_id else members.city_id end,
        address = case when excluded.address <> '' then excluded.address else members.address end,
        age = coalesce(excluded.age, members.age),
        fitness = case when excluded.fitness <> '' then excluded.fitness else members.fitness end,
        photo = case when excluded.photo <> '' then excluded.photo else members.photo end,
        updated_at = ${now}
    `;
    if (existingRole !== role) {
      const { ADMIN_PHONE } = await import("@/lib/admin-phone.server");
      const { alertPhones } = await import("@/lib/push-dispatch.server");
      const who = data.name || "بدون اسم";
      const captain = role === "captain";
      await alertPhones([ADMIN_PHONE], {
        title: captain ? "حرفي جديد في اللوحة" : "زبون جديد في اللوحة",
        body: captain ? `${who} صار ضمن الحرفيين. افتح جدول الحرفيين.` : `${who} صار ضمن الزبائن. افتح جدول الزبائن.`,
        url: "/owner",
      }).catch(() => undefined);
    }
    return { ok: true as const };
  });

export const fileCaptain = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; name?: string; tradeId?: string; cityId?: string; address?: string; age?: number | null; fitness?: string; deviceKey?: string };
    const phone = String(row.phone ?? "").replace(/\s/g, "");
    const name = String(row.name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
    const deviceKey = String(row.deviceKey ?? "");
    if (!/^07\d{9}$/.test(phone)) throw new Error("رقم غير صالح");
    if (name.split(" ").filter(Boolean).length < 2) throw new Error("اسم الحرفي ناقص");
    const age = Number(row.age);
    return {
      phone,
      name,
      tradeId: String(row.tradeId ?? "").slice(0, 40),
      cityId: String(row.cityId ?? "").slice(0, 40),
      address: [String(row.address ?? ""), String(row.fitness ?? ""), Number.isFinite(age) ? `العمر ${Math.round(age)}` : ""].filter(Boolean).join(" · ").replace(/\s+/g, " ").trim().slice(0, 120),
      deviceKey: /^[A-Za-z0-9_-]{43,128}$/.test(deviceKey) ? deviceKey : "",
    };
  })
  .handler(async ({ data }) => {
    const { sendAccessCode } = await import("@/lib/access.server");
    const sent = await sendAccessCode({
      phone: data.phone,
      purpose: "captain",
      name: data.name,
      address: data.address,
      deviceKey: data.deviceKey,
    });
    return { ok: true as const, state: sent.state === "active" || sent.state === "approved" ? "approved" as const : "pending" as const };
  });
