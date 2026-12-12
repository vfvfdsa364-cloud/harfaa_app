import { createServerFn } from "@tanstack/react-start";
import { prepareChatMessage, type JobMessage } from "@/lib/chat-message";

const hits = new Map<string, { n: number; at: number }>();

function allow(key: string, limit = 40) {
  const now = Date.now();
  const row = hits.get(key);
  if (!row || now - row.at > 60_000) {
    hits.set(key, { n: 1, at: now });
    return true;
  }
  if (row.n >= limit) return false;
  return (row.n += 1), true;
}

const chatReady = new WeakMap<object, Promise<void>>();

function ready(sql: Awaited<ReturnType<typeof import("@/lib/db").getSql>>) {
  let pending = chatReady.get(sql);
  if (!pending) {
    pending = sql`
      create table if not exists job_messages (
        id text primary key,
        job_id text not null,
        sender text not null,
        kind text not null,
        body text not null,
        duration_ms integer not null default 0,
        created_at bigint not null
      )
    `
      .then(() => undefined)
      .catch((err) => {
        if (chatReady.get(sql) === pending) chatReady.delete(sql);
        throw err;
      });
    chatReady.set(sql, pending);
  }
  return pending;
}

function deviceOf(input: unknown) {
  const key = String((input as { deviceKey?: string } | null)?.deviceKey ?? "");
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(key)) throw new Error("تعذر تثبيت هذا الجهاز.");
  return key;
}

async function ownJob(jobId: string, deviceKey: string, sender?: "customer" | "captain") {
  const { requireActor } = await import("@/lib/access.server");
  const actor = await requireActor(deviceKey);
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await ready(sql);
  const rows = await sql<{ payload: string }>`select payload from live_jobs where id = ${jobId} limit 1`.catch(() => []);
  if (!rows[0]?.payload) throw new Error("لا تملك هذا الطلب");
  const job = JSON.parse(rows[0].payload) as { phone?: string; ownerPhone?: string; makerId?: string };
  const phone = actor.phone.replace(/\s/g, "");
  const customer = phone === String(job.phone ?? "").replace(/\s/g, "") || phone === String(job.ownerPhone ?? "").replace(/\s/g, "");
  const captain = phone === String(job.makerId ?? "").replace(/\s/g, "");
  if (!customer && !captain && actor.role !== "owner") throw new Error("لا تملك هذا الطلب");
  if (sender === "captain" && !captain && actor.role !== "owner") throw new Error("هذه العملية للكابتن فقط.");
  if (sender === "customer" && !customer && actor.role !== "owner") throw new Error("هذه العملية لصاحب الحساب فقط.");
  return { sql, makerId: String(job.makerId ?? "").replace(/\s/g, ""), customerView: customer && actor.role !== "owner" && actor.role !== "captain" };
}

export const listJobMessages = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const jobId = String((input as { jobId?: string } | null)?.jobId ?? "").trim();
    if (!/^r[a-z0-9]{4,24}$/i.test(jobId)) throw new Error("طلب غير صالح");
    if (!allow(`list:${jobId}`, 120)) throw new Error("محاولات كثيرة. استنى دقيقة.");
    return { jobId, deviceKey: deviceOf(input) };
  })
  .handler(async ({ data }) => {
    const { sql, customerView } = await ownJob(data.jobId, data.deviceKey);
    const { redactStoredNationalIds } = await import("@/lib/identity-dossier.server");
    const rows = await sql<{
      id: string;
      job_id: string;
      sender: JobMessage["sender"];
      kind: JobMessage["kind"];
      body: string;
      duration_ms: number;
      created_at: number;
    }>`
      select id, job_id, sender, kind, body, duration_ms, created_at
      from job_messages
      where job_id = ${data.jobId}
      order by created_at asc
      limit 80
    `;
    const items = [];
    for (const row of rows) {
      const body = customerView ? row.body.replace(/\d{12}/g, "************") : await redactStoredNationalIds(sql, row.body);
      items.push({
        id: row.id,
        jobId: row.job_id,
        sender: row.sender,
        kind: row.kind,
        body,
        durationMs: Number(row.duration_ms) || 0,
        createdAt: Number(row.created_at) || 0,
      });
    }
    return items;
  });

export const pushJobMessage = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = prepareChatMessage((input ?? {}) as Parameters<typeof prepareChatMessage>[0]);
    if (!allow(`push:${row.jobId}`)) throw new Error("محاولات كثيرة. استنى دقيقة.");
    return { ...row, deviceKey: deviceOf(input) };
  })
  .handler(async ({ data }) => {
    const { sql } = await ownJob(data.jobId, data.deviceKey, data.sender);
    await sql`
      insert into job_messages (id, job_id, sender, kind, body, duration_ms, created_at)
      values (${data.id}, ${data.jobId}, ${data.sender}, ${data.kind}, ${data.body}, ${data.durationMs}, ${data.createdAt})
      on conflict (id) do nothing
    `;
    const rows = await sql<{ payload: string }>`select payload from live_jobs where id = ${data.jobId} limit 1`.catch(() => []);
    try {
      const raw = rows[0]?.payload;
      if (!raw) return { ok: true as const };
      const job = JSON.parse(raw) as { phone?: string; ownerPhone?: string; makerId?: string };
      const phones = data.sender === "captain" ? [job.phone ?? "", job.ownerPhone ?? ""] : [job.makerId ?? ""];
      const { redactStoredNationalIds } = await import("@/lib/identity-dossier.server");
      const alertBody = data.kind !== "text"
        ? "رسالة صوتية"
        : data.sender === "captain"
          ? data.body.replace(/\d{12}/g, "************").slice(0, 80)
          : (await redactStoredNationalIds(sql, data.body)).slice(0, 80);
      void import("@/lib/push-dispatch.server")
        .then(({ alertPhones }) =>
          alertPhones(phones, {
            title: data.sender === "captain" ? "رسالة من الكابتن" : "رسالة من الزبون",
            body: alertBody,
            url: data.sender === "captain" ? "/chats" : "/captain/jobs",
          }),
        )
        .catch(() => undefined);
    } catch {
      /* الرسالة محفوظة حتى لو فشل التنبيه */
    }
    return { ok: true as const };
  });
