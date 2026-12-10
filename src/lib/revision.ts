import { createServerFn } from "@tanstack/react-start";
import { cityById, tradeById } from "@/data/catalog";
import { assertRealPersonName } from "@/lib/real-name";

import { consumeRate, isSafeImageDataUrl, type RateBucket } from "@/lib/security";

const revisionHits = new Map<string, RateBucket>();

export const saveRevision = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; kind?: string; summary?: string; proof?: string; deviceKey?: string };
    const phone = String(row.phone ?? "").replace(/\s/g, "");
    const kind = String(row.kind ?? "").slice(0, 24);
    const summary = String(row.summary ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 400);
    const proof = String(row.proof ?? "");
    const deviceKey = String(row.deviceKey ?? "");
    if (!/^07\d{9}$/.test(phone)) throw new Error("رقم الكابتن غير صالح.");
    if (kind !== "profile" && kind !== "vehicle") throw new Error("نوع التعديل غير معروف.");
    if (summary.length < 4) throw new Error("اكتب ماذا تغيّر.");
    if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(proof)) throw new Error("أرفق صورة الوثيقة الرسمية.");
    if (proof.length > 450_000) throw new Error("صورة الوثيقة كبيرة. اختر صورة أوضح وأصغر.");
    return { phone, kind, summary, proof, deviceKey: /^[A-Za-z0-9_-]{43,128}$/.test(deviceKey) ? deviceKey : "" };
  })
  .handler(async ({ data }) => {
    const { readActor, requireActor } = await import("@/lib/access.server");
    const session = await readActor().catch(() => null);
    const actor = session && session.phone === data.phone ? session : await requireActor(data.deviceKey, data.phone);
    if (actor.phone !== data.phone && actor.role !== "owner") throw new Error("هذه العملية لصاحب الحساب فقط.");
    const now = Date.now();
    if (!consumeRate(revisionHits, actor.phone, 6, 10 * 60 * 1000, now).ok) {
      throw new Error("أرسلت عدة طلبات تعديل متتالية. انتظر قليلاً.");
    }
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await sql`
      create table if not exists captain_revisions (
        id text primary key,
        phone text not null,
        kind text not null,
        summary text not null,
        proof text not null,
        created_at bigint not null,
        status text not null default 'pending'
      )
    `;
    await sql`alter table captain_revisions add column if not exists status text not null default 'pending'`.catch(() => undefined);
    await sql`
      insert into captain_revisions (id, phone, kind, summary, proof, created_at, status)
      values (${`r-${now}-${actor.phone}`}, ${actor.phone}, ${data.kind}, ${data.summary}, ${data.proof}, ${now}, ${"pending"})
    `;
    return { ok: true as const };
  });

export const listRevisions = createServerFn({ method: "POST" })
  .validator(() => ({}))
  .handler(async () => {
    const { requireOwner } = await import("@/lib/owner-guard.server");
    const sql = await requireOwner("dossiers");
    await sql`alter table captain_revisions add column if not exists status text not null default 'pending'`.catch(() => undefined);
    await sql`alter table captain_revisions add column if not exists payload text`.catch(() => undefined);
    const rows = await sql<{ id: string; phone: string; kind: string; summary: string; proof: string; created_at: number; payload: string | null }>`
      select id, phone, kind, summary, proof, created_at, payload from captain_revisions
      where status = ${"pending"}
      order by created_at desc
      limit 30
    `.catch(() => []);
    return rows.map((row) => ({
      id: row.id,
      phone: row.phone,
      kind: row.kind === "vehicle" ? "مركبة" : profileKind(row.payload),
      summary: row.summary,
      detail: profileDetail(row.payload, row.summary),
      photo: readProfile(row.payload)?.photo ?? "",
      proof: isSafeImageDataUrl(row.proof) ? row.proof : "",
      at: Number(row.created_at),
    }));
  });

