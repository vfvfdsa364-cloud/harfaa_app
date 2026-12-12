import { createServerFn } from "@tanstack/react-start";
import { withoutOldTrip } from "@/lib/trip-keep";
import { cleanBids, type PriceBid } from "@/lib/deal";
import { asDinar, billUnit, meterDue } from "@/lib/format";
import { stampLife } from "@/lib/order-life";
import { canFinishStage } from "@/lib/finish-stage";
import { distanceFareTrade } from "@/lib/order-status";
import { TRADES } from "@/data/catalog";

export type LiveJob = {
  id: string;
  tradeId: string;
  cityId: string;
  phone: string;
  customerName: string;
  area: string;
  when: string;
  note: string;
  makerId: string | null;
  makerName: string | null;
  urgent: boolean;
  pinned?: boolean;
  receiverName?: string;
  receiverPhone?: string;
  lat: number | null;
  lng: number | null;
  deviceLat?: number | null;
  deviceLng?: number | null;
  captainLat?: number | null;
  captainLng?: number | null;
  touch?: "customer" | "captain";
  deviceKey?: string | undefined;
  status: string;
  stage: string;
  quote: number | null;
  hardship?: boolean;
  offer?: number;
  failReason: string;
  rating: number | null;
  guestRating?: number | null;
  prize?: number | null;
  feeRef?: string;
  paidOnline?: boolean;
  paidOnlineAmount?: number;
  paidOnlineNet?: number;
  paidOnlineFee?: number;
  paidOnlineAt?: number;
  entry?: boolean;
  workAt?: number | null;
  pausedAt?: number | null;
  pausedMs?: number;
  earned?: number | null;
  byTime?: boolean;
  closing?: boolean;
  customerEnd?: boolean;
  disputeBy?: "customer" | "captain";
  disputeReason?: string;
  disputeState?: "" | "open" | "agreed" | "admin";
  cue?: string;
  bids?: PriceBid[];
  rig?: string;
  meet?: "captain" | "shop";
  life?: string;
  finishedAt?: number | null;
  finishedBy?: string;
  confirmedAt?: number | null;
  confirmedBy?: string;
  ownerPhone?: string;
  createdAt: number;
  updatedAt: number;
};

function clip(value: unknown, max: number) {
  return String(value ?? "").trim().slice(0, max);
}

const hits = new Map<string, { n: number; at: number }>();

function allow(key: string, limit = 40) {
  const now = Date.now();
  const row = hits.get(key);
  if (!row || now - row.at > 60_000) {
    hits.set(key, { n: 1, at: now });
    return true;
  }
  if (row.n >= limit) return false;
  row.n += 1;
  return true;
}

function plain(value: unknown, max: number) {
  return clip(value, max).replace(/[<>]/g, "");
}

const STATUSES = new Set(["new", "matched", "accepted", "arrived", "working", "declined", "done", "cancelled"]);
const STAGES = new Set(["confirm", "offer", "ask", "fee", "go", "arrived", "pay", "work"]);

