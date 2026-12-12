import { randomBytes } from "node:crypto";
import { sameTrade, tradeById, tradeFromDossier, tradeOf } from "@/data/catalog";
import type { Sql } from "@/lib/db";
import { kmBetween, validPoint } from "@/lib/geo";
import type { LiveJob } from "@/lib/live-jobs";
import { CAPTAIN_SLOTS, MATCH_KM, MATCH_OFFER_MS, MATCH_OPEN_MS, MATCH_SWAP_KM, RADAR_KM, captainReachable, offerWave, nextRejection, proximityRank } from "@/lib/match";
import { insertPendingOffer, syncOfferPush } from "@/lib/offer-guard";
import { subscriptionFingerprint } from "@/lib/push-record";
import type { CaptainMatchView, CustomerMatchView, MatchCaptainCard, MatchOfferCard } from "@/lib/match-types";
import { asDinar } from "@/lib/format";
import { consumeRate, type RateBucket } from "@/lib/security";

function tell(phone: string, kind: "captain" | "customer", orderId?: string) {
  const clean = phone.replace(/\s/g, "");
  if (!clean) return;
  void import("@/lib/match-hub")
    .then((mod) => mod.matchHub().publish({ phone: clean, kind, orderId }))
    .catch(() => undefined);
}

const hits = new Map<string, RateBucket>();
const tracedAt = new Map<string, number>();

function maskPhone(phone: string) {
  const clean = String(phone ?? "").replace(/\s/g, "");
  return clean.length >= 4 ? `•••${clean.slice(-4)}` : "";
}

function traceMatch(orderId: string, detail: Record<string, unknown>) {
  const now = Date.now();
  const offered = detail.result === "offered";
  if (!offered && now - (tracedAt.get(orderId) ?? 0) < 20_000) return;
  tracedAt.set(orderId, now);
  console.info(JSON.stringify({ t: "harfa-match", orderId, at: now, ...detail }));
}

type Settings = {
  captain_id: string;
  radar_enabled: boolean;
  smart_alerts_enabled: boolean;
  last_lat: number | null;
  last_lng: number | null;
  last_seen_at: number | null;
  last_accuracy: number | null;
  craft_id: string;
  is_visible: boolean;
};

type OfferRow = {
  id: string;
  order_id: string;
  captain_id: string;
  status: string;
  created_at: number;
  expires_at: number;
};

type StateRow = {
  order_id: string;
  status: string;
  captain_id: string;
  skipped: string;
  missed: boolean;
  updated_at: number;
};

async function actor(deviceKey: string, phone?: string) {
  const { requireActor } = await import("@/lib/access.server");
  return requireActor(deviceKey, phone);
}

const matchTablesReady = new WeakMap<object, Promise<void>>();

async function tables(sql: Sql) {
  const { oncePerDb } = await import("@/lib/db");
  await oncePerDb(matchTablesReady, sql, async () => {
    await sql`
      create table if not exists captain_settings (
        captain_id text primary key,
        radar_enabled boolean not null default false,
        smart_alerts_enabled boolean not null default false,
        last_lat double precision,
        last_lng double precision,
        last_seen_at bigint,
        craft_id text not null default '',
        is_visible boolean not null default false
      )
    `;
    await sql`create index if not exists captain_settings_geo on captain_settings (last_lat, last_lng)`;
    await sql`alter table captain_settings add column if not exists last_accuracy double precision`.catch(() => undefined);
    const { ensureDuty } = await import("@/lib/captain-duty.server");
    await ensureDuty(sql);
    await sql`
      create table if not exists match_offers (
        id text primary key,
        order_id text not null,
        captain_id text not null,
        status text not null,
        created_at bigint not null,
        expires_at bigint not null
      )
    `;
    await sql`
      create table if not exists captain_rejections (
        captain_id text primary key,
        count integer not null default 0,
        blocked_until bigint
      )
    `;
    await sql`
      create table if not exists match_state (
        order_id text primary key,
        status text not null,
        captain_id text not null default '',
        skipped text not null default '[]',
        missed boolean not null default false,
        updated_at bigint not null
      )
    `;
    await sql`
      create table if not exists match_notices (
        id text primary key,
        order_id text not null,
        captain_id text not null,
        attempt integer not null default 1,
        created_at bigint not null,
        ok boolean not null default false
      )
    `;
    await sql`alter table live_jobs add column if not exists mode text not null default 'instant'`;
    await sql`alter table live_jobs add column if not exists opened_at bigint`;
    await sql`alter table live_jobs add column if not exists expires_at bigint`;
    await sql`alter table live_jobs add column if not exists accepted_captain text not null default ''`;
    await sql`alter table live_jobs add column if not exists client_key text not null default ''`;
    await sql`alter table live_jobs add column if not exists created_at bigint`;
    await sql`create unique index if not exists live_jobs_client_key_idx on live_jobs (phone, client_key) where client_key <> ''`.catch(() => undefined);
    await sql`create unique index if not exists match_offers_one_win_idx on match_offers (order_id) where status in ('accepted', 'confirmed')`.catch(() => undefined);
  });
}

function on(value: unknown) {
  return value === true || value === "t" || value === "true" || value === 1;
}

function limit(key: string, max: number, windowMs: number) {
  const gate = consumeRate(hits, key, max, windowMs, Date.now());
  if (!gate.ok) throw new Error("محاولات كثيرة. انتظر ثم أعد المحاولة.");
}

function skippedOf(raw: string) {
  try {
    const list = JSON.parse(raw) as unknown;
    return Array.isArray(list) ? list.map((item) => String(item)) : [];
  } catch {
    return [];
  }
}

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] || "الزبون";
}

async function readJob(sql: Sql, id: string) {
  const rows = await sql<{ payload: string }>`select payload from live_jobs where id = ${id} limit 1`;
  if (!rows[0]) throw new Error("الطلب غير موجود.");
  const job = JSON.parse(rows[0].payload) as LiveJob & Record<string, unknown>;
  delete job.nationalId;
  delete job.national_id;
  return { ...job, quote: job.quote == null ? null : asDinar(job.quote) };
}

async function writeJob(sql: Sql, job: LiveJob) {
  const next = { ...job, updatedAt: Date.now() } as LiveJob & Record<string, unknown>;
  delete next.nationalId;
  delete next.national_id;
  await sql`
    update live_jobs set
      status = ${next.status},
      stage = ${next.stage},
      quote = ${next.quote},
      payload = ${JSON.stringify(next)},
      updated_at = ${next.updatedAt}
    where id = ${next.id}
  `;
  return next;
}

async function stateOf(sql: Sql, orderId: string) {
  const rows = await sql<StateRow>`select order_id, status, captain_id, skipped, missed, updated_at from match_state where order_id = ${orderId} limit 1`;
  return rows[0] ?? null;
}

async function saveState(sql: Sql, row: { orderId: string; status: string; captainId?: string; skipped?: string[]; missed?: boolean }) {
  const now = Date.now();
  const skipped = JSON.stringify(row.skipped ?? []);
  await sql`
    insert into match_state (order_id, status, captain_id, skipped, missed, updated_at)
    values (${row.orderId}, ${row.status}, ${row.captainId ?? ""}, ${skipped}, ${Boolean(row.missed)}, ${now})
    on conflict (order_id) do update set
      status = excluded.status,
      captain_id = excluded.captain_id,
      skipped = excluded.skipped,
      missed = excluded.missed,
      updated_at = excluded.updated_at
  `;
}

function customerPoint(job: LiveJob) {
  if (job.pinned) return validPoint(job.lat, job.lng);
  return validPoint(job.deviceLat, job.deviceLng) ?? validPoint(job.lat, job.lng);
}

type Clock = { mode: string; expires_at: number | null; accepted_captain: string; status: string };

