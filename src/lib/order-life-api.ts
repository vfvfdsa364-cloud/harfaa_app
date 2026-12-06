import { createServerFn } from "@tanstack/react-start";
import type { Sql } from "@/lib/db";
import { captainFinish, customerAnswer, type LifeJob } from "@/lib/order-life";

type Row = LifeJob & { id: string; makerId?: string | null };

async function columns(sql: Sql) {
  await sql`alter table live_jobs add column if not exists life text not null default ''`;
  await sql`alter table live_jobs add column if not exists finished_at bigint not null default 0`;
  await sql`alter table live_jobs add column if not exists finished_by text not null default ''`;
  await sql`alter table live_jobs add column if not exists confirmed_at bigint not null default 0`;
  await sql`alter table live_jobs add column if not exists confirmed_by text not null default ''`;
}

async function load(sql: Sql, id: string) {
  const rows = await sql<{ payload: string; status: string }>`
    select payload, status from live_jobs where id = ${id} limit 1 for update
  `;
  if (!rows[0]) throw new Error("الطلب غير موجود");
  return JSON.parse(rows[0].payload) as Row;
}

async function save(sql: Sql, id: string, job: Row) {
  const updatedAt = job.updatedAt ?? Date.now();
  await sql`
    update live_jobs set
      status = ${job.status},
      stage = ${job.stage},
      life = ${job.life ?? ""},
      finished_at = ${job.finishedAt ?? 0},
      finished_by = ${job.finishedBy ?? ""},
      confirmed_at = ${job.confirmedAt ?? 0},
      confirmed_by = ${job.confirmedBy ?? ""},
      payload = ${JSON.stringify({ ...job, updatedAt })},
      updated_at = ${updatedAt}
    where id = ${id}
  `;
}

async function closeCaptain(sql: Sql, job: Row) {
  const phone = String(job.makerId ?? "");
  if (!phone) return;
  const { markFree } = await import("@/lib/captain-duty.server");
  await markFree(sql, phone, job.id);
  await sql`update match_offers set status = 'expired' where order_id = ${job.id} and status in ('pending', 'accepted')`.catch(() => undefined);
  await sql`update match_state set status = 'done', missed = true, updated_at = ${Date.now()} where order_id = ${job.id}`.catch(() => undefined);
}

function keyOf(input: unknown) {
  const deviceKey = String((input as { deviceKey?: string } | null)?.deviceKey ?? "");
  const id = String((input as { id?: string } | null)?.id ?? "");
  const phone = String((input as { phone?: string } | null)?.phone ?? "").replace(/\s/g, "");
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(deviceKey)) throw new Error("تعذر تثبيت هذا الجهاز.");
  if (!/^r[a-z0-9]{4,24}$/i.test(id)) throw new Error("طلب غير صالح");
  if (!/^07\d{9}$/.test(phone)) throw new Error("رقم غير صالح");
  return { deviceKey, id, phone };
}

export const finishWork = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => keyOf(input))
  .handler(async ({ data }) => {
    const { openCaptain } = await import("@/lib/access.server");
    const actor = await openCaptain(data.phone, data.deviceKey);
    if (actor.role !== "captain" && actor.role !== "owner") throw new Error("هذه العملية للكابتن فقط.");
    const { withTransaction } = await import("@/lib/db");
    const saved = await withTransaction(async (tx) => {
      await columns(tx);
      const prev = await load(tx, data.id);
      const next = captainFinish({ ...prev, id: data.id }, actor.phone, Date.now());
      await save(tx, data.id, { ...prev, ...next, id: data.id });
      return { ...prev, ...next, id: data.id };
    });
    void import("@/lib/push-server").then(({ alertPhones }) => alertPhones([saved.phone || "", saved.ownerPhone || ""], {
      title: "انتهاء العمل",
      body: "أعلن الكابتن انتهاء العمل. أكّد الإنجاز من طلباتك.",
      url: "/requests",
    })).catch(() => undefined);
    return saved;
  });

export const confirmWork = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const base = keyOf(input);
    return { ...base, yes: (input as { yes?: boolean }).yes === true };
  })
  .handler(async ({ data }) => {
    const { openCustomer } = await import("@/lib/access.server");
    const actor = await openCustomer(data.phone, data.deviceKey);
    const { withTransaction } = await import("@/lib/db");
    const saved = await withTransaction(async (tx) => {
      await columns(tx);
      const prev = await load(tx, data.id);
      const next = customerAnswer({ ...prev, id: data.id }, actor.phone, data.yes, Date.now());
      await save(tx, data.id, { ...prev, ...next, id: data.id });
      if (next.status === "done") await closeCaptain(tx, { ...prev, ...next, id: data.id });
      return { ...prev, ...next, id: data.id };
    });
    const phone = String(saved.makerId ?? "");
    if (phone) {
      void import("@/lib/push-server").then(({ alertPhones }) => alertPhones([phone], {
        title: data.yes ? "تأكيد الزبون" : "العمل لم يكتمل",
        body: data.yes ? "أكّد الزبون إنجاز العمل." : "الزبون قال إن العمل لم يكتمل ويحتاج معالجة.",
        url: "/captain/jobs",
      })).catch(() => undefined);
    }
    return saved;
  });