function asLive(input: unknown): LiveJob {
  if (!input || typeof input !== "object") throw new Error("طلب غير صالح");
  const row = input as LiveJob;
  const id = clip(row.id, 40);
  const tradeId = clip(row.tradeId, 40);
  const rawPhone = clip(row.phone, 16).replace(/\s/g, "");
  if (!/^r[a-z0-9]{4,24}$/i.test(id)) throw new Error("طلب غير صالح");
  if (!/^[a-z0-9-]{2,40}$/i.test(tradeId)) throw new Error("حرفة غير صالحة");
  const status = STATUSES.has(row.status) ? row.status : "new";
  const phoneOk = /^07\d{9}$/.test(rawPhone);
  if (!phoneOk && status !== "done" && status !== "cancelled") throw new Error("رقم غير صالح");
  const touch = row.touch === "captain" ? "captain" : row.touch === "customer" ? "customer" : "job";
  const who = touch === "captain" ? clip(row.makerId, 16) || id : phoneOk ? rawPhone : id;
  if (!allow(`push:${touch}:${who}`, 120)) throw new Error("محاولات كثيرة. استنى دقيقة.");
  const phone = phoneOk && status !== "done" ? rawPhone : status === "done" ? "" : rawPhone;
  const ownerRaw = clip(row.ownerPhone, 16).replace(/\s/g, "");
  const ownerPhone = /^07\d{9}$/.test(ownerRaw) ? ownerRaw : phoneOk ? rawPhone : "";
  const stage = STAGES.has(row.stage) ? row.stage : "confirm";
  const quote = row.quote == null ? null : asDinar(row.quote);
  const rating = row.rating == null ? null : Math.min(5, Math.max(1, Math.round(Number(row.rating) || 0)));
  return {
    id,
    tradeId,
    cityId: clip(row.cityId, 40),
    phone,
    ownerPhone,
    customerName: status === "done" ? "" : plain(row.customerName, 80),
    makerName: plain(row.makerName, 80) || null,
    makerId: /^07\d{9}$/.test(clip(row.makerId, 16)) ? clip(row.makerId, 16) : null,
    area: status === "done" ? "" : plain(row.area, 80),
    when: plain(row.when, 20),
    note: status === "done" ? "" : plain(row.note, 500),
    failReason: plain(row.failReason, 300),
    status,
    stage,
    quote,
    hardship: Boolean(row.hardship),
    offer: Math.min(50, Math.max(0, Math.round(Number(row.offer) || 0))),
    rating,
    guestRating: row.guestRating == null ? null : Math.min(5, Math.max(1, Math.round(Number(row.guestRating) || 0))),
    prize: row.prize == null ? null : Math.min(20000, Math.max(0, Math.round(Number(row.prize) || 0))),
    feeRef: plain(row.feeRef, 40),
    paidOnline: undefined,
    paidOnlineAmount: undefined,
    paidOnlineNet: undefined,
    paidOnlineFee: undefined,
    paidOnlineAt: undefined,
    entry: Boolean(row.entry),
    workAt: typeof row.workAt === "number" && Number.isFinite(row.workAt) ? row.workAt : null,
    pausedAt: typeof row.pausedAt === "number" && Number.isFinite(row.pausedAt) ? row.pausedAt : null,
    pausedMs: Math.max(0, Math.round(Number(row.pausedMs) || 0)),
    earned: row.earned == null ? null : Math.min(50_000_000, Math.max(0, Math.round(Number(row.earned) || 0))),
    byTime: row.byTime === true ? true : row.byTime === false ? false : undefined,
    closing: row.closing === true ? true : row.closing === false ? false : undefined,
    customerEnd: row.customerEnd === true ? true : row.customerEnd === false ? false : undefined,
    disputeBy: row.disputeBy === "customer" || row.disputeBy === "captain" ? row.disputeBy : undefined,
    disputeReason: row.disputeReason ? plain(row.disputeReason, 80) : undefined,
    disputeState: row.disputeState === "open" || row.disputeState === "agreed" || row.disputeState === "admin" ? row.disputeState : undefined,
    cue: plain(row.cue, 80),
    bids: cleanBids(row.bids),
    rig: plain(row.rig, 240),
    meet: row.meet === "captain" || row.meet === "shop" ? row.meet : undefined,
    life: typeof row.life === "string" ? row.life.slice(0, 32) : undefined,
    finishedAt: typeof row.finishedAt === "number" && Number.isFinite(row.finishedAt) ? row.finishedAt : null,
    finishedBy: /^07\d{9}$/.test(clip(row.finishedBy, 16)) ? clip(row.finishedBy, 16) : "",
    confirmedAt: typeof row.confirmedAt === "number" && Number.isFinite(row.confirmedAt) ? row.confirmedAt : null,
    confirmedBy: /^07\d{9}$/.test(clip(row.confirmedBy, 16)) ? clip(row.confirmedBy, 16) : "",
    urgent: Boolean(row.urgent),
    pinned: row.pinned === true,
    receiverName: plain(row.receiverName, 80),
    receiverPhone: /^07\d{9}$/.test(clip(row.receiverPhone, 16).replace(/\s/g, "")) ? clip(row.receiverPhone, 16).replace(/\s/g, "") : "",
    lat: status === "done" ? null : typeof row.lat === "number" && Number.isFinite(row.lat) ? row.lat : null,
    lng: status === "done" ? null : typeof row.lng === "number" && Number.isFinite(row.lng) ? row.lng : null,
    deviceLat: status === "done" ? null : typeof row.deviceLat === "number" && Number.isFinite(row.deviceLat) ? row.deviceLat : null,
    deviceLng: status === "done" ? null : typeof row.deviceLng === "number" && Number.isFinite(row.deviceLng) ? row.deviceLng : null,
    captainLat: typeof row.captainLat === "number" && Number.isFinite(row.captainLat) ? row.captainLat : null,
    captainLng: typeof row.captainLng === "number" && Number.isFinite(row.captainLng) ? row.captainLng : null,
    touch: row.touch === "captain" || row.touch === "customer" ? row.touch : undefined,
    createdAt: Number.isFinite(row.createdAt) ? row.createdAt : Date.now(),
    updatedAt: Number.isFinite(row.updatedAt) ? row.updatedAt : Date.now(),
  };
}