async function candidates(sql: Sql, job: LiveJob, skipped: string[]) {
  if (!job.tradeId) {
    traceMatch(job.id, { result: "none", customer: maskPhone(job.phone), tradeId: job.tradeId, reason: "لا اختصاص للطلب" });
    return [];
  }
  const place = customerPoint(job);
  const { releaseFinished } = await import("@/lib/captain-duty.server");
  await releaseFinished(sql);
  const { deskReady, settleCaptainForms } = await import("@/lib/access.server");
  const { ensureResidentVerificationSchema } = await import("@/lib/resident-verification.server");
  await deskReady(sql);
  await ensureResidentVerificationSchema(sql);
  await settleCaptainForms(sql).catch(() => undefined);
  const limit = job.pinned ? MATCH_KM : RADAR_KM;
  const now = Date.now();
  const { getBannedMap } = await import("@/lib/bans.server");
  const blocked = await getBannedMap(sql);
  const skip = new Set(skipped);
  const rows = await sql<Settings & { city_id: string; settings_craft: string; dossier: string }>`
    select d.phone as captain_id,
           coalesce(cs.radar_enabled, false) as radar_enabled,
           coalesce(cs.smart_alerts_enabled, true) as smart_alerts_enabled,
           cs.last_lat, cs.last_lng, cs.last_seen_at, cs.last_accuracy,
           coalesce(nullif(m.trade_id, ''), nullif(cs.craft_id, ''), '') as craft_id,
           coalesce(cs.craft_id, '') as settings_craft,
           coalesce(m.city_id, '') as city_id,
           coalesce(cs.is_visible, true) as is_visible,
           coalesce(d.address, '') as dossier
    from desk_codes d
    left join members m on m.phone = d.phone and m.trashed_at is null
    left join captain_settings cs on cs.captain_id = d.phone
    left join user_verifications uv on replace(uv.phone, ' ', '') = replace(d.phone, ' ', '')
    where d.purpose = 'captain'
      and coalesce(d.approved_at, 0) > 0
      and (coalesce(d.rejected_at, 0) <= 0 or coalesce(d.approved_at, 0) >= coalesce(d.rejected_at, 0))
      and coalesce(cs.active_order_id, '') = ''
      and (uv.phone is null or uv.nationality_type <> 'foreign' or uv.verification_status = 'approved')
      and not exists (
        select 1 from user_bans b where replace(b.phone, ' ', '') = replace(d.phone, ' ', '')
      )
  `;
  const blocks = await sql<{ captain_id: string; blocked_until: number | null }>`select captain_id, blocked_until from captain_rejections`.catch(() => []);
  const blockedUntil = new Map(blocks.map((row) => [row.captain_id, Number(row.blocked_until ?? 0)]));
  const { expiredCaptainPhones } = await import("@/lib/identity-dossier.server");
  const expiredFiles = await expiredCaptainPhones(sql, now).catch(() => new Set<string>());
  const ready: Array<Settings & { km: number; rating: number; pending: number; rank: number }> = [];
  const dropped: Array<{ captainRef: string; reason: string }> = [];
  for (const row of rows) {
    if (skip.has(row.captain_id)) {
      dropped.push({ captainRef: maskPhone(row.captain_id), reason: "رُفض سابقاً" });
      continue;
    }
    if (blocked.has(row.captain_id)) {
      dropped.push({ captainRef: maskPhone(row.captain_id), reason: "محظور" });
      continue;
    }
    if (!/^07\d{9}$/.test(String(row.captain_id).replace(/\s/g, ""))) continue;
    if ((blockedUntil.get(row.captain_id) ?? 0) > now) {
      dropped.push({ captainRef: maskPhone(row.captain_id), reason: "موقوف عن الاستلام" });
      continue;
    }
    if (expiredFiles.has(String(row.captain_id).replace(/\s/g, ""))) {
      dropped.push({ captainRef: maskPhone(row.captain_id), reason: "ملف الهوية منتهٍ" });
      continue;
    }
    let craft = row.craft_id || row.settings_craft;
    if (!sameTrade(craft, job.tradeId)) {
      const fromDesk = tradeFromDossier(row.dossier || "");
      if (fromDesk && sameTrade(fromDesk, job.tradeId)) craft = fromDesk;
    }
    if (!sameTrade(craft, job.tradeId)) {
      dropped.push({ captainRef: maskPhone(row.captain_id), reason: "اختصاص مختلف" });
      continue;
    }
    if (!row.craft_id && craft) {
      await sql`update members set trade_id = ${craft} where phone = ${row.captain_id} and coalesce(trade_id, '') = ''`.catch(() => undefined);
    }
    const seenAt = Number(row.last_seen_at ?? 0);
    const fresh = seenAt > 0 && now - seenAt < 10 * 60 * 1000;
    const spot = fresh ? validPoint(row.last_lat, row.last_lng) : null;
    const km = place && spot ? kmBetween(place, spot) : null;
    const sameCity = Boolean(job.cityId) && row.city_id === job.cityId;
    if (place && spot && !captainReachable(km, sameCity, limit)) {
      dropped.push({ captainRef: maskPhone(row.captain_id), reason: "خارج نطاق الطلب" });
      continue;
    }
    const accuracy = Number(row.last_accuracy);
    ready.push({
      ...row,
      km: km ?? -1,
      rating: 0,
      pending: 0,
      rank: proximityRank(km ?? -1, Number.isFinite(accuracy) ? accuracy : 80, seenAt > 0 ? now - seenAt : 10 * 60 * 1000),
    });
  }
  ready.sort((a, b) => a.rank - b.rank);
  if (ready.length === 0) {
    traceMatch(job.id, {
      result: "none",
      customer: maskPhone(job.phone),
      tradeId: job.tradeId,
      reason: rows.length === 0 ? "لا كابتن مسجّل بهذا الاختصاص" : "استُبعد غير النشط أو الموقوف",
      dropped: dropped.slice(0, 20),
    });
  }
  return ready;
}

async function strike(sql: Sql, captainId: string) {
  const now = Date.now();
  const rows = await sql<{ count: number }>`select count from captain_rejections where captain_id = ${captainId} limit 1`;
  const next = nextRejection(Number(rows[0]?.count ?? 0), now);
  await sql`
    insert into captain_rejections (captain_id, count, blocked_until)
    values (${captainId}, ${next.count}, ${next.blockedUntil})
    on conflict (captain_id) do update set count = ${next.count}, blocked_until = ${next.blockedUntil}
  `;
}

async function jobClock(sql: Sql, id: string) {
  const rows = await sql<Clock>`
    select mode, expires_at, accepted_captain, status from live_jobs where id = ${id} limit 1
  `;
  return rows[0] ?? null;
}

async function armInstant(sql: Sql, job: LiveJob, clientKey: string) {
  const now = Date.now();
  const key = clientKey || job.id;
  await sql`
    update live_jobs set
      mode = case when mode is null or mode = '' then 'instant' else mode end,
      expires_at = case when expires_at is null or expires_at = 0 then ${now + MATCH_OFFER_MS} else expires_at end,
      created_at = case when created_at is null or created_at = 0 then ${job.createdAt || now} else created_at end,
      client_key = case when client_key is null or client_key = '' then ${key} else client_key end,
      accepted_captain = coalesce(accepted_captain, '')
    where id = ${job.id}
  `;
}

async function rollClock(sql: Sql, job: LiveJob) {
  const now = Date.now();
  const clock = await jobClock(sql, job.id);
  if (!clock) return null;
  if (clock.accepted_captain || ["accepted", "cancelled", "done", "declined", "matched"].includes(clock.status)) return clock;
  const expires = Number(clock.expires_at ?? 0);
  if (clock.mode !== "open" && expires > 0 && now >= expires) {
    const until = now + MATCH_OPEN_MS;
    await sql`
      update live_jobs set mode = 'open', opened_at = ${now}, expires_at = ${until}
      where id = ${job.id} and accepted_captain = '' and mode <> 'open'
    `;
    await sql`update match_offers set status = 'expired' where order_id = ${job.id} and status = 'pending'`;
    await saveState(sql, { orderId: job.id, status: "searching", missed: false });
    tell(job.phone, "customer", job.id);
    return jobClock(sql, job.id);
  }
  if (clock.mode === "open" && expires > 0 && now >= expires) {
    await sql`update match_offers set status = 'expired' where order_id = ${job.id} and status = 'pending'`;
    await writeJob(sql, { ...job, status: "declined" });
    await saveState(sql, { orderId: job.id, status: "miss", missed: true });
    tell(job.phone, "customer", job.id);
    return jobClock(sql, job.id);
  }
  return clock;
}

