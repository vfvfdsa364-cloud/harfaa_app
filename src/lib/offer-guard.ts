import type { Sql } from "./db.ts";
import { nextPushAction, pushRecord, type PushState } from "./push-record.ts";

const reported = new Set<string>();

function reportGate(reason: string) {
  if (reported.has(reason)) return;
  reported.add(reason);
  console.error(JSON.stringify({ t: "harfa-offer-gate", reason }));
}

function conflictMissing(error: unknown) {
  const row = error as { code?: string; cause?: { code?: string } };
  return row.code === "42P10" || row.cause?.code === "42P10";
}

async function indexReady(sql: Sql, name: string) {
  const rows = await sql<{ indexname: string }>`
    select indexname from pg_indexes where schemaname = 'public' and indexname = ${name}
  `;
  return Boolean(rows[0]);
}

export async function ensurePendingOfferIndex(sql: Sql): Promise<"ready" | "blocked"> {
  try {
    await sql`drop index if exists match_offers_captain_once`;
  } catch (error) {
    reportGate(error instanceof Error ? error.message.slice(0, 120) : "drop-old-index");
    return "blocked";
  }
  if (await indexReady(sql, "match_offers_one_pending")) return "ready";
  const dupes = await sql<{ n: number }>`
    select count(*)::int as n from (
      select order_id, captain_id from match_offers
      where status = 'pending'
      group by order_id, captain_id
      having count(*) > 1
    ) d
  `;
  if (Number(dupes[0]?.n ?? 0) > 0) {
    reportGate("pending-duplicates");
    return "blocked";
  }
  try {
    await sql`
      create unique index if not exists match_offers_one_pending
      on match_offers (order_id, captain_id)
      where status = 'pending'
    `;
  } catch (error) {
    reportGate(error instanceof Error ? error.message.slice(0, 160) : "pending-index");
    return "blocked";
  }
  if (!(await indexReady(sql, "match_offers_one_pending"))) {
    reportGate("pending-index-missing");
    return "blocked";
  }
  return "ready";
}

export async function insertPendingOffer(
  sql: Sql,
  row: { id: string; orderId: string; captainId: string; now: number; expires: number },
) {
  if ((await ensurePendingOfferIndex(sql)) !== "ready") return null;
  try {
    const inserted = await sql<{ id: string }>`
      insert into match_offers (id, order_id, captain_id, status, created_at, expires_at)
      values (${row.id}, ${row.orderId}, ${row.captainId}, ${"pending"}, ${row.now}, ${row.expires})
      on conflict (order_id, captain_id) where status = 'pending'
      do nothing
      returning id
    `;
    return inserted[0]?.id ?? null;
  } catch (error) {
    if (conflictMissing(error)) {
      reportGate("pending-conflict-target");
      return null;
    }
    throw error;
  }
}

async function ensureNoticeColumns(sql: Sql) {
  await sql`alter table match_notices add column if not exists fail text`;
  await sql`alter table match_notices add column if not exists push_state text`;
  await sql`alter table match_notices add column if not exists offer_id text`;
  await sql`alter table match_notices add column if not exists sub_fingerprint text`;
}

export async function ensureNoticeClaim(sql: Sql): Promise<"ready" | "blocked"> {
  try {
    await ensureNoticeColumns(sql);
  } catch (error) {
    reportGate(error instanceof Error ? error.message.slice(0, 160) : "notice-columns");
    return "blocked";
  }
  if (await indexReady(sql, "match_notices_claim_once")) return "ready";
  const dupes = await sql<{ n: number }>`
    select count(*)::int as n from (
      select offer_id, attempt from match_notices
      where offer_id is not null and offer_id <> ''
      group by offer_id, attempt
      having count(*) > 1
    ) d
  `;
  if (Number(dupes[0]?.n ?? 0) > 0) {
    reportGate("notice-duplicates");
    return "blocked";
  }
  try {
    await sql`
      create unique index if not exists match_notices_claim_once
      on match_notices (offer_id, attempt)
      where offer_id is not null and offer_id <> ''
    `;
  } catch (error) {
    reportGate(error instanceof Error ? error.message.slice(0, 160) : "notice-index");
    return "blocked";
  }
  if (!(await indexReady(sql, "match_notices_claim_once"))) {
    reportGate("notice-index-missing");
    return "blocked";
  }
  return "ready";
}