let schemaReady: Promise<void> | null = null;

async function ready(sql: Awaited<ReturnType<typeof import("@/lib/db").getSql>>) {
  if (!schemaReady) {
    schemaReady = sql`alter table live_jobs add column if not exists owner_phone text not null default ''`.then(
      () => undefined,
      (error) => {
        schemaReady = null;
        throw error;
      },
    );
  }
  await schemaReady;
}

const STAGE_RANK = ["confirm", "offer", "ask", "fee", "go", "arrived", "pay", "work"];

function computeAuthoritativeEarned(prev: LiveJob, quote: number | null, now = Date.now()) {
  if (prev.earned != null && Number.isFinite(Number(prev.earned)) && Number(prev.earned) > 0) {
    return Number(prev.earned);
  }
  const safeQuote = Math.max(0, Math.round(Number(quote ?? prev.quote) || 0));
  if (distanceFareTrade(prev.tradeId)) return safeQuote;
  if (!prev.workAt) return safeQuote;
  const rawUnit = TRADES.find((item) => item.id === prev.tradeId)?.unit ?? "";
  const unit = billUnit(rawUnit, prev.byTime);
  const pausedMs = Math.max(0, Math.round(Number(prev.pausedMs) || 0));
  return meterDue(safeQuote, unit, prev.workAt, prev.finishedAt || now, pausedMs, 0, prev.cityId).money;
}