async function pushOffer(
  sql: Sql,
  input: { offerId: string; orderId: string; captainId: string; now: number; open: boolean },
) {
  const subs = await sql<{ endpoint: string }>`
    select endpoint from push_subs where phone = ${input.captainId}
  `.catch(() => []);
  const fingerprint = subscriptionFingerprint(subs.map((row) => row.endpoint));
  const id = `n${input.now.toString(36)}${randomBytes(2).toString("hex")}`;
  await syncOfferPush(
    sql,
    { ...input, id, fingerprint },
    async () => {
      const { alertPhones } = await import("@/lib/push-dispatch.server");
      const sent = await alertPhones([input.captainId], {
        title: input.open ? "طلب مفتوح محفوظ في طلباتي" : "طلب قريب منك",
        body: input.open ? "حُفظ في أيقونة طلباتي لتتواصل معه متى شئت." : "عرض لحرفتك. أمامك ٣٠ ثانية.",
        url: input.open ? "/captain/jobs" : "/captain",
        tag: `harfaa-${input.offerId.replace(/[^a-z0-9-]/gi, "").slice(0, 40)}`,
      });
      const row = sent[0];
      if (!row) return { state: "no-subscription" as const, detail: "no-subscription" };
      return { state: row.state, detail: row.detail };
    },
  );
}

async function noteOffer(sql: Sql, job: LiveJob, captainId: string, open: boolean, offerId: string) {
  await pushOffer(sql, { offerId, orderId: job.id, captainId, now: Date.now(), open });
  tell(captainId, "captain", job.id);
}

async function displaceFarthest(
  sql: Sql,
  row: { captain_id: string; last_lat: number | null; last_lng: number | null; km: number },
  now: number,
) {
  if (row.last_lat == null || row.last_lng == null) return null;
  const held = await sql<{ id: string; order_id: string }>`
    select id, order_id from match_offers
    where captain_id = ${row.captain_id} and status = 'pending' and expires_at > ${now}
  `;
  if (held.length < CAPTAIN_SLOTS) return null;
  let worst: { id: string; orderId: string; km: number } | null = null;
  for (const offer of held) {
    const other = await readJob(sql, offer.order_id).catch(() => null);
    const place = other ? customerPoint(other) : null;
    if (!place) continue;
    const km = kmBetween(place, { lat: Number(row.last_lat), lng: Number(row.last_lng) });
    if (!worst || km > worst.km) worst = { id: offer.id, orderId: offer.order_id, km };
  }
  if (!worst || row.km + MATCH_SWAP_KM >= worst.km) return null;
  const dropped = await sql<{ id: string }>`
    update match_offers set status = 'expired' where id = ${worst.id} and status = 'pending' returning id
  `;
  return dropped[0] ? worst.orderId : null;
}

async function fillWave(sql: Sql, job: LiveJob, skipped: string[], allowDisplace = true) {
  const clock = await rollClock(sql, job);
  if (!clock || clock.accepted_captain) return;
  if (["cancelled", "done", "declined", "accepted", "matched"].includes(clock.status) || ["cancelled", "done", "declined"].includes(job.status)) return;
  const state = await stateOf(sql, job.id);
  if (state?.missed) return;
  const expires = Number(clock.expires_at ?? 0);
  if (expires <= Date.now()) return;
  const already = await sql<{ captain_id: string; status: string }>`
    select captain_id, status from match_offers where order_id = ${job.id}
  `;
  const seen = new Set(
    already
      .filter((row) => row.status === "pending" || row.status === "rejected" || row.status === "accepted" || row.status === "confirmed" || row.status === "closed")
      .map((row) => row.captain_id),
  );
  const list = await candidates(sql, job, skipped);
  const open = clock.mode === "open";
  const wave = offerWave(list);
  let made = 0;
  for (const row of wave) {
    if (seen.has(row.captain_id)) continue;
    const now = Date.now();
    const id = `o${now.toString(36)}${randomBytes(3).toString("hex")}`;
    const inserted = await insertPendingOffer(sql, {
      id,
      orderId: job.id,
      captainId: row.captain_id,
      now,
      expires,
    });
    if (!inserted) continue;
    seen.add(row.captain_id);
    made += 1;
    traceMatch(job.id, {
      result: "offered",
      customer: maskPhone(job.phone),
      tradeId: job.tradeId,
      captainRef: maskPhone(row.captain_id),
      meters: Math.round(row.km * 1000),
      offerId: id,
    });
    void noteOffer(sql, job, row.captain_id, open, inserted).catch(() => undefined);
  }
  await saveState(sql, { orderId: job.id, status: made || already.some((row) => row.status === "pending") ? "offered" : "searching", skipped, missed: false });
  if (job.status === "searching" || job.status === "offered" || job.status === "matched") await writeJob(sql, { ...job, status: "new" });
  tell(job.phone, "customer", job.id);
  if (!allowDisplace) return;
}

async function offerNext(sql: Sql, job: LiveJob, skipped: string[]) {
  await fillWave(sql, job, skipped);
  return null;
}

async function expireOffers(sql: Sql) {
  const now = Date.now();
  const rows = await sql<{ order_id: string }>`
    update match_offers set status = 'expired'
    where status = 'pending' and expires_at <= ${now}
    returning order_id
  `;
  const due = await sql<{ id: string }>`
    select id from live_jobs
    where accepted_captain = '' and expires_at is not null and expires_at <= ${now}
      and status not in ('cancelled', 'done', 'declined', 'accepted')
    limit 40
  `.catch(() => []);
  const ids = new Set<string>([...rows.map((row) => row.order_id), ...due.map((row) => row.id)]);
  for (const id of ids) {
    const job = await readJob(sql, id).catch(() => null);
    if (!job || job.status === "cancelled" || job.status === "done" || job.status === "declined") continue;
    const clock = await rollClock(sql, job);
    if (!clock || clock.accepted_captain || Number(clock.expires_at ?? 0) <= Date.now()) continue;
    const state = await stateOf(sql, id);
    if (state?.status === "matched" || state?.missed) continue;
    await fillWave(sql, job, skippedOf(state?.skipped ?? "[]"));
  }
}

const pathSweep = new WeakMap<object, { at: number; pending?: Promise<void> }>();

async function sweepPath(sql: Sql, force = false) {
  const now = Date.now();
  const prev = pathSweep.get(sql);
  if (!force) {
    if (prev?.pending) return prev.pending;
    if (prev && now - prev.at < 3_000) return;
  }
  const run = (async () => {
    await expireOffers(sql);
    const { releaseFinished, markFree } = await import("@/lib/captain-duty.server");
    await releaseFinished(sql);
    const stamp = Date.now();
    const stale = await sql<{ id: string; payload: string }>`
      select id, payload from live_jobs
      where status in ('accepted', 'matched')
        and stage in ('confirm', 'offer', 'ask', 'fee')
        and updated_at > 0
        and updated_at <= ${stamp - MATCH_OPEN_MS}
      limit 30
    `.catch(() => []);
    for (const row of stale) {
      const job = JSON.parse(row.payload) as LiveJob;
      if (job.stage === "go" || job.stage === "arrived" || job.stage === "pay" || job.stage === "work") continue;
      const captain = String(job.makerId ?? "").replace(/\s/g, "");
      if (captain) await markFree(sql, captain, job.id);
      await writeJob(sql, { ...job, status: "declined", failReason: "انتهى وقت الاتفاق" });
      await sql`update match_state set status = 'closed', missed = false, updated_at = ${stamp} where order_id = ${job.id}`.catch(() => undefined);
      await sql`update match_offers set status = 'expired' where order_id = ${job.id} and status = 'pending'`.catch(() => undefined);
      tell(job.phone, "customer", job.id);
      if (captain) tell(captain, "captain", job.id);
    }
    pathSweep.set(sql, { at: Date.now() });
  })().catch((err) => {
    pathSweep.delete(sql);
    throw err;
  });
  pathSweep.set(sql, { at: prev?.at ?? 0, pending: run });
  return run;
}

type CardProfile = {
  at: number;
  name: string;
  tradeId: string;
  tradeName: string;
  rating: number;
  reviews: number;
  jobs: number;
  photo?: string;
};
const cardCache = new Map<string, CardProfile>();

