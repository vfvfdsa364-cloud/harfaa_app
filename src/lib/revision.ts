import { createServerFn } from "@tanstack/react-start";

export const saveRevision = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; kind?: string; summary?: string; proof?: string };
    const phone = String(row.phone ?? "").replace(/\s/g, "");
    const kind = String(row.kind ?? "").slice(0, 24);
    const summary = String(row.summary ?? "").replace(/\s+/g, " ").trim().slice(0, 400);
    const proof = String(row.proof ?? "");
    if (!/^07\d{9}$/.test(phone)) throw new Error("رقم الكابتن غير صالح.");
    if (kind !== "profile" && kind !== "vehicle") throw new Error("نوع التعديل غير معروف.");
    if (summary.length < 4) throw new Error("اكتب ماذا تغيّر.");
    if (!proof.startsWith("data:image/")) throw new Error("أرفق صورة الوثيقة الرسمية.");
    if (proof.length > 900_000) throw new Error("صورة الوثيقة كبيرة. اختر صورة أوضح وأصغر.");
    return { phone, kind, summary, proof };
  })
  .handler(async ({ data }) => {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const now = Date.now();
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
      values (${`r-${now}-${data.phone}`}, ${data.phone}, ${data.kind}, ${data.summary}, ${data.proof}, ${now}, ${"pending"})
    `;
    return { ok: true as const };
  });

export const listRevisions = createServerFn({ method: "POST" })
  .inputValidator(() => ({}))
  .handler(async () => {
    const { requireOwner } = await import("@/lib/owner-guard.server");
    const sql = await requireOwner("dossiers");
    await sql`alter table captain_revisions add column if not exists status text not null default 'pending'`.catch(() => undefined);
    const rows = await sql<{ id: string; phone: string; kind: string; summary: string; proof: string; created_at: number }>`
      select id, phone, kind, summary, proof, created_at from captain_revisions
      where status = ${"pending"}
      order by created_at desc
      limit 30
    `.catch(() => []);
    return rows.map((row) => ({
      id: row.id,
      phone: row.phone,
      kind: row.kind === "vehicle" ? "مركبة" : "بيانات",
      summary: row.summary,
      proof: row.proof.startsWith("data:image/") ? row.proof : "",
      at: Number(row.created_at),
    }));
  });

export const decideRevision = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const row = (input ?? {}) as { id?: string; approve?: boolean };
    const id = String(row.id ?? "").slice(0, 80);
    if (!id) throw new Error("الطلب غير موجود");
    return { id, approve: Boolean(row.approve) };
  })
  .handler(async ({ data }) => {
    const { requireOwner } = await import("@/lib/owner-guard.server");
    const sql = await requireOwner("dossiers");
    const now = Date.now();
    const status = data.approve ? "approved" : "rejected";
    const rows = await sql<{ phone: string }>`
      update captain_revisions set status = ${status}
      where id = ${data.id} and status = ${"pending"}
      returning phone
    `;
    const phone = rows[0]?.phone;
    if (!phone) throw new Error("الطلب غير موجود");
    const body = data.approve ? "وافق فريق حرفة على تعديل البيانات." : "رفض فريق حرفة تعديل البيانات. أعد الإرسال بوثيقة أوضح.";
    await sql`
      insert into admin_notices (id, phone, title, body, created_at)
      values (${`rev-${data.id}`.slice(0, 80)}, ${phone}, ${"إدارة فريق حرفة"}, ${body}, ${now})
      on conflict (id) do update set body = excluded.body, created_at = excluded.created_at
    `.catch(() => undefined);
    return { ok: true as const };
  });

export const dropRevision = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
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