export const decideRevision = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { id?: string; approve?: boolean };
    const id = String(row.id ?? "").slice(0, 80);
    if (!id) throw new Error("الطلب غير موجود");
    return { id, approve: Boolean(row.approve) };
  })
  .handler(async ({ data }) => {
    const { requireOwner } = await import("@/lib/owner-guard.server");
    const sql = await requireOwner("dossiers");
    await sql`alter table captain_revisions add column if not exists payload text`.catch(() => undefined);
    const now = Date.now();
    const pending = await sql<{ phone: string; payload: string | null }>`
      select phone, payload from captain_revisions where id = ${data.id} and status = ${"pending"} limit 1
    `;
    const phone = pending[0]?.phone;
    if (!phone) throw new Error("الطلب غير موجود");
    const profile = readProfile(pending[0]?.payload);
    if (data.approve && profile?.role === "captain") assertRealPersonName(profile.name);
    const status = data.approve ? "approved" : "rejected";
    await sql`update captain_revisions set status = ${status} where id = ${data.id} and status = ${"pending"}`;
    if (data.approve && pending[0]?.payload) {
      await applyProfile(sql, phone, pending[0].payload);
      if (profile?.name) {
        await sql`update desk_codes set name = ${profile.name} where phone = ${phone} and purpose = ${profile.role === "captain" ? "captain" : "customer"}`.catch(() => undefined);
      }
    }
    const body = data.approve ? "وافق فريق حرفة على تعديل الملف. صار محفوظاً." : "رفض فريق حرفة تعديل الملف. الملف بقي كما كان.";
    await sql`
      insert into admin_notices (id, phone, title, body, created_at)
      values (${`rev-${data.id}`.slice(0, 80)}, ${phone}, ${"إدارة فريق حرفة"}, ${body}, ${now})
      on conflict (id) do update set body = excluded.body, created_at = excluded.created_at
    `.catch(() => undefined);
    return { ok: true as const };
  });

export const dropRevision = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const id = String((input as { id?: string } | null)?.id ?? "").slice(0, 80);
    if (!id) throw new Error("الطلب غير موجود");
    return { id };
  })
  .handler(async ({ data }) => {
    const { requireOwner } = await import("@/lib/owner-guard.server");
    const sql = await requireOwner("dossiers");
    await sql`delete from captain_revisions where id = ${data.id}`;
    return { ok: true as const };
  });

type ProfileBody = {
  role: "captain" | "customer";
  name: string;
  tradeId: string;
  cityId: string;
  address: string;
  age: number | null;
  years: number;
  bio: string;
  photo: string;
};