async function captainCard(sql: Sql, captainId: string, km: number, reveal: boolean): Promise<MatchCaptainCard> {
  const now = Date.now();
  let cached = cardCache.get(captainId);
  if (!cached || now - cached.at > 25_000) {
    const member = await sql<{ name: string; trade_id: string; photo: string | null }>`select name, trade_id, photo from members where phone = ${captainId} limit 1`;
    const rank = await sql<{ score: number; reviews: number }>`select score, reviews from captain_rank where phone = ${captainId} limit 1`.catch(() => []);
    const done = await sql<{ n: number }>`
      select count(*) as n from live_jobs
      where status = 'done' and (accepted_captain = ${captainId} or payload like ${`%"makerId":"${captainId}"%`})
    `.catch(() => [{ n: 0 }]);
    const tradeId = member[0]?.trade_id ?? "";
    const photo = String(member[0]?.photo ?? "");
    cached = {
      at: now,
      name: member[0]?.name || "الكابتن",
      tradeId,
      tradeName: tradeById(tradeId)?.name ?? "حرفة",
      rating: Number(rank[0]?.score ?? 0),
      reviews: Number(rank[0]?.reviews ?? 0),
      jobs: Number(done[0]?.n ?? 0),
      ...(photo.startsWith("data:image/jpeg") && photo.length < 90_000 ? { photo } : {}),
    };
    if (cardCache.size > 500) cardCache.clear();
    cardCache.set(captainId, cached);
  }
  const spot = await sql<{ last_lat: number | null; last_lng: number | null }>`
    select last_lat, last_lng from captain_settings where captain_id = ${captainId} limit 1
  `;
  return {
    name: cached.name,
    tradeId: cached.tradeId,
    tradeName: cached.tradeName,
    years: 0,
    rating: cached.rating,
    reviews: cached.reviews,
    jobs: cached.jobs,
    km,
    lat: spot[0]?.last_lat == null ? null : Number(spot[0].last_lat),
    lng: spot[0]?.last_lng == null ? null : Number(spot[0].last_lng),
    ...(cached.photo ? { photo: cached.photo } : {}),
    ...(reveal ? { phone: captainId } : {}),
  };
}

export async function setRadar(data: { radarEnabled: boolean; smartAlertsEnabled: boolean; deviceKey: string }) {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  if (data.radarEnabled) {
    const { heldDevice, accountHold } = await import("@/lib/access.server");
    if (await heldDevice(sql, data.deviceKey, "captain")) throw new Error("حسابك قيد المراجعة");
    const who = await actor(data.deviceKey);
    if (who.role !== "captain" && who.role !== "owner") throw new Error("هذه العملية للكابتن فقط.");
    if (who.role !== "owner" && await accountHold(sql, who.phone, "captain")) throw new Error("حسابك قيد المراجعة");
    const { assertCaptainApproved } = await import("@/lib/captain-duty.server");
    if (who.role !== "owner") await assertCaptainApproved(sql, who.phone);
    await tables(sql);
    const member = await sql<{ trade_id: string }>`select trade_id from members where phone = ${who.phone} limit 1`;
    const dossier = await sql<{ address: string }>`select address from desk_codes where phone = ${who.phone} and purpose = 'captain' limit 1`.catch(() => []);
    const craft = member[0]?.trade_id || tradeFromDossier(dossier[0]?.address ?? "");
    const visible = data.radarEnabled && data.smartAlertsEnabled;
    await sql`
      insert into captain_settings (captain_id, radar_enabled, smart_alerts_enabled, last_lat, last_lng, last_seen_at, craft_id, is_visible)
      values (${who.phone}, ${data.radarEnabled}, ${data.smartAlertsEnabled}, null, null, null, ${craft}, ${visible})
      on conflict (captain_id) do update set
        radar_enabled = ${data.radarEnabled},
        smart_alerts_enabled = ${data.smartAlertsEnabled},
        craft_id = case when ${craft} <> '' then ${craft} else captain_settings.craft_id end,
        is_visible = ${visible}
    `;
    return { radarEnabled: data.radarEnabled, smartAlertsEnabled: data.smartAlertsEnabled, isVisible: visible };
  }
  const who = await actor(data.deviceKey);
  if (who.role !== "captain" && who.role !== "owner") throw new Error("هذه العملية للكابتن فقط.");
  await tables(sql);
  const member = await sql<{ trade_id: string }>`select trade_id from members where phone = ${who.phone} limit 1`;
  const dossier = await sql<{ address: string }>`select address from desk_codes where phone = ${who.phone} and purpose = 'captain' limit 1`.catch(() => []);
  const craft = member[0]?.trade_id || tradeFromDossier(dossier[0]?.address ?? "");
  await sql`
    insert into captain_settings (captain_id, radar_enabled, smart_alerts_enabled, last_lat, last_lng, last_seen_at, craft_id, is_visible)
    values (${who.phone}, ${false}, ${data.smartAlertsEnabled}, null, null, null, ${craft}, ${false})
    on conflict (captain_id) do update set
      radar_enabled = ${false},
      smart_alerts_enabled = ${data.smartAlertsEnabled},
      craft_id = case when ${craft} <> '' then ${craft} else captain_settings.craft_id end,
      is_visible = ${false}
  `;
  return { radarEnabled: false, smartAlertsEnabled: data.smartAlertsEnabled, isVisible: false };
}

export async function relinkByPhones(orderId: string) {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await tables(sql);
  const job = await readJob(sql, orderId).catch(() => null);
  if (!job) return;
  if (job.status === "cancelled" || job.status === "done" || job.status === "declined" || job.status === "accepted") return;
  const clock = await jobClock(sql, job.id);
  if (!clock || clock.accepted_captain) return;
  if (Number(clock.expires_at ?? 0) <= Date.now()) return;
  const state = await stateOf(sql, job.id);
  if (state?.missed || state?.status === "matched") return;
  await fillWave(sql, job, skippedOf(state?.skipped ?? "[]"), false);
}

const openPullSweep = new WeakMap<object, { at: number; pending?: Promise<void> }>();

export async function heartbeat(data: { lat: number; lng: number; accuracy?: number | null; tradeId?: string; deviceKey: string }) {
  const who = await actor(data.deviceKey);
  if (who.role !== "captain" && who.role !== "owner") throw new Error("هذه العملية للكابتن فقط.");
  const gate = consumeRate(hits, `beat:${who.phone}`, 90, 60_000, Date.now());
  if (!gate.ok) return { ok: false as const };
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await tables(sql);
  const now = Date.now();
  const rows = await sql<{ radar_enabled: boolean; craft_id: string }>`
    select radar_enabled, coalesce(craft_id, '') as craft_id from captain_settings where captain_id = ${who.phone} limit 1
  `;
  if (!rows[0]) {
    await setRadar({ radarEnabled: true, smartAlertsEnabled: true, deviceKey: data.deviceKey });
  }
  const sent = tradeOf(data.tradeId || "")?.id || tradeFromDossier(data.tradeId || "");
  let craft = sent || rows[0]?.craft_id || "";
  if (!craft) {
    const member = await sql<{ trade_id: string }>`select trade_id from members where phone = ${who.phone} limit 1`;
    const dossier = member[0]?.trade_id
      ? []
      : await sql<{ address: string }>`
          select coalesce(nullif(address, ''), '') as address from desk_codes where phone = ${who.phone} and purpose = 'captain' limit 1
        `.catch(() => []);
    craft = member[0]?.trade_id || tradeFromDossier(dossier[0]?.address ?? "");
    if (craft) {
      await sql`update members set trade_id = ${craft} where phone = ${who.phone} and coalesce(trade_id, '') = ''`.catch(() => undefined);
    }
  }
  const accuracy = Number(data.accuracy);
  const known = Number.isFinite(accuracy) && accuracy >= 0 && accuracy <= 5000;
  await sql`
    update captain_settings set
      last_lat = ${data.lat},
      last_lng = ${data.lng},
      last_seen_at = ${now},
      last_accuracy = case when ${known} then ${known ? accuracy : 0} else last_accuracy end,
      craft_id = case when ${craft} <> '' then ${craft} else captain_settings.craft_id end
    where captain_id = ${who.phone}
  `;
  await pullOpen(sql, 40);
  return { ok: true as const };
}

async function pullOpen(sql: Sql, limit: number) {
  const now = Date.now();
  const prev = openPullSweep.get(sql);
  if (prev?.pending) return prev.pending;
  if (prev && now - prev.at < 4_000) return;
  const run = (async () => {
    const rows = await sql<{ id: string }>`
      select id from live_jobs
      where accepted_captain = '' and expires_at > ${now}
        and status not in ('cancelled', 'done', 'declined', 'accepted')
      order by updated_at desc
      limit ${limit}
    `.catch(() => []);
    for (const row of rows) {
      const job = await readJob(sql, row.id).catch(() => null);
      if (!job) continue;
      const state = await stateOf(sql, job.id);
      if (!state || state.missed || state.status === "matched") continue;
      await fillWave(sql, job, skippedOf(state.skipped ?? "[]")).catch(() => undefined);
    }
    openPullSweep.set(sql, { at: Date.now() });
  })().catch(() => {
    openPullSweep.delete(sql);
  });
  openPullSweep.set(sql, { at: prev?.at ?? 0, pending: run });
  return run;
}

