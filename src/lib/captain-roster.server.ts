import { createHash } from "node:crypto";
import { CITIES, TRADES, sameTrade, tradeById } from "@/data/catalog";
import {
  buildActiveCaptains,
  toPublicCaptain,
  type PublicCaptain,
  type RosterDeskRow,
  type RosterMemberRow,
  type RosterRankRow,
  type RosterSettingsRow,
} from "@/lib/captain-roster";
import type { Sql } from "@/lib/db";

const tradeCaptainsCache = new Map<string, { at: number; data: PublicCaptain[] }>();

export function clearTradeCaptainsCache() {
  tradeCaptainsCache.clear();
}

export function opaqueCaptainId(phone: string) {
  return `cap_${createHash("sha256").update(`harfaa-public-cap:${phone}`).digest("hex").slice(0, 12)}`;
}

export async function loadActiveCaptains(sql: Sql, options?: { includeStats?: boolean }) {
  const { deskReady, settleCaptainForms } = await import("@/lib/access.server");
  await deskReady(sql).catch(() => undefined);
  await settleCaptainForms(sql).catch(() => undefined);

  const [members, desk, settings, bans, ranks, doneRows] = await Promise.all([
    sql<RosterMemberRow>`
      select phone, name, role, trade_id, city_id, address, age, trashed_at
      from members
      where role in ('captain', 'owner') or trashed_at is not null
    `.catch(() => []),
    sql<RosterDeskRow>`
      select phone, name, coalesce(address, '') as address, approved_at, rejected_at
      from desk_codes
      where purpose = 'captain'
    `.catch(() => []),
    sql<RosterSettingsRow>`
      select captain_id, radar_enabled, smart_alerts_enabled, availability, active_order_id,
             craft_id, last_lat, last_lng, last_seen_at, last_accuracy, is_visible
      from captain_settings
    `.catch(() => []),
    sql<{ phone: string }>`select phone from user_bans`.catch(() => []),
    options?.includeStats
      ? sql<RosterRankRow>`select phone, score, reviews from captain_rank`.catch(() => [])
      : Promise.resolve([] as RosterRankRow[]),
    options?.includeStats
      ? sql<{ phone: string; n: number }>`
          select accepted_captain as phone, count(*)::int as n
          from live_jobs
          where status = 'done' and coalesce(accepted_captain, '') <> ''
          group by accepted_captain
        `.catch(() => [])
      : Promise.resolve([] as { phone: string; n: number }[]),
  ]);

  const doneJobs = new Map<string, number>();
  for (const row of doneRows) {
    const phone = String(row.phone ?? "").replace(/\s/g, "");
    if (phone) doneJobs.set(phone, Number(row.n ?? 0));
  }

  return buildActiveCaptains({
    members,
    desk,
    settings,
    ranks,
    doneJobs,
    bannedPhones: new Set(bans.map((row) => String(row.phone ?? "").replace(/\s/g, ""))),
    trades: TRADES,
    cities: CITIES,
  });
}

export async function listTradeCaptains(rawTradeId: string): Promise<PublicCaptain[]> {
  const trade = tradeById(rawTradeId) ?? TRADES.find((item) => item.name === rawTradeId);
  if (!trade) return [];
  const now = Date.now();
  const cached = tradeCaptainsCache.get(trade.id);
  if (cached && now - cached.at < 10_000) return cached.data;

  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const active = await loadActiveCaptains(sql, { includeStats: true });
  const list = active
    .filter((captain) => sameTrade(captain.tradeId, trade.id))
    .map((captain) => toPublicCaptain(captain, opaqueCaptainId(captain.phone)))
    .sort((a, b) => {
      if (a.available !== b.available) return a.available ? -1 : 1;
      if (a.rating !== b.rating) return b.rating - a.rating;
      if (a.jobs !== b.jobs) return b.jobs - a.jobs;
      return a.name.localeCompare(b.name, "ar");
    });

  if (tradeCaptainsCache.size > 120) tradeCaptainsCache.clear();
  tradeCaptainsCache.set(trade.id, { at: Date.now(), data: list });
  return list;
}