export function mergeLive(prev: LiveJob, next: LiveJob): LiveJob {
  if (prev.status === "cancelled" || (prev.status === "done" && next.status !== "done")) return prev;
  const fromCaptain = next.touch === "captain";
  if (prev.status === "done") {
    // Completed jobs are immutable except single-write party ratings or opening an unstarted dispute
    const rating = prev.rating != null ? prev.rating : !fromCaptain ? next.rating ?? prev.rating : prev.rating;
    const guestRating = prev.guestRating != null ? prev.guestRating : fromCaptain ? next.guestRating ?? prev.guestRating ?? null : prev.guestRating ?? null;
    let disputeBy = prev.disputeBy;
    let disputeReason = prev.disputeReason;
    let disputeState = prev.disputeState;
    if (!prev.disputeState && next.disputeState === "open" && next.disputeReason) {
      disputeBy = fromCaptain ? "captain" : "customer";
      disputeReason = next.disputeReason;
      disputeState = "open";
    } else if (prev.disputeState === "open" && next.disputeState === "agreed") {
      const actorRole = fromCaptain ? "captain" : "customer";
      if (prev.disputeBy && prev.disputeBy !== actorRole) {
        disputeState = "agreed";
      }
    }
    return {
      ...prev,
      rating,
      guestRating,
      disputeBy,
      disputeReason,
      disputeState,
      updatedAt: Date.now(),
    };
  }
  const prevRank = STAGE_RANK.indexOf(prev.stage);
  const nextRank = STAGE_RANK.indexOf(next.stage);
  const stage = nextRank >= prevRank ? next.stage : prev.stage;
  const soft = prev.status === "searching" || prev.status === "offered";
  let status = next.status === "new" && prev.status !== "new" && !soft ? prev.status : next.status;
  if (status === "done") {
    const canEndAsRide = fromCaptain && distanceFareTrade(prev.tradeId) && prev.status === "accepted" && (canFinishStage(prev.stage) || Boolean(prev.workAt));
    const canEndFromCustomer = !fromCaptain && (prev.status === "accepted" || prev.status === "arrived" || prev.status === "working") && (canFinishStage(prev.stage) || Boolean(prev.workAt) || prev.life === "CAPTAIN_COMPLETED");
    const alreadyServerConfirmed = Boolean(prev.confirmedBy && prev.confirmedAt);
    if (!canEndAsRide && !canEndFromCustomer && !alreadyServerConfirmed) {
      status = prev.status;
    }
  }
  const closed = status === "done" || status === "cancelled";
  const locked = prevRank >= STAGE_RANK.indexOf("go") || prev.paidOnline === true;
  const authoritativeQuote = locked ? prev.quote : next.quote ?? prev.quote;
  const authoritativeEarned =
    status === "done"
      ? computeAuthoritativeEarned(prev, authoritativeQuote)
      : prev.earned ?? null;

  const rating = status === "done" && prev.rating == null && !fromCaptain ? next.rating ?? null : prev.rating ?? null;
  const guestRating = status === "done" && prev.guestRating == null && fromCaptain ? next.guestRating ?? null : prev.guestRating ?? null;

  let disputeBy = prev.disputeBy;
  let disputeReason = prev.disputeReason;
  let disputeState = prev.disputeState;
  if (prev.disputeState === "admin") {
    disputeState = "admin";
  } else if (!prev.disputeState && next.disputeState === "open" && next.disputeReason) {
    disputeBy = fromCaptain ? "captain" : "customer";
    disputeReason = next.disputeReason;
    disputeState = "open";
  } else if (prev.disputeState === "open" && next.disputeState === "agreed") {
    const actorRole = fromCaptain ? "captain" : "customer";
    if (prev.disputeBy && prev.disputeBy !== actorRole) disputeState = "agreed";
  }

  return stampLife(prev, {
    ...prev,
    ...next,
    stage,
    status,
    lat: closed ? null : fromCaptain ? prev.lat : next.lat ?? prev.lat,
    lng: closed ? null : fromCaptain ? prev.lng : next.lng ?? prev.lng,
    deviceLat: closed ? null : fromCaptain ? prev.deviceLat ?? null : next.deviceLat ?? prev.deviceLat ?? null,
    deviceLng: closed ? null : fromCaptain ? prev.deviceLng ?? null : next.deviceLng ?? prev.deviceLng ?? null,
    captainLat: fromCaptain ? next.captainLat ?? prev.captainLat : prev.captainLat ?? next.captainLat,
    captainLng: fromCaptain ? next.captainLng ?? prev.captainLng : prev.captainLng ?? next.captainLng,
    quote: authoritativeQuote,
    hardship: locked ? Boolean(prev.hardship) : next.touch === "captain" ? Boolean(next.hardship) : Boolean(prev.hardship || next.hardship),
    offer: next.touch === "captain" ? Math.min(50, Math.max(0, Math.round(Number(next.offer) || 0))) : prev.offer ?? 0,
    rating,
    guestRating,
    prize: prev.prize ?? null,
    feeRef: prev.paidOnline ? prev.feeRef || "" : next.feeRef || prev.feeRef || "",
    paidOnline: prev.paidOnline === true ? true : undefined,
    paidOnlineAmount: prev.paidOnlineAmount,
    paidOnlineNet: prev.paidOnlineNet,
    paidOnlineFee: prev.paidOnlineFee,
    paidOnlineAt: prev.paidOnlineAt,
    entry: Boolean(next.entry || prev.entry),
    workAt: prev.workAt ?? next.workAt ?? null,
    pausedAt: next.pausedAt ?? prev.pausedAt ?? null,
    pausedMs: Math.max(prev.pausedMs ?? 0, next.pausedMs ?? 0),
    earned: authoritativeEarned,
    byTime: prev.workAt ? prev.byTime : next.byTime ?? prev.byTime,
    closing: fromCaptain && !distanceFareTrade(prev.tradeId) ? prev.closing : next.closing ?? prev.closing,
    customerEnd: fromCaptain ? prev.customerEnd : next.customerEnd ?? prev.customerEnd,
    disputeBy,
    disputeReason,
    disputeState,
    cue: next.cue || prev.cue,
    bids: locked ? prev.bids : next.bids && next.bids.length > 0 ? next.bids : prev.bids,
    rig: next.rig || prev.rig || "",
    meet: next.meet === "captain" || next.meet === "shop" ? next.meet : prev.meet,
    phone: closed ? "" : prev.phone || next.phone,
    ownerPhone: closed ? prev.ownerPhone || next.ownerPhone || prev.phone || next.phone : prev.ownerPhone || next.ownerPhone,
    customerName: closed ? "" : next.customerName || prev.customerName,
    area: closed ? "" : next.area || prev.area,
    note: closed ? "" : next.note || prev.note,
    pinned: Boolean(prev.pinned || next.pinned),
    receiverName: closed ? "" : next.receiverName || prev.receiverName || "",
    receiverPhone: closed ? "" : next.receiverPhone || prev.receiverPhone || "",
    makerId: prev.makerId && prev.status !== "new" ? prev.makerId : next.makerId ?? prev.makerId,
    updatedAt: Date.now(),
  });
}

function involved(prev: LiveJob, next: LiveJob) {
  if (next.touch === "captain") {
    if (!next.makerId) return false;
    return !prev.makerId || prev.makerId === next.makerId || prev.status === "new";
  }
  return next.phone === prev.phone || next.phone === prev.ownerPhone || next.ownerPhone === prev.phone || next.ownerPhone === prev.ownerPhone;
}