const searchGate = new Map<string, Promise<CustomerMatchView>>();

export function startSearch(data: { orderId: string; deviceKey: string; clientKey?: string; phone?: string }) {
  const running = searchGate.get(data.orderId);
  if (running) return running;
  const job = runSearch(data).finally(() => {
    if (searchGate.get(data.orderId) === job) searchGate.delete(data.orderId);
  });
  searchGate.set(data.orderId, job);
  return job;
}

async function runSearch(data: { orderId: string; deviceKey: string; clientKey?: string; phone?: string }) {
  const who = await actor(data.deviceKey, data.phone);
  limit(`search:${who.phone}`, 20, 60_000);
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await tables(sql);
  const { accountHold } = await import("@/lib/access.server");
  if (who.role !== "owner" && await accountHold(sql, who.phone, "customer")) throw new Error("حسابك قيد المراجعة");
  const { assertOfficialNationalIdAllowedServer } = await import("@/lib/official-id-guard.server");
  if (who.role !== "owner") await assertOfficialNationalIdAllowedServer(sql, who.phone, who.role);
  await sweepPath(sql);
  const key = (data.clientKey || data.orderId).slice(0, 80);
  const prior = await sql<{ id: string }>`
    select id from live_jobs where phone = ${who.phone} and client_key = ${key} limit 1
  `.catch(() => []);
  let orderId = data.orderId;
  if (prior[0] && prior[0].id !== orderId) {
    await sql`update live_jobs set status = 'cancelled', fail_reason = 'مكرر' where id = ${orderId} and accepted_captain = '' and status not in ('accepted', 'matched', 'done')`;
    orderId = prior[0].id;
  }
  const job = await readJob(sql, orderId);
  if (who.phone !== job.phone.replace(/\s/g, "") && who.role !== "owner") throw new Error("هذه العملية لصاحب الحساب فقط.");
  if (job.status === "cancelled" || job.status === "done" || job.status === "declined") throw new Error("هذا الطلب مغلق.");
  const state = await stateOf(sql, job.id);
  if (state?.status === "matched" || job.status === "accepted") return customerWatch(job.id, data.deviceKey, who.phone);
  await armInstant(sql, job, key);
  await fillWave(sql, { ...job, status: "searching" }, skippedOf(state?.skipped ?? "[]"));
  return customerWatch(job.id, data.deviceKey, who.phone);
}

export async function engageOpenOrder(data: { orderId: string; deviceKey: string; phone?: string }) {
  const who = await actor(data.deviceKey, data.phone);
  if (who.role !== "customer" && who.role !== "owner") throw new Error("هذه العملية لصاحب الحساب فقط.");
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await tables(sql);
  const { accountHold } = await import("@/lib/access.server");
  if (who.role !== "owner" && await accountHold(sql, who.phone, "customer")) throw new Error("حسابك قيد المراجعة");
  const { assertOfficialNationalIdAllowedServer } = await import("@/lib/official-id-guard.server");
  if (who.role !== "owner") await assertOfficialNationalIdAllowedServer(sql, who.phone, who.role);
  const job = await readJob(sql, data.orderId);
  if (who.phone !== job.phone.replace(/\s/g, "") && who.role !== "owner") throw new Error("هذه العملية لصاحب الحساب فقط.");
  if (job.status === "cancelled" || job.status === "done" || job.status === "declined") throw new Error("هذا الطلب مغلق.");
  const state = await stateOf(sql, job.id);
  const clock = await jobClock(sql, job.id);
  const captain = String(clock?.accepted_captain || state?.captain_id || job.makerId || "");
  const liveStage = ["offer", "ask", "fee", "go", "arrived", "pay", "work"].includes(job.stage);
  if (captain && (state?.status === "matched" || job.status === "accepted" || job.status === "matched")) {
    if (!liveStage) {
      await writeJob(sql, { ...job, status: "accepted", stage: "ask", makerId: captain });
      await saveState(sql, { orderId: job.id, status: "matched", captainId: captain, skipped: skippedOf(state?.skipped ?? "[]"), missed: false });
    }
    return customerWatch(job.id, data.deviceKey, who.phone);
  }
  const now = Date.now();
  const left = Number(clock?.expires_at ?? 0);
  const until = left > now ? left : now + MATCH_OPEN_MS;
  await sql`
    update live_jobs
    set mode = 'open', opened_at = ${now}, expires_at = ${until}, status = 'searching', updated_at = ${now}
    where id = ${job.id} and coalesce(accepted_captain, '') = ''
      and status not in ('cancelled', 'done', 'declined', 'accepted', 'matched')
  `;
  await saveState(sql, { orderId: job.id, status: "searching", skipped: skippedOf(state?.skipped ?? "[]"), missed: false });
  await fillWave(sql, { ...job, status: "searching" }, skippedOf(state?.skipped ?? "[]"));
  tell(job.phone, "customer", job.id);
  return customerWatch(job.id, data.deviceKey, who.phone);
}