function readProfile(raw: string | null | undefined): ProfileBody | null {
  if (!raw) return null;
  try {
    const row = JSON.parse(raw) as Partial<ProfileBody>;
    const name = String(row.name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (name.length < 2) return null;
    const age = Number(row.age);
    const years = Number(row.years);
    return {
      role: row.role === "captain" ? "captain" : "customer",
      name,
      tradeId: String(row.tradeId ?? "").slice(0, 40),
      cityId: String(row.cityId ?? "").slice(0, 40),
      address: String(row.address ?? "").replace(/\s+/g, " ").trim().slice(0, 120),
      age: Number.isFinite(age) && age >= 16 && age <= 90 ? Math.round(age) : null,
      years: Number.isFinite(years) && years >= 0 && years <= 60 ? Math.round(years) : 0,
      bio: String(row.bio ?? "").replace(/\s+/g, " ").trim().slice(0, 180),
      photo: validFace(String(row.photo ?? "")),
    };
  } catch {
    return null;
  }
}

function validFace(photo: string) {
  if (!photo) return "";
  if (!photo.startsWith("data:image/jpeg;base64,") || photo.length > 90_000) return "";
  return photo;
}

function profileKind(raw: string | null) {
  return readProfile(raw)?.role === "customer" ? "ملف الزبون" : "ملف الكابتن";
}

function profileDetail(raw: string | null, summary: string) {
  const body = readProfile(raw);
  if (!body) return summary;
  return [
    body.role === "captain" ? "كابتن" : "زبون",
    body.name,
    body.role === "captain" ? tradeById(body.tradeId)?.name ?? "" : "",
    cityById(body.cityId)?.name ?? "",
    body.address,
    body.age ? `العمر ${body.age}` : "",
    body.years ? `الخبرة ${body.years} سنة` : "",
    body.bio,
  ].filter(Boolean).join(" · ") || summary;
}

async function applyProfile(sql: Awaited<ReturnType<typeof import("@/lib/db").getSql>>, phone: string, raw: string) {
  const body = readProfile(raw);
  if (!body) return;
  const now = Date.now();
  const fitness = body.bio.slice(0, 40);
  const wrote = await sql<{ phone: string }>`
    update members set
      name = ${body.name},
      role = case when members.role = 'owner' then 'owner' else ${body.role} end,
      trade_id = case when ${body.tradeId} <> '' then ${body.tradeId} else trade_id end,
      city_id = case when ${body.cityId} <> '' then ${body.cityId} else city_id end,
      address = ${body.address},
      age = ${body.age},
      fitness = ${fitness},
      photo = case when ${body.photo} <> '' then ${body.photo} else photo end,
      updated_at = ${now},
      trashed_at = null
    where phone = ${phone}
    returning phone
  `;
  if (!wrote[0]) {
    await sql`
      insert into members (phone, name, role, trade_id, city_id, address, age, fitness, photo, created_at, updated_at, trashed_at)
      values (${phone}, ${body.name}, ${body.role}, ${body.tradeId}, ${body.cityId}, ${body.address}, ${body.age}, ${fitness}, ${body.photo}, ${now}, ${now}, null)
    `;
  }
  if (body.role === "captain" && body.tradeId) {
    await sql`update captain_settings set craft_id = ${body.tradeId} where captain_id = ${phone}`.catch(() => undefined);
  }
}

export const submitProfile = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as Partial<ProfileBody> & { phone?: string; deviceKey?: string };
    const phone = String(row.phone ?? "").replace(/\s/g, "");
    const deviceKey = String(row.deviceKey ?? "");
    const body = readProfile(JSON.stringify(row));
    if (!/^07\d{9}$/.test(phone)) throw new Error("رقم الهاتف غير صالح.");
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(deviceKey)) throw new Error("تعذر تثبيت هذا الجهاز.");
    if (!body) throw new Error("الاسم ناقص.");
    if (body.role === "captain") body.name = assertRealPersonName(body.name);
    if (body.role === "captain" && !body.tradeId) throw new Error("اختر الحرفة.");
    return { phone, deviceKey, body };
  })
  .handler(async ({ data }) => {
    const { requireActor } = await import("@/lib/access.server");
    const actor = await requireActor(data.deviceKey, data.phone);
    const { getSql } = await import("@/lib/db");
    const { tradeById, cityById } = await import("@/data/catalog");
    const sql = await getSql();
    if (data.body.role === "captain" && actor.role !== "captain" && actor.role !== "owner") {
      const approved = await sql<{ phone: string }>`
        select phone from desk_codes
        where phone = ${actor.phone} and purpose = 'captain'
          and coalesce(approved_at, 0) > 0
          and (coalesce(rejected_at, 0) <= 0 or coalesce(approved_at, 0) >= coalesce(rejected_at, 0))
        limit 1
      `.catch(() => []);
      if (!approved[0]) throw new Error("هذه العملية للكابتن المعتمد فقط.");
    }
    await sql`
      create table if not exists captain_revisions (
        id text primary key,
        phone text not null,
        kind text not null,
        summary text not null,
        proof text not null,
        created_at bigint not null,
        status text not null default 'pending'
      )
    `;
    await sql`alter table captain_revisions add column if not exists status text not null default 'pending'`.catch(() => undefined);
    await sql`alter table captain_revisions add column if not exists payload text`.catch(() => undefined);
    const now = Date.now();
    const body = data.body;
    const summary = [
      body.role === "captain" ? "كابتن" : "زبون",
      body.name,
      body.role === "captain" ? tradeById(body.tradeId)?.name ?? "" : "",
      cityById(body.cityId)?.name ?? "",
      body.address,
    ].filter(Boolean).join(" · ").slice(0, 400);
    const id = `r-${now}-${actor.phone}`;
    await sql`delete from captain_revisions where phone = ${actor.phone} and kind = ${"profile"}`;
    await sql`
      insert into captain_revisions (id, phone, kind, summary, proof, created_at, status, payload)
      values (${id}, ${actor.phone}, ${"profile"}, ${summary}, ${""}, ${now}, ${"approved"}, ${JSON.stringify(body)})
    `;
    await applyProfile(sql, actor.phone, JSON.stringify(body));
    await sql`update desk_codes set name = ${body.name} where phone = ${actor.phone} and purpose = ${body.role}`.catch(() => undefined);
    return { ok: true as const, id };
  });

export const readMyRevision = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; deviceKey?: string };
    const phone = String(row.phone ?? "").replace(/\s/g, "");
    const deviceKey = String(row.deviceKey ?? "");
    if (!/^07\d{9}$/.test(phone)) throw new Error("رقم الهاتف غير صالح.");
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(deviceKey)) throw new Error("تعذر تثبيت هذا الجهاز.");
    return { phone, deviceKey };
  })
  .handler(async ({ data }) => {
    const { requireActor } = await import("@/lib/access.server");
    await requireActor(data.deviceKey, data.phone);
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await sql`alter table captain_revisions add column if not exists payload text`.catch(() => undefined);
    const rows = await sql<{ id: string; status: string; payload: string | null; created_at: number }>`
      select id, status, payload, created_at from captain_revisions
      where phone = ${data.phone} and kind = ${"profile"}
      order by created_at desc
      limit 1
    `.catch(() => []);
    const row = rows[0];
    const body = readProfile(row?.payload);
    const saved = await sql<{ name: string }>`select name from members where phone = ${data.phone} and trashed_at is null limit 1`.catch(() => []);
    const savedName = String(saved[0]?.name ?? "").replace(/\s+/g, " ").trim();
    return {
      id: row?.id ?? "",
      status: row?.status === "pending" || row?.status === "approved" || row?.status === "rejected" ? row.status : "none",
      at: Number(row?.created_at ?? 0),
      body,
      savedName,
    };
  });
