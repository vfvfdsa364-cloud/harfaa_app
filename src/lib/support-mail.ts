import { createServerFn } from "@tanstack/react-start";

function cleanBody(value: unknown) {
  return String(value ?? "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 400);
}

function phoneOf(input: unknown) {
  const phone = String((input as { phone?: string } | null)?.phone ?? "").replace(/\s/g, "");
  const deviceKey = String((input as { deviceKey?: string } | null)?.deviceKey ?? "");
  if (!/^07\d{9}$/.test(phone)) throw new Error("سجّل الدخول أولاً");
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(deviceKey)) throw new Error("تعذر تثبيت هذا الجهاز.");
  return { phone, deviceKey };
}

async function ready(sql: Awaited<ReturnType<typeof import("@/lib/db").getSql>>) {
  await sql`
    create table if not exists support_mail (
      id text primary key,
      phone text not null,
      role text not null,
      direction text not null,
      body text not null,
      created_at bigint not null
    )
  `;
}

type MailRow = { id: string; phone: string; role: string; direction: string; body: string; created_at: number };

function face(row: MailRow) {
  return {
    id: row.id,
    phone: row.phone,
    role: row.role === "captain" ? "captain" as const : "customer" as const,
    direction: row.direction === "out" ? "out" as const : "in" as const,
    body: row.body,
    at: Number(row.created_at),
  };
}

export const listSupport = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => phoneOf(input))
  .handler(async ({ data }) => {
    const { requireActor } = await import("@/lib/access.server");
    const who = await requireActor(data.deviceKey, data.phone);
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await ready(sql);
    const rows = await sql<MailRow>`
      select id, phone, role, direction, body, created_at
      from support_mail
      where phone = ${who.phone}
      order by created_at desc
      limit 20
    `;
    return rows.map(face);
  });

export const sendSupport = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const who = phoneOf(input);
    const body = cleanBody((input as { body?: string } | null)?.body);
    if (body.length < 2) throw new Error("اكتب الرسالة");
    return { ...who, body };
  })
  .handler(async ({ data }) => {
    const { requireActor } = await import("@/lib/access.server");
    const who = await requireActor(data.deviceKey, data.phone);
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await ready(sql);
    const now = Date.now();
    const recent = await sql<{ n: number }>`
      select count(*)::int as n from support_mail
      where phone = ${who.phone} and direction = ${"in"} and created_at > ${now - 15 * 60 * 1000}
    `;
    if (Number(recent[0]?.n ?? 0) >= 4) throw new Error("وصلت الحد. انتظر ربع ساعة ثم أعد الإرسال.");
    const role = who.role === "captain" ? "captain" : "customer";
    await sql`
      insert into support_mail (id, phone, role, direction, body, created_at)
      values (${`in-${now}-${who.phone}`.slice(0, 80)}, ${who.phone}, ${role}, ${"in"}, ${data.body}, ${now})
    `;
    return { ok: true as const };
  });

export const ownerSupport = createServerFn({ method: "POST" })
  .inputValidator(() => ({}))
  .handler(async () => {
    const { requireOwner } = await import("@/lib/owner-guard.server");
    const sql = await requireOwner("mail");
    await ready(sql);
    const rows = await sql<MailRow>`
      select id, phone, role, direction, body, created_at
      from support_mail
      order by created_at desc
      limit 40
    `;
    return rows.map(face);
  });

export const replySupport = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const phone = String((input as { phone?: string } | null)?.phone ?? "").replace(/\s/g, "");
    const body = cleanBody((input as { body?: string } | null)?.body);
    if (!/^07\d{9}$/.test(phone)) throw new Error("الرقم غير صالح");
    if (body.length < 2) throw new Error("اكتب الرد");
    return { phone, body };
  })
  .handler(async ({ data }) => {
    const { requireOwner } = await import("@/lib/owner-guard.server");
    const sql = await requireOwner("mail");
    await ready(sql);
    const members = await sql<{ role: string }>`select role from members where phone = ${data.phone} and trashed_at is null limit 1`;
    const waiting = members[0]
      ? null
      : (await sql<{ purpose: string }>`
          select purpose from desk_codes
          where phone = ${data.phone} and approved_at is null and rejected_at is null
          limit 1
        `.catch(() => []))[0];
    if (!members[0] && !waiting) throw new Error("هذا الرقم ليس مسجلاً");
    const role = members[0]?.role === "captain" || waiting?.purpose === "captain" ? "captain" : "customer";
    const now = Date.now();
    await sql`
      insert into support_mail (id, phone, role, direction, body, created_at)
      values (${`out-${now}-${data.phone}`.slice(0, 80)}, ${data.phone}, ${role}, ${"out"}, ${data.body}, ${now})
    `;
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
      values (${`reply-${now}-${data.phone}`.slice(0, 80)}, ${data.phone}, ${"رد فريق حرفة"}, ${data.body}, ${now})
    `;
    const { alertPhones } = await import("@/lib/push-server");
    await alertPhones([data.phone], { title: "رد فريق حرفة", body: data.body, url: "/settings" }).catch(() => undefined);
    return { ok: true as const };
  });