function visibleJob(job: LiveJob, actorPhone: string, captain: boolean): LiveJob {
  const rest = { ...job };
  delete rest.deviceKey;
  delete (rest as LiveJob & { nationalId?: string }).nationalId;
  delete (rest as LiveJob & { national_id?: string }).national_id;
  if (!captain && rest.note) rest.note = rest.note.replace(/\d{12}/g, "************");
  const closed = job.status === "done" || job.status === "cancelled";
  if (closed) {
    return { ...rest, phone: "", ownerPhone: "", customerName: "", area: "", note: "", lat: null, lng: null, deviceLat: null, deviceLng: null };
  }
  if (!captain) return rest;
  const assigned = (job.makerId ?? "").replace(/\s/g, "") === actorPhone && job.status !== "new" && job.status !== "declined";
  if (assigned) return rest;
  return { ...rest, phone: "", ownerPhone: "" };
}

export const pushLiveJob = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const deviceKey = String((input as { deviceKey?: string } | null)?.deviceKey ?? "");
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(deviceKey)) throw new Error("تعذر تثبيت هذا الجهاز.");
    return Object.assign(asLive(input), { deviceKey });
  })
  .handler(async ({ data: packed }) => {
    const sentKey = packed.deviceKey ?? "";
    const data = { ...packed };
    delete (data as { deviceKey?: string }).deviceKey;
    const { openCustomer, openCaptain } = await import("@/lib/access.server");
    const actor =
      data.touch === "captain"
        ? await openCaptain(data.makerId || data.ownerPhone || data.phone, sentKey)
        : await openCustomer(data.phone || data.ownerPhone || "", sentKey);
    if (data.touch === "captain") {
      if (actor.role !== "captain" && actor.role !== "owner") throw new Error("هذه العملية للكابتن فقط.");
      data.makerId = actor.phone;
    } else {
      data.touch = "customer";
      data.phone = actor.phone;
      data.ownerPhone = actor.phone;
    }
    const party = actor.phone === data.phone || actor.phone === data.ownerPhone || actor.phone === data.makerId;
    if (!party) throw new Error("هذه العملية لصاحب الحساب فقط.");
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await ready(sql);
    void import("@/lib/storage-prune.server").then((m) => m.maybePruneStorage(sql)).catch(() => undefined);
    const prevRows = await sql<{ payload: string; accepted_captain?: string }>`
      select payload, accepted_captain from live_jobs where id = ${data.id} limit 1
    `.catch(() =>
      sql<{ payload: string }>`select payload from live_jobs where id = ${data.id} limit 1`,
    );
    const prev = prevRows[0]?.payload ? (JSON.parse(prevRows[0].payload) as LiveJob) : null;
    const acceptedCaptain = String((prevRows[0] as { accepted_captain?: string } | undefined)?.accepted_captain ?? "").replace(/\s/g, "");
    if (!prev && data.touch !== "captain") {
      const { accountHold } = await import("@/lib/access.server");
      if (actor.role !== "owner" && await accountHold(sql, actor.phone, "customer")) throw new Error("حسابك قيد المراجعة");
      const { assertOfficialNationalIdAllowedServer } = await import("@/lib/official-id-guard.server");
      if (actor.role !== "owner") await assertOfficialNationalIdAllowedServer(sql, actor.phone, actor.role);
    }
    if (prev && !involved(prev, data)) throw new Error("لا تملك هذا الطلب");
    if (actor.role === "captain" && data.status === "accepted" && prev?.status !== "accepted") {
      const { assertDeviceApproved } = await import("@/lib/device-bind.server");
      await assertDeviceApproved(actor.phone, sentKey);
      const wallet = await sql<{ balance: number }>`select balance from captain_wallet where phone = ${actor.phone}`;
      if (Number(wallet[0]?.balance ?? 0) <= 0) throw new Error("الحساب مقفل حتى تشحن الرصيد.");
    }
    const row = withoutOldTrip(
      prev
        ? mergeLive(prev, data)
        : {
            ...data,
            status: data.status === "done" ? "new" : data.status,
            earned: null,
            rating: null,
            guestRating: null,
            prize: null,
            updatedAt: Date.now(),
          },
    );
    row.updatedAt = Date.now();
    const { assertCanUse } = await import("@/lib/bans.server");
    await assertCanUse(sql, row.phone, row.ownerPhone ?? "");
    const { chargeJob } = await import("@/lib/wallet");
    const { withTransaction } = await import("@/lib/db");
    const prevMaker = String(prev?.makerId ?? "").replace(/\s/g, "");
    const rowMaker = String(row.makerId ?? "").replace(/\s/g, "");
    const verifiedCaptain = (actor.role === "captain" || actor.role === "owner") && actor.phone === rowMaker
      ? actor.phone
      : actor.phone && actor.phone === rowMaker
        ? actor.phone
        : acceptedCaptain && acceptedCaptain === rowMaker
          ? acceptedCaptain
          : prev && prev.makerId && prev.makerId === row.makerId && (prev.status === "accepted" || prev.status === "matched")
            ? prevMaker
            : prev && prevMaker && prevMaker === rowMaker && (prev.status === "accepted" || prev.status === "matched" || prev.status === "arrived" || prev.status === "working")
              ? prevMaker
              : "";
    await withTransaction(async (tx) => {
      if (row.status === "done" && prev?.status !== "done") {
        const { assertOrderCanCloseServer } = await import("@/lib/harfaa-dispute-guard.server");
        await assertOrderCanCloseServer(tx, row.id);
      }
      await chargeJob(tx, {
        id: row.id,
        phone: String(row.makerId ?? ""),
        tradeId: row.tradeId,
        quote: Number(row.quote ?? 0),
        stage: row.stage,
        status: row.status,
      }, prev?.stage ?? "", prev?.status ?? "", verifiedCaptain);
      let orderCode = "";
      try {
        const { assignOrderCode } = await import("@/lib/identity-dossier.server");
        const customerPhone = String(row.ownerPhone || row.phone || "").replace(/\s/g, "");
        const captainPhone = String(row.makerId ?? "").replace(/\s/g, "");
        orderCode = await assignOrderCode(tx, row.id, customerPhone, captainPhone, row.tradeId);
      } catch {
        orderCode = "";
      }
      const payload = { ...row } as LiveJob & Record<string, unknown>;
      delete payload.nationalId;
      delete payload.national_id;
      delete payload.deviceKey;
      if (orderCode) payload.orderCode = orderCode;
      await tx`
        insert into live_jobs (id, trade_id, city_id, phone, owner_phone, status, stage, quote, fail_reason, rating, payload, updated_at)
        values (
          ${row.id},
          ${row.tradeId},
          ${row.cityId},
          ${row.phone},
          ${row.ownerPhone ?? ""},
          ${row.status},
          ${row.stage},
          ${row.quote},
          ${row.failReason},
          ${row.rating},
          ${JSON.stringify(payload)},
          ${row.updatedAt}
        )
        on conflict (id) do update set
          phone = excluded.phone,
          owner_phone = case when excluded.owner_phone <> '' then excluded.owner_phone else live_jobs.owner_phone end,
          status = excluded.status,
          stage = excluded.stage,
          quote = excluded.quote,
          fail_reason = excluded.fail_reason,
          rating = excluded.rating,
          payload = excluded.payload,
          updated_at = excluded.updated_at
        where live_jobs.status <> 'cancelled' or excluded.status = 'cancelled'
      `;
    });
    const captain = String(row.makerId ?? "").replace(/\s/g, "");
    if (captain) {
      const { markBusy, markFree } = await import("@/lib/captain-duty.server");
      const onTrip = row.stage === "go" || row.stage === "arrived" || row.stage === "pay" || row.stage === "work";
      if (row.status === "done" || row.status === "cancelled" || row.status === "declined" || !onTrip) await markFree(sql, captain, row.id);
      else if (row.status === "accepted" || row.status === "matched") await markBusy(sql, captain, row.id);
    }
    if (row.status === "done" || row.status === "cancelled" || row.status === "declined") {
      try {
        await sql`update match_offers set status = 'expired' where order_id = ${row.id} and status in ('pending', 'accepted')`;
        await sql`update match_state set status = ${row.status}, missed = true, updated_at = ${Date.now()} where order_id = ${row.id}`;
      } catch {
        /* إغلاق البطاقة لا يوقف حفظ الطلب */
      }
    }
    if (row.status === "done" && row.rating != null && row.rating > 0 && captain && prev?.rating !== row.rating) {
      void syncCaptainRank(sql, captain, row.tradeId).catch(() => undefined);
    }
    const fresh = row.status === "new" && (!prev || prev.status !== "new");
    const changed = !prev || prev.status !== row.status || prev.stage !== row.stage || prev.quote !== row.quote || prev.entry !== row.entry || Boolean(prev.closing) !== Boolean(row.closing);
    if (fresh || changed) {
      void import("@/lib/push-dispatch.server").then(({ alertPhones }) => {
        const phones = row.touch === "captain" ? [row.phone, row.ownerPhone ?? ""] : [row.makerId ?? ""];
        return alertPhones(phones, {
          title: fresh ? "طلب جديد" : "تحديث من حرفة",
          body: fresh ? "وصلك طلب. افتح التطبيق للموافقة." : "صار تحديث على الطلب وهو الهاتف مقفل.",
          url: row.touch === "captain" ? "/requests" : "/captain/jobs",
        });
      }).catch(() => undefined);
    }
    const phoneMoved =
      row.touch !== "captain" &&
      (row.status === "new" || row.status === "searching" || row.status === "offered") &&
      (!prev || prev.deviceLat !== row.deviceLat || prev.deviceLng !== row.deviceLng);
    if (phoneMoved && row.deviceLat != null && row.deviceLng != null) {
      void import("@/lib/match-desk.server").then((mod) => mod.relinkByPhones(row.id)).catch(() => undefined);
    }
    return { ok: true as const };
  });