export async function respondOffer(data: { offerId: string; accept: boolean; deviceKey: string }) {
  const who = await actor(data.deviceKey);
  if (who.role !== "captain" && who.role !== "owner") throw new Error("هذه العملية للكابتن فقط.");
  const { getSql, withTransaction } = await import("@/lib/db");
  const sql = await getSql();
  await tables(sql);
  await expireOffers(sql);
  const now = Date.now();
  if (!data.accept) {
    let rejected = await sql<OfferRow>`
      update match_offers set status = 'rejected'
      where id = ${data.offerId} and captain_id = ${who.phone} and status = 'pending' and expires_at > ${now}
      returning id, order_id, captain_id, status, created_at, expires_at
    `;
    let fromOpen = false;
    if (!rejected[0]) {
      rejected = await sql<OfferRow>`
        update match_offers o set status = 'rejected'
        from live_jobs j
        where o.id = ${data.offerId}
          and o.captain_id = ${who.phone}
          and o.order_id = j.id
          and j.mode = 'open'
          and j.expires_at > ${now}
          and o.status in ('pending', 'expired')
        returning o.id, o.order_id, o.captain_id, o.status, o.created_at, o.expires_at
      `;
      fromOpen = Boolean(rejected[0]);
    }
    const offer = rejected[0];
    if (!offer) throw new Error("هذا العرض ليس لك أو انتهت مهلة الثلاثين ثانية.");
    if (!fromOpen) await strike(sql, who.phone);
    const job = await readJob(sql, offer.order_id);
    const state = await stateOf(sql, offer.order_id);
    const skipped = [...new Set([...skippedOf(state?.skipped ?? "[]"), who.phone])];
    await saveState(sql, {
      orderId: offer.order_id,
      status: state?.status ?? "searching",
      captainId: state?.captain_id ?? "",
      skipped,
      missed: Boolean(state?.missed),
    });
    await offerNext(sql, job, skipped);
    tell(who.phone, "captain", offer.order_id);
    tell(job.phone, "customer", offer.order_id);
    return captainWatch(data.deviceKey);
  }
  const released: string[] = [];
  const { assertCaptainApproved } = await import("@/lib/captain-duty.server");
  if (who.role !== "owner") await assertCaptainApproved(sql, who.phone);
  await withTransaction(async (tx) => {
    const owned = await tx<OfferRow>`
      select id, order_id, captain_id, status, created_at, expires_at
      from match_offers where id = ${data.offerId} and captain_id = ${who.phone}
      limit 1
      for update
    `;
    const offer = owned[0];
    if (!offer) throw new Error("هذا العرض ليس لك.");
    if (offer.status === "accepted" || offer.status === "confirmed") return;
    if (offer.status === "closed") throw new Error("قُبل الطلب من كابتن آخر.");
    const locked = await tx<{ status: string; expires_at: number | null; accepted_captain: string; mode: string | null }>`
      select status, expires_at, accepted_captain, mode from live_jobs where id = ${offer.order_id} for update
    `;
    const row = locked[0];
    if (!row) throw new Error("الطلب غير موجود.");
    if (row.status === "cancelled" || row.status === "declined" || row.status === "done") throw new Error("هذا الطلب مغلق.");
    if (row.accepted_captain && row.accepted_captain !== who.phone) throw new Error("قُبل الطلب من كابتن آخر.");
    if (row.accepted_captain === who.phone) return;
    const isOpen = row.mode === "open";
    const openLate = isOpen && offer.status === "expired" && Number(row.expires_at ?? 0) > Date.now();
    if (!openLate && (offer.status !== "pending" || Number(offer.expires_at) <= Date.now())) throw new Error("انتهت مهلة هذا العرض.");
    if (Number(row.expires_at ?? 0) <= Date.now()) throw new Error("انتهت مهلة الطلب.");
    const holdUntil = Date.now() + MATCH_OPEN_MS;
    const won = await tx<{ id: string }>`
      update live_jobs
      set accepted_captain = ${who.phone},
          status = 'matched',
          updated_at = ${Date.now()},
          mode = case when mode = 'open' then 'instant' else mode end,
          expires_at = case when mode = 'open' then ${holdUntil} else expires_at end
      where id = ${offer.order_id} and accepted_captain = '' and expires_at > ${Date.now()}
        and status not in ('cancelled', 'done', 'declined', 'accepted')
      returning id
    `;
    if (!won[0]) throw new Error("قُبل الطلب من كابتن آخر أو انتهت مهلته.");
    const duty = await tx<{ availability: string | null; active_order_id: string | null }>`
      select availability, active_order_id from captain_settings where captain_id = ${who.phone} limit 1 for update
    `;
    const held = String(duty[0]?.active_order_id ?? "");
    if (duty[0]?.availability === "BUSY" && held && held !== offer.order_id) {
      const heldJob = await tx<{ status: string; stage: string }>`
        select status, stage from live_jobs where id = ${held} limit 1
      `.catch(() => []);
      const onTrip = heldJob[0] && ["accepted", "matched"].includes(heldJob[0].status) && ["go", "arrived", "pay", "work"].includes(heldJob[0].stage);
      if (onTrip) throw new Error("أنت مرتبط بطلب آخر.");
    }
    if (!isOpen) {
      const { markBusy } = await import("@/lib/captain-duty.server");
      await markBusy(tx, who.phone, offer.order_id);
    }
    const taken = await tx`
      update match_offers set status = 'accepted'
      where id = ${offer.id} and captain_id = ${who.phone} and status = ${openLate ? "expired" : "pending"}
      returning id
    `;
    if (!taken[0]) throw new Error("انتهت مهلة هذا العرض.");
    await tx`update match_offers set status = 'closed' where order_id = ${offer.order_id} and id <> ${offer.id} and status = 'pending'`;
    if (!isOpen) {
      const freed = await tx<{ order_id: string }>`
        update match_offers set status = 'expired'
        where captain_id = ${who.phone} and status = 'pending' and order_id <> ${offer.order_id}
        returning order_id
      `;
      released.push(...freed.map((item) => item.order_id));
    }
    const job = await readJob(tx, offer.order_id);
    const member = await tx<{ name: string }>`select name from members where phone = ${who.phone} limit 1`;
    const quote = Math.max(0, Math.round(Number(job.quote) || 0));
    const { reserveJobFee } = await import("@/lib/wallet");
    if (quote > 0) await reserveJobFee(tx, { id: job.id, phone: who.phone, quote }, who.phone);
    const state = await stateOf(tx, job.id);
    await saveState(tx, { orderId: job.id, status: "matched", captainId: who.phone, skipped: skippedOf(state?.skipped ?? "[]"), missed: false });
    await writeJob(tx, {
      ...job,
      status: "matched",
      makerId: who.phone,
      makerName: member[0]?.name || "الكابتن",
    });
  });
  for (const id of released) {
    const again = await readJob(sql, id).catch(() => null);
    if (!again) continue;
    const state = await stateOf(sql, id);
    await fillWave(sql, again, skippedOf(state?.skipped ?? "[]"));
  }
  const offer = await sql<{ order_id: string }>`select order_id from match_offers where id = ${data.offerId} limit 1`;
  const job = offer[0] ? await readJob(sql, offer[0].order_id).catch(() => null) : null;
  tell(who.phone, "captain", job?.id);
  if (job) tell(job.phone, "customer", job.id);
  return captainWatch(data.deviceKey);
}

export async function customerRespond(data: { orderId: string; accept: boolean; deviceKey: string }) {
  const who = await actor(data.deviceKey);
  const { getSql, withTransaction } = await import("@/lib/db");
  const sql = await getSql();
  await tables(sql);
  const job = await readJob(sql, data.orderId);
  if (who.phone !== job.phone.replace(/\s/g, "")) throw new Error("هذه العملية لصاحب الحساب فقط.");
  const now = Date.now();
  await withTransaction(async (tx) => {
    const state = await stateOf(tx, job.id);
    if (!state || state.status !== "matched" || !state.captain_id) throw new Error("لم يُقبل الطلب من كابتن بعد.");
    const taken = await tx<OfferRow>`
      update match_offers set status = ${data.accept ? "confirmed" : "rejected"}
      where order_id = ${job.id} and captain_id = ${state.captain_id} and status = 'accepted'
      returning id, order_id, captain_id, status, created_at, expires_at
    `;
    if (!taken[0]) throw new Error("هذا العرض لم يعد متاحاً.");
    if (!data.accept) {
      const until = now + MATCH_OPEN_MS;
      await tx`
        update live_jobs
        set accepted_captain = '', mode = 'open', opened_at = ${now}, expires_at = ${until}, status = 'new'
        where id = ${job.id}
      `;
      const skipped = [...new Set([...skippedOf(state.skipped), state.captain_id])];
      const cleared = { ...job, status: "new" as const, makerId: null, makerName: null };
      await saveState(tx, { orderId: job.id, status: "searching", captainId: "", skipped, missed: false });
      await writeJob(tx, cleared);
      const { markFree } = await import("@/lib/captain-duty.server");
      await markFree(tx, state.captain_id, job.id);
      await offerNext(tx, cleared, skipped);
      return;
    }
    const trade = tradeById(job.tradeId);
    const quote = Math.max(0, Math.round(Number(job.quote) || trade?.base || 0));
    await writeJob(tx, { ...job, status: "accepted", stage: "offer", quote });
  });
  const state = await stateOf(sql, job.id);
  tell(job.phone, "customer", job.id);
  if (state?.captain_id) tell(state.captain_id, "captain", job.id);
  return customerWatch(job.id, data.deviceKey);
}