export async function claimNotice(
  sql: Sql,
  row: {
    id: string;
    offerId: string;
    orderId: string;
    captainId: string;
    attempt: number;
    now: number;
    fingerprint: string;
  },
) {
  if ((await ensureNoticeClaim(sql)) !== "ready") return null;
  try {
    const inserted = await sql<{ id: string }>`
      insert into match_notices
        (id, order_id, captain_id, attempt, created_at, ok, push_state, fail, offer_id, sub_fingerprint)
      values (
        ${row.id}, ${row.orderId}, ${row.captainId}, ${row.attempt}, ${row.now},
        ${false}, ${"attempted"}, ${""}, ${row.offerId}, ${row.fingerprint}
      )
      on conflict (offer_id, attempt) where offer_id is not null and offer_id <> ''
      do nothing
      returning id
    `;
    return inserted[0]?.id ?? null;
  } catch (error) {
    if (conflictMissing(error)) {
      reportGate("notice-conflict-target");
      return null;
    }
    throw error;
  }
}

export async function expireStuckClaim(sql: Sql, id: string, cutoff: number) {
  const rows = await sql<{ id: string }>`
    update match_notices
    set push_state = 'failed', fail = 'claim-expired', ok = ${false}
    where id = ${id} and push_state = 'attempted' and created_at <= ${cutoff}
    returning id
  `;
  return Boolean(rows[0]);
}

export async function finishNotice(sql: Sql, id: string, state: Exclude<PushState, "attempted">, detail: string) {
  const record = pushRecord(state, detail);
  await sql`
    update match_notices
    set ok = ${record.ok}, push_state = ${record.pushState}, fail = ${record.fail}
    where id = ${id} and push_state = 'attempted'
  `;
  return record;
}

type NoticeRow = {
  id: string;
  attempt: number;
  created_at: number;
  push_state: string | null;
  sub_fingerprint: string | null;
};

export async function syncOfferPush(
  sql: Sql,
  input: {
    id: string;
    offerId: string;
    orderId: string;
    captainId: string;
    now: number;
    open: boolean;
    fingerprint: string;
  },
  send: () => Promise<{ state: Exclude<PushState, "attempted">; detail: string }>,
) {
  if ((await ensureNoticeClaim(sql)) !== "ready") return { sent: false as const };
  const prior = await sql<NoticeRow>`
    select id, attempt, created_at, push_state, sub_fingerprint
    from match_notices
    where offer_id = ${input.offerId}
    order by attempt desc
    limit 1
  `;
  const last = prior[0];
  let action = nextPushAction({
    state: (last?.push_state as PushState | null) ?? null,
    attempt: Number(last?.attempt ?? 0),
    ageMs: last ? input.now - Number(last.created_at) : 0,
    storedFingerprint: last?.sub_fingerprint ?? "",
    currentFingerprint: input.fingerprint,
  });
  if (action.kind === "expire-claim" && last) {
    const closed = await expireStuckClaim(sql, last.id, input.now - 60_000);
    if (!closed || Number(last.attempt) >= 3) return { sent: false as const };
    action = { kind: "claim", attempt: Number(last.attempt) + 1 };
  }
  if (action.kind !== "claim") return { sent: false as const };
  const claimed = await claimNotice(sql, {
    id: input.id,
    offerId: input.offerId,
    orderId: input.orderId,
    captainId: input.captainId,
    attempt: action.attempt,
    now: input.now,
    fingerprint: input.fingerprint,
  });
  if (!claimed) return { sent: false as const };
  try {
    const result = await send();
    await finishNotice(sql, claimed, result.state, result.detail);
  } catch (error) {
    await finishNotice(sql, claimed, "failed", error instanceof Error ? error.message.slice(0, 120) : "send-failed");
  }
  return { sent: true as const };
}