export const pulseLive = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as {
      id?: string;
      touch?: string;
      phone?: string;
      makerId?: string;
      lat?: number | null;
      lng?: number | null;
      captainLat?: number | null;
      captainLng?: number | null;
    };
    const id = clip(row.id, 40);
    if (!/^r[a-z0-9]{4,24}$/i.test(id)) throw new Error("طلب غير صالح");
    const touch = row.touch === "captain" ? "captain" : "customer";
    const phone = clip(row.phone, 16).replace(/\s/g, "");
    const makerId = clip(row.makerId, 16).replace(/\s/g, "");
    const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
    const who = touch === "captain" ? makerId || id : phone || id;
    if (!allow(`pulse:${touch}:${who}`, 90)) throw new Error("محاولات كثيرة. استنى دقيقة.");
    const deviceKey = String((row as { deviceKey?: string }).deviceKey ?? "");
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(deviceKey)) throw new Error("تعذر تثبيت هذا الجهاز.");
    return {
      id,
      touch,
      phone,
      makerId,
      deviceKey,
      lat: num(row.lat),
      lng: num(row.lng),
      captainLat: num(row.captainLat),
      captainLng: num(row.captainLng),
    };
  })
  .handler(async ({ data }) => {
    const { requireActor } = await import("@/lib/access.server");
    const actor = await requireActor(data.deviceKey, data.touch === "captain" ? data.makerId || undefined : data.phone || undefined);
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const prevRows = await sql<{ payload: string }>`select payload from live_jobs where id = ${data.id} limit 1`;
    const raw = prevRows[0]?.payload;
    if (!raw) return { ok: false as const };
    const prev = JSON.parse(raw) as LiveJob & Record<string, unknown>;
    delete prev.nationalId;
    delete prev.national_id;
    if (data.touch === "captain") {
      if (actor.role !== "captain" && actor.role !== "owner") throw new Error("هذه العملية للكابتن فقط.");
      const prevMaker = String(prev.makerId ?? "").replace(/\s/g, "");
      if (!prevMaker || prevMaker !== actor.phone) throw new Error("لا تملك هذا الطلب");
      prev.captainLat = data.captainLat;
      prev.captainLng = data.captainLng;
      prev.touch = "captain";
    } else {
      const prevPhone = String(prev.phone ?? "").replace(/\s/g, "");
      const prevOwner = String(prev.ownerPhone ?? "").replace(/\s/g, "");
      if (actor.phone !== prevPhone && actor.phone !== prevOwner) throw new Error("لا تملك هذا الطلب");
      if (data.lat != null) prev.lat = data.lat;
      if (data.lng != null) prev.lng = data.lng;
      prev.touch = "customer";
    }
    prev.updatedAt = Date.now();
    await sql`update live_jobs set payload = ${JSON.stringify(prev)}, updated_at = ${prev.updatedAt} where id = ${data.id} and status <> 'cancelled'`;
    return { ok: true as const };
  });