export async function settlePrice(data: {
  orderId: string;
  offerId: string;
  deviceKey: string;
  action: "agree" | "counter" | "decline" | "accept" | "reject" | "rebid";
  amount: number;
}) {
  const who = await actor(data.deviceKey);
  if (data.action === "decline") {
    if (data.offerId.length < 4) throw new Error("العرض غير موجود.");
    return respondOffer({ offerId: data.offerId, accept: false, deviceKey: data.deviceKey });
  }
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await tables(sql);
  if (data.action === "agree" || data.action === "counter") {
    if (who.role !== "captain" && who.role !== "owner") throw new Error("هذه العملية للكابتن فقط.");
    if (data.offerId.length >= 4) {
      const preJob = await readJob(sql, data.orderId);
      const preAmount = data.action === "agree" ? Math.round(Number(preJob.quote) || 0) : Math.round(data.amount);
      if (preAmount < 1000) {
        throw new Error(data.action === "agree" ? "الزبون لم يحدد سعراً. اقترح سعراً بديلاً." : "اكتب سعراً واضحاً.");
      }
      await respondOffer({ offerId: data.offerId, accept: true, deviceKey: data.deviceKey });
      const job = await readJob(sql, data.orderId);
      const amount = data.action === "agree" ? Math.round(Number(job.quote) || 0) : Math.round(data.amount);
      if (amount < 1000) throw new Error("اكتب سعراً واضحاً.");
      const bids = [...(job.bids ?? []), { amount, by: "captain" as const, at: Date.now(), kind: data.action === "agree" ? "agree" as const : "counter" as const }];
      await writeJob(sql, {
        ...job,
        status: "accepted",
        stage: data.action === "agree" ? "ask" : "offer",
        quote: amount,
        bids,
        makerId: who.phone,
      });
      tell(job.phone, "customer", job.id);
      tell(who.phone, "captain", job.id);
      return captainWatch(data.deviceKey);
    }
    const job = await readJob(sql, data.orderId);
    const assigned = (job.makerId ?? "").replace(/\s/g, "") === who.phone || who.role === "owner";
    if (!assigned || (job.status !== "accepted" && job.status !== "matched")) {
      throw new Error("العرض غير موجود.");
    }
    if (job.stage === "go" || job.stage === "work" || job.stage === "arrived" || job.stage === "pay") {
      throw new Error("الاتفاق مغلقة. التنفيذ بدأ.");
    }
    const amount = data.action === "agree" ? Math.round(Number(job.quote) || 0) : Math.round(data.amount);
    if (amount < 1000) {
      throw new Error(data.action === "agree" ? "لا يوجد سعر لقبوله. اقترح سعراً." : "اكتب سعراً واضحاً.");
    }
    const bids = [...(job.bids ?? []), { amount, by: "captain" as const, at: Date.now(), kind: data.action === "agree" ? "agree" as const : "counter" as const }];
    await writeJob(sql, {
      ...job,
      status: "accepted",
      stage: data.action === "agree" ? "ask" : "offer",
      quote: amount,
      bids,
      makerId: who.phone,
    });
    tell(job.phone, "customer", job.id);
    tell(who.phone, "captain", job.id);
    return captainWatch(data.deviceKey);
  }
  if (who.role !== "customer" && who.role !== "owner") throw new Error("هذه العملية لصاحب الحساب فقط.");
  const job = await readJob(sql, data.orderId);
  if (who.phone !== job.phone.replace(/\s/g, "")) throw new Error("هذه العملية لصاحب الحساب فقط.");
  if (job.status !== "accepted" && job.status !== "matched") throw new Error("لم يُحجز الطلب من كابتن بعد.");
  if (job.stage === "go" || job.stage === "work" || job.stage === "arrived" || job.stage === "pay") throw new Error("الاتفاق مغلقة. التنفيذ بدأ.");
  const now = Date.now();
  if (data.action === "accept") {
    const lastBid = job.bids?.[job.bids.length - 1];
    if (lastBid?.by === "customer" && lastBid.kind === "counter") {
      throw new Error("بانتظار رد الكابتن على السعر الذي اقترحته.");
    }
    const amount = Math.round(Number(job.quote) || 0);
    if (amount < 1000) throw new Error("لا يوجد سعر لقبوله.");
    await writeJob(sql, { ...job, status: "accepted", stage: "ask", quote: amount, bids: [...(job.bids ?? []), { amount, by: "customer", at: now, kind: "agree" }] });
  } else if (data.action === "rebid") {
    const amount = Math.round(data.amount);
    if (amount < 1000) throw new Error("اكتب سعراً واضحاً.");
    await writeJob(sql, { ...job, status: "accepted", stage: "offer", quote: amount, bids: [...(job.bids ?? []), { amount, by: "customer", at: now, kind: "counter" }] });
  } else {
    const amount = Math.round(Number(job.quote) || 0);
    await writeJob(sql, { ...job, status: "accepted", stage: "offer", bids: [...(job.bids ?? []), { amount, by: "customer", at: now, kind: "reject" }] });
  }
  tell(job.phone, "customer", job.id);
  if (job.makerId) tell(job.makerId, "captain", job.id);
  return customerWatch(job.id, data.deviceKey);
}

export async function customerWatch(orderId: string, deviceKey: string, phone?: string): Promise<CustomerMatchView> {
  const who = await actor(deviceKey, phone);
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await tables(sql);
  await sweepPath(sql);
  const job = await readJob(sql, orderId);
  if (who.phone !== job.phone.replace(/\s/g, "") && who.role !== "owner") throw new Error("هذه العملية لصاحب الحساب فقط.");
  const state = await stateOf(sql, orderId);
  const place = customerPoint(job);
  const clock = await jobClock(sql, orderId);
  const mode = clock?.mode === "open" ? "open" as const : "instant" as const;
  const waveEnds = Number(clock?.expires_at ?? 0);
  const empty: CustomerMatchView = { orderId, phase: "idle", expiresAt: 0, captain: null, quote: job.quote, mode };
  if (!state || job.status === "done" || job.status === "cancelled" || job.status === "declined") return empty;
  const talk = job.status === "accepted" || job.status === "done" || ["offer", "ask", "go", "arrived", "pay", "work"].includes(job.stage);
  if (talk && state.captain_id) {
    const card = await captainCard(sql, state.captain_id, 0, true);
    if (place && card.lat != null && card.lng != null) card.km = kmBetween(place, { lat: card.lat, lng: card.lng });
    return { orderId, phase: "talk", expiresAt: 0, captain: card, quote: job.quote, mode, stage: job.stage, bids: job.bids ?? [] };
  }
  if (state.status === "matched" && state.captain_id) {
    const card = await captainCard(sql, state.captain_id, 0, false);
    if (place && card.lat != null && card.lng != null) card.km = kmBetween(place, { lat: card.lat, lng: card.lng });
    return { orderId, phase: "found", expiresAt: 0, captain: card, quote: job.quote, mode };
  }
  if (!on(state.missed) && state.status !== "matched" && job.status !== "accepted" && job.status !== "cancelled" && job.status !== "done" && job.status !== "declined") {
    const live = await sql<{ id: string }>`
      select id from match_offers where order_id = ${orderId} and status = 'pending' and expires_at > ${Date.now()} limit 1
    `;
    if (!live[0]) await fillWave(sql, job, skippedOf(state.skipped ?? "[]"));
  }
  const pending = await sql<OfferRow>`
    select id, order_id, captain_id, status, created_at, expires_at
    from match_offers where order_id = ${orderId} and status = 'pending' order by created_at desc limit 1
  `;
  if (pending[0] && Number(pending[0].expires_at) > Date.now()) {
    return { orderId, phase: mode === "open" ? "searching" : "offered", expiresAt: waveEnds || Number(pending[0].expires_at), captain: null, quote: job.quote, mode };
  }
  if (state.missed) return { orderId, phase: "miss", expiresAt: waveEnds, captain: null, quote: job.quote, mode };
  return { orderId, phase: "searching", expiresAt: waveEnds, captain: null, quote: job.quote, mode };
}

type RosterSummary = {
  captains: number;
  customers: number;
  ready: number;
  trades: { id: string; n: number; ready: number; names: string[] }[];
  cities: { id: string; n: number; ready: number }[];
};
let rosterCache: { at: number; data: RosterSummary } | null = null;
let rosterInflight: Promise<RosterSummary> | null = null;

export async function rosterPulse(): Promise<RosterSummary> {
  const now = Date.now();
  if (rosterCache && now - rosterCache.at < 15_000) return rosterCache.data;
  if (rosterInflight) return rosterInflight;
  rosterInflight = (async () => {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await tables(sql);
    const captains = await sql<{ trade_id: string; city_id: string; phone: string; name: string; dossier: string; age: number | null }>`
      select d.phone,
             coalesce(d.name, '') as name,
             coalesce(nullif(m.trade_id, ''), nullif(cs.craft_id, ''), '') as trade_id,
             coalesce(m.city_id, '') as city_id,
             m.age as age,
             coalesce(d.address, '') as dossier
      from desk_codes d
      left join members m on m.phone = d.phone and m.trashed_at is null
      left join captain_settings cs on cs.captain_id = d.phone
      where d.purpose = 'captain'
        and coalesce(d.approved_at, 0) > 0
        and (coalesce(d.rejected_at, 0) <= 0 or coalesce(d.approved_at, 0) >= coalesce(d.rejected_at, 0))
    `.catch(() => []);
    const customers = await sql<{ n: number }>`
      select count(*)::int as n from members where coalesce(role, 'customer') <> 'captain' and trashed_at is null
    `.catch(() => [{ n: 0 }]);
    const { readCaptainFacts } = await import("@/lib/captain-form");
    const { TRADES, CITIES } = await import("@/data/catalog");
    const trades = new Map<string, { n: number; ready: number; names: string[] }>();
    const cities = new Map<string, { n: number; ready: number }>();
    let ready = 0;
    for (const row of captains) {
      const phone = String(row.phone ?? "").replace(/\s/g, "");
      if (!/^07\d{9}$/.test(phone)) continue;
      const facts = readCaptainFacts(row.dossier || "", TRADES, CITIES, { tradeId: row.trade_id, cityId: row.city_id, age: row.age });
      if (!tradeById(facts.tradeId)) continue;
      const id = facts.tradeId;
      const slot = trades.get(id) ?? { n: 0, ready: 0, names: [] };
      slot.n += 1;
      slot.ready += 1;
      const name = String(row.name ?? "").replace(/\s+/g, " ").trim();
      if (name && slot.names.length < 8) slot.names.push(name);
      const city = cities.get(facts.cityId) ?? { n: 0, ready: 0 };
      city.n += 1;
      city.ready += 1;
      ready += 1;
      trades.set(id, slot);
      cities.set(facts.cityId, city);
    }
    const data: RosterSummary = {
      captains: ready,
      customers: Number(customers[0]?.n ?? 0),
      ready,
      trades: [...trades.entries()].map(([id, slot]) => ({ id, n: slot.n, ready: slot.ready, names: slot.names })),
      cities: [...cities.entries()].map(([id, slot]) => ({ id, n: slot.n, ready: slot.ready })),
    };
    rosterCache = { at: Date.now(), data };
    return data;
  })().finally(() => {
    rosterInflight = null;
  });
  return rosterInflight;
}

