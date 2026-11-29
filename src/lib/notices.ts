import { createServerFn } from "@tanstack/react-start";

function clean(value: unknown, max: number) {
  return String(value ?? "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function phoneOf(input: unknown) {
  const phone = String((input as { phone?: string } | null)?.phone ?? "").replace(/\s/g, "");
  const deviceKey = String((input as { deviceKey?: string } | null)?.deviceKey ?? "");
  if (!/^07\d{9}$/.test(phone)) throw new Error("رقم غير صالح");
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(deviceKey)) throw new Error("تعذر تثبيت هذا الجهاز.");
  return { phone, deviceKey };
}

export const listNotices = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => phoneOf(input))
  .handler(async ({ data }) => {
    const { requireActor } = await import("@/lib/access.server");
    await requireActor(data.deviceKey, data.phone);
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const rows = await sql<{ id: string; title: string; body: string; created_at: number }>`
      select id, title, body, created_at from admin_notices where phone = ${data.phone} order by created_at desc limit 20
    `.catch(() => []);
    return rows.map((row) => ({ id: row.id, title: row.title, body: row.body, at: Number(row.created_at) }));
  });

export const saveOrderNotice = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const who = phoneOf(input);
    const title = clean((input as { title?: string } | null)?.title, 80);
    const body = clean((input as { body?: string } | null)?.body, 400);
    if (title.length < 2 || body.length < 2) throw new Error("الرسالة ناقصة");
    return { ...who, title, body };
  })
  .handler(async ({ data }) => {
    const { requireActor } = await import("@/lib/access.server");
    await requireActor(data.deviceKey, data.phone);
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const now = Date.now();
    const id = `why-${data.phone}`.slice(0, 80);
    await sql`
      create table if not exists admin_notices (
        id text primary key,
        phone text not null,
        title text not null,
        body text not null,
        created_at bigint not null
      )
    `.catch(() => undefined);
    await sql`
      insert into admin_notices (id, phone, title, body, created_at)
      values (${id}, ${data.phone}, ${data.title}, ${data.body}, ${now})
      on conflict (id) do update set title = excluded.title, body = excluded.body, created_at = excluded.created_at
    `;
    return { ok: true as const };
  });