async function syncCaptainRank(sql: Awaited<ReturnType<typeof import("@/lib/db").getSql>>, phone: string, tradeId: string) {
  const rows = await sql<{ rating: number; payload: string }>`select rating, payload from live_jobs where rating > 0 limit 300`.catch(() => []);
  const scores: number[] = [];
  for (const row of rows) {
    const rating = Number(row.rating);
    if (!Number.isFinite(rating) || rating <= 0) continue;
    try {
      const job = JSON.parse(row.payload) as { makerId?: string };
      if (String(job.makerId ?? "").replace(/\s/g, "") === phone) scores.push(Math.min(5, rating));
    } catch {
      /* صف تالف لا يدخل التقييم */
    }
  }
  if (scores.length === 0) return { ok: true as const, score: 0, reviews: 0 };
  const reviews = scores.length;
  const score = Math.round((scores.reduce((sum, item) => sum + item, 0) / reviews) * 10) / 10;
  await sql`
    insert into captain_rank (phone, trade_id, score, reviews)
    values (${phone}, ${tradeId}, ${score}, ${reviews})
    on conflict (phone) do update set
      trade_id = excluded.trade_id,
      score = excluded.score,
      reviews = excluded.reviews
  `;
  return { ok: true as const, score, reviews };
}

export const saveCaptainScore = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; tradeId?: string; deviceKey?: string };
    const phone = String(row.phone ?? "").replace(/\s/g, "");
    if (!/^07\d{9}$/.test(phone)) throw new Error("رقم غير صالح");
    const deviceKey = String(row.deviceKey ?? "");
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(deviceKey)) throw new Error("تعذر تثبيت هذا الجهاز.");
    return { phone, tradeId: String(row.tradeId ?? "").slice(0, 40), deviceKey };
  })
  .handler(async ({ data }) => {
    const { requireActor } = await import("@/lib/access.server");
    const actor = await requireActor(data.deviceKey, data.phone);
    if (actor.role !== "captain" && actor.role !== "owner") throw new Error("هذه العملية للكابتن فقط.");
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    return syncCaptainRank(sql, data.phone, data.tradeId);
  });

