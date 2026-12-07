import { setResponseStatus } from "@tanstack/react-start/server";
import type { Sql } from "@/lib/db";
import { deskAccountState, type AccountState } from "@/lib/captain-duty";

const dutyReady = new WeakMap<object, Promise<void>>();
const releaseSweep = new WeakMap<object, { at: number; pending?: Promise<void> }>();

export function ensureDuty(sql: Sql) {
  let pending = dutyReady.get(sql);
  if (!pending) {
    pending = (async () => {
      await sql`alter table captain_settings add column if not exists availability text not null default 'AVAILABLE'`;
      await sql`alter table captain_settings add column if not exists active_order_id text not null default ''`;
    })().catch((err) => {
      if (dutyReady.get(sql) === pending) dutyReady.delete(sql);
      throw err;
    });
    dutyReady.set(sql, pending);
  }
  return pending;
}

export async function releaseFinished(sql: Sql) {
  await ensureDuty(sql);
  const now = Date.now();
  const prev = releaseSweep.get(sql);
  if (prev?.pending) return prev.pending;
  if (prev && now - prev.at < 4_000) return;
  const run = sql`
    update captain_settings
    set availability = 'AVAILABLE', active_order_id = ''
    where coalesce(active_order_id, '') <> ''
      and not exists (
        select 1 from live_jobs j
        where j.id = captain_settings.active_order_id
          and j.status in ('accepted', 'matched')
          and j.stage in ('go', 'arrived', 'pay', 'work')
      )
  `
    .then(() => {
      releaseSweep.set(sql, { at: Date.now() });
    })
    .catch((err) => {
      releaseSweep.delete(sql);
      throw err;
    });
  releaseSweep.set(sql, { at: prev?.at ?? 0, pending: run });
  return run;
}

export async function accountState(sql: Sql, phone: string): Promise<AccountState> {
  const clean = phone.replace(/\s/g, "");
  const { deskReady } = await import("@/lib/access.server");
  await deskReady(sql);
  const banned = await sql<{ phone: string }>`select phone from user_bans where phone = ${clean} limit 1`;
  const desk = await sql<{ approved_at: number | null; rejected_at: number | null }>`
    select approved_at, rejected_at from desk_codes
    where phone = ${clean} and purpose = 'captain'
    limit 1
  `;
  const row = desk[0];
  return deskAccountState({
    banned: Boolean(banned[0]),
    hasDesk: Boolean(row),
    approvedAt: Number(row?.approved_at ?? 0),
    rejectedAt: Number(row?.rejected_at ?? 0),
  });
}

export function forbid(message: string): never {
  try {
    setResponseStatus(403);
  } catch {
    /* خارج سياق الطلب تبقى الرسالة هي المنع */
  }
  const error = new Error(message);
  error.name = "Forbidden";
  throw error;
}

export async function assertCaptainApproved(sql: Sql, phone: string) {
  const state = await accountState(sql, phone);
  if (state === "APPROVED") return;
  if (state === "SUSPENDED") forbid("الحساب موقوف. لا يمكن تشغيل الرادار أو استلام الطلبات.");
  if (state === "REJECTED") forbid("رُفضت الاستمارة. لا يمكن تشغيل الرادار قبل موافقة فريق حرفة.");
  forbid("حسابك قيد المراجعة. الرادار يُفتح بعد موافقة فريق حرفة.");
}

export async function markBusy(sql: Sql, phone: string, orderId: string) {
  await ensureDuty(sql);
  await sql`
    update captain_settings
    set availability = 'BUSY', active_order_id = ${orderId}
    where captain_id = ${phone}
  `;
}

export async function markFree(sql: Sql, phone: string, orderId: string) {
  await ensureDuty(sql);
  await sql`
    update captain_settings
    set availability = 'AVAILABLE', active_order_id = ''
    where captain_id = ${phone} and (active_order_id = ${orderId} or active_order_id = '')
  `;
}