async function missedOpenOffers(
  sql: Sql,
  phone: string,
  settings: { last_lat: number | null; last_lng: number | null } | undefined,
): Promise<MatchOfferCard[]> {
  const now = Date.now();
  const rows = await sql<{ id: string; order_id: string; expires_at: number | null }>`
    select o.id, o.order_id, j.expires_at
    from match_offers o
    join live_jobs j on j.id = o.order_id
    where o.captain_id = ${phone}
      and o.status = 'expired'
      and coalesce(j.accepted_captain, '') = ''
      and j.mode = 'open'
      and j.expires_at > ${now}
      and j.status not in ('cancelled', 'done', 'declined', 'accepted', 'matched')
      and not exists (
        select 1 from match_offers o2
        where o2.order_id = o.order_id
          and o2.captain_id = ${phone}
          and o2.status in ('rejected', 'pending', 'accepted', 'confirmed', 'closed')
      )
    order by o.created_at desc
    limit ${CAPTAIN_SLOTS * 3}
  `.catch(() => []);
  const offers: MatchOfferCard[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (offers.length >= CAPTAIN_SLOTS || seen.has(row.order_id)) continue;
    seen.add(row.order_id);
    const job = await readJob(sql, row.order_id).catch(() => null);
    if (!job) continue;
    const place = customerPoint(job);
    const km = place && settings?.last_lat != null && settings?.last_lng != null
      ? kmBetween(place, { lat: Number(settings.last_lat), lng: Number(settings.last_lng) })
      : 0;
    offers.push({
      id: row.id,
      orderId: job.id,
      expiresAt: Number(row.expires_at ?? 0),
      firstName: firstName(job.customerName),
      tradeName: tradeById(job.tradeId)?.name ?? "حرفة",
      note: job.note,
      area: job.area,
      km,
      phone: "",
      fullName: "",
      lat: null,
      lng: null,
      revealed: false,
      mode: "open",
      quote: job.quote ?? null,
      bids: job.bids ?? [],
    });
  }
  return offers;
}

export async function captainWatch(deviceKey: string): Promise<CaptainMatchView> {
  const who = await actor(deviceKey);
  if (who.role !== "captain" && who.role !== "owner") throw new Error("هذه العملية للكابتن فقط.");
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await tables(sql);
  await sweepPath(sql);
  const settings = await sql<Settings>`
    select captain_id, radar_enabled, smart_alerts_enabled, last_lat, last_lng, last_seen_at, craft_id, is_visible
    from captain_settings where captain_id = ${who.phone} limit 1
  `;
  const block = await sql<{ blocked_until: number | null }>`select blocked_until from captain_rejections where captain_id = ${who.phone} limit 1`;
  const base: CaptainMatchView = {
    radarEnabled: on(settings[0]?.radar_enabled),
    smartAlertsEnabled: on(settings[0]?.smart_alerts_enabled),
    isVisible: on(settings[0]?.is_visible),
    blockedUntil: Number(block[0]?.blocked_until ?? 0),
    phase: settings[0]?.radar_enabled ? "searching" : "off",
    offer: null,
    offers: [],
    openOffers: [],
  };
  if (base.blockedUntil > Date.now()) return { ...base, phase: "blocked" };
  const pending = await sql<OfferRow>`
    select id, order_id, captain_id, status, created_at, expires_at
    from match_offers
    where captain_id = ${who.phone} and status = 'pending' and expires_at > ${Date.now()}
    order by created_at asc
  `;
  const instantOffers: MatchOfferCard[] = [];
  const pendingOpenOffers: MatchOfferCard[] = [];
  if (pending.length) {
    for (const row of pending) {
      const job = await readJob(sql, row.order_id).catch(() => null);
      if (!job || job.status === "cancelled" || job.status === "done" || job.status === "declined") continue;
      const clock = await jobClock(sql, job.id);
      const isOpen = clock?.mode === "open";
      const place = customerPoint(job);
      const km = place && settings[0]?.last_lat != null && settings[0]?.last_lng != null
        ? kmBetween(place, { lat: Number(settings[0].last_lat), lng: Number(settings[0].last_lng) })
        : 0;
      const card: MatchOfferCard = {
        id: row.id,
        orderId: job.id,
        expiresAt: Number(row.expires_at),
        firstName: firstName(job.customerName),
        tradeName: tradeById(job.tradeId)?.name ?? "حرفة",
        note: job.note,
        area: job.area,
        km,
        phone: "",
        fullName: "",
        lat: null,
        lng: null,
        revealed: false,
        mode: isOpen ? "open" : "instant",
        quote: job.quote ?? null,
      };
      if (isOpen) {
        pendingOpenOffers.push(card);
      } else {
        instantOffers.push(card);
      }
      void pushOffer(sql, {
        offerId: row.id,
        orderId: job.id,
        captainId: who.phone,
        now: Date.now(),
        open: isOpen,
      }).catch(() => undefined);
    }
  }
  const missed = await missedOpenOffers(sql, who.phone, settings[0]);
  const openOffers: MatchOfferCard[] = [];
  const seenOpen = new Set<string>();
  for (const row of [...pendingOpenOffers.reverse(), ...missed]) {
    if (openOffers.length >= CAPTAIN_SLOTS || seenOpen.has(row.orderId)) continue;
    seenOpen.add(row.orderId);
    openOffers.push(row);
  }
  if (instantOffers.length) {
    instantOffers.sort((a, b) => a.km - b.km);
    return { ...base, phase: "offer", offer: instantOffers[0], offers: instantOffers, openOffers };
  }
  const waiting = await sql<{ order_id: string; updated_at: number }>`
    select order_id, updated_at from match_state
    where captain_id = ${who.phone} and status = 'matched'
    order by updated_at desc limit 1
  `;
  if (waiting[0]) {
    const job = await readJob(sql, waiting[0].order_id).catch(() => null);
    const agreedAt = Number(waiting[0].updated_at || 0);
    const stage = job && (job.stage === "confirm" || job.stage === "offer" || job.stage === "ask" || job.stage === "fee" || job.stage === "go" || job.stage === "arrived" || job.stage === "pay" || job.stage === "work")
      ? job.stage
      : "ask";
    const preTrip = stage === "confirm" || stage === "offer" || stage === "ask" || stage === "fee";
    if (job && preTrip && agreedAt > 0 && Date.now() - agreedAt > MATCH_OPEN_MS) {
      const { markFree } = await import("@/lib/captain-duty.server");
      await markFree(sql, who.phone, job.id);
      await sql`update match_state set status = 'closed', updated_at = ${Date.now()} where order_id = ${job.id}`;
    } else if (job && (job.status === "matched" || job.status === "accepted")) {
      const place = customerPoint(job);
      const km = place && settings[0]?.last_lat != null && settings[0]?.last_lng != null
        ? kmBetween(place, { lat: Number(settings[0].last_lat), lng: Number(settings[0].last_lng) })
        : 0;
      return {
        ...base,
        phase: "waiting",
        offer: {
          id: "",
          orderId: job.id,
          expiresAt: agreedAt > 0 ? agreedAt + MATCH_OPEN_MS : 0,
          firstName: firstName(job.customerName),
          tradeName: tradeById(job.tradeId)?.name ?? "حرفة",
          note: job.note,
          area: job.area,
          km,
          phone: job.phone,
          fullName: job.customerName,
          lat: job.lat,
          lng: job.lng,
          revealed: true,
          mode: "open",
          quote: job.quote ?? null,
          stage,
          agreedAt,
          bids: job.bids ?? [],
        },
        offers: [],
        openOffers,
      };
    }
  }
  return { ...base, openOffers };
}