export const pullLiveJobs = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; tradeId?: string; cityId?: string; wide?: boolean; captainPhone?: string; since?: number };
    const phone = String(row.phone ?? "").replace(/\s/g, "").slice(0, 16);
    const tradeId = String(row.tradeId ?? "").slice(0, 40);
    const cityId = String(row.cityId ?? "").slice(0, 40);
    const captainPhone = String(row.captainPhone ?? "").replace(/\s/g, "").slice(0, 16);
    const wide = row.wide === true ? "1" : "";
    const since = Math.max(0, Math.min(Date.now() + 60_000, Math.round(Number(row.since) || 0)));
    if (!allow(`pull:${phone || captainPhone || tradeId || "x"}`, 300)) throw new Error("محاولات كثيرة. استنى دقيقة.");
    const deviceKey = String((row as { deviceKey?: string }).deviceKey ?? "");
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(deviceKey)) throw new Error("تعذر تثبيت هذا الجهاز.");
    return { phone, tradeId, cityId, wide, captainPhone, since, deviceKey };
  })
  .handler(async ({ data }) => {
    const { openCustomer, openCaptain } = await import("@/lib/access.server");
    const actor = data.captainPhone
      ? await openCaptain(data.captainPhone, data.deviceKey)
      : await openCustomer(data.phone, data.deviceKey);
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await ready(sql);
    let phone = data.phone;
    let tradeId = data.tradeId;
    let wide = data.wide;
    const askedCaptain = Boolean(data.captainPhone && data.captainPhone === actor.phone);
    const captain = actor.role === "captain" || actor.role === "owner" || askedCaptain;
    if (captain) {
      if (data.captainPhone && data.captainPhone !== actor.phone && actor.role !== "owner") throw new Error("هذه العملية لصاحب الحساب فقط.");
      const member = await sql<{ trade_id: string }>`select trade_id from members where phone = ${actor.phone} limit 1`.catch(() => []);
      tradeId = data.tradeId || member[0]?.trade_id || tradeId;
      phone = "";
      if (askedCaptain) wide = "1";
    } else {
      if (data.phone && data.phone !== actor.phone) throw new Error("هذه العملية لصاحب الحساب فقط.");
      phone = actor.phone;
      tradeId = "";
      wide = "";
    }
    const { assertCanUse, getBannedMap } = await import("@/lib/bans.server");
    await assertCanUse(sql, phone, captain ? actor.phone : "");
    const banned = await getBannedMap(sql);
    const { livePullSql } = await import("@/lib/live-pull");
    const pullQuery = livePullSql(
      { phone, tradeId, cityId: data.cityId, wide, since: data.since },
      Date.now() - 36 * 60 * 60 * 1000,
    );
    const rows = pullQuery ? await sql.query<{ payload: string }>(pullQuery.text, pullQuery.params) : [];
    const jobs = [];
    for (const row of rows) {
      const parsed = JSON.parse(row.payload) as LiveJob & Record<string, unknown>;
      delete parsed.nationalId;
      delete parsed.national_id;
      const job = withoutOldTrip(parsed);
      const phone = job.phone.replace(/\s/g, "");
      const owner = (job.ownerPhone ?? "").replace(/\s/g, "");
      if ((phone && banned.has(phone)) || (owner && banned.has(owner))) continue;
      if (job.lat == null && job.lng == null && job.captainLat == null && job.captainLng == null) {
        const raw = JSON.parse(row.payload) as LiveJob;
        if (raw.lat != null || raw.lng != null || raw.captainLat != null || raw.captainLng != null) {
          void sql`update live_jobs set payload = ${JSON.stringify(job)} where id = ${job.id}`.catch(() => undefined);
        }
      }
      jobs.push(visibleJob(job, actor.phone, captain));
    }
    return jobs;
  });
