import { deskAccountState } from "./captain-duty.ts";
import { readCaptainFacts } from "./captain-form.ts";

export type RosterTradeInput = {
  id: string;
  name: string;
  base: number;
};

export type RosterCityInput = {
  id: string;
  name: string;
  areas: string[];
};

export type RosterMemberRow = {
  phone: string;
  name: string;
  role: string;
  trade_id: string;
  city_id: string;
  address: string;
  age: number | null;
  trashed_at?: number | null;
};

export type RosterDeskRow = {
  phone: string;
  name: string;
  address: string;
  approved_at: number | null;
  rejected_at: number | null;
};

export type RosterSettingsRow = {
  captain_id: string;
  radar_enabled: boolean;
  smart_alerts_enabled?: boolean;
  availability?: string | null;
  active_order_id?: string | null;
  craft_id: string;
  last_lat?: number | null;
  last_lng?: number | null;
  last_seen_at?: number | null;
  last_accuracy?: number | null;
  is_visible?: boolean;
};

export type RosterRankRow = {
  phone: string;
  score: number;
  reviews: number;
};

export type ActiveCaptain = {
  phone: string;
  name: string;
  tradeId: string;
  cityId: string;
  area: string;
  years: number;
  rating: number;
  reviews: number;
  jobs: number;
  price: number;
  available: boolean;
  busy: boolean;
  radarEnabled: boolean;
  smartAlertsEnabled: boolean;
  isVisible: boolean;
  activeOrderId: string;
  lastLat: number | null;
  lastLng: number | null;
  lastSeenAt: number | null;
  lastAccuracy: number | null;
  dossier: string;
};

export type PublicCaptain = {
  id: string;
  name: string;
  tradeId: string;
  cityId: string;
  area: string;
  years: number;
  rating: number;
  reviews: number;
  jobs: number;
  price: number;
  available: boolean;
  busy: boolean;
  verified: boolean;
};

export type RosterSummary = {
  captains: number;
  customers: number;
  ready: number;
  trades: { id: string; n: number; ready: number; names: string[] }[];
  cities: { id: string; n: number; ready: number }[];
};

function cleanPhone(raw: unknown) {
  return String(raw ?? "").replace(/\s/g, "");
}

function flagOn(value: unknown) {
  return value === true || value === "t" || value === "true" || value === 1;
}

function normLabel(value: string) {
  return value
    .replace(/\s+/g, " ")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .trim();
}

function resolveTradeId(raw: string | undefined, trades: RosterTradeInput[]) {
  const clean = String(raw ?? "").trim();
  if (!clean) return "";
  const exact = trades.find((t) => t.id === clean || t.name === clean);
  if (exact) return exact.id;
  const normalized = normLabel(clean);
  return trades.find((t) => normLabel(t.name) === normalized)?.id ?? "";
}

function sanitizeDisplayName(raw: string) {
  const cleaned = raw
    .replace(/\b07\d{9}\b/g, "")
    .replace(/\+?964\d{9,10}/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return cleaned || "كابتن حرفة";
}

function extractSafeArea(text: string, city: RosterCityInput | undefined) {
  if (!city) return "بغداد";
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  if (clean) {
    const matched = [...city.areas]
      .filter((area) => area && clean.includes(area))
      .sort((a, b) => b.length - a.length)[0];
    if (matched) return matched;
  }
  return city.name;
}

function extractYears(text: string) {
  const match = String(text ?? "").match(/خبرة\s+(\d{1,2})\s*(?:سنة|سنوات|عام)?/);
  if (!match) return 0;
  const years = Number(match[1]);
  return Number.isFinite(years) && years >= 0 && years <= 50 ? Math.round(years) : 0;
}

/**
 * Unifies approved/active captains across members, desk_codes, and captain_settings
 * using the exact same approval state rules as captain-duty (`deskAccountState`).
 */
export function buildActiveCaptains(input: {
  members: RosterMemberRow[];
  desk: RosterDeskRow[];
  settings: RosterSettingsRow[];
  ranks?: RosterRankRow[];
  doneJobs?: Map<string, number>;
  bannedPhones?: Set<string>;
  trades: RosterTradeInput[];
  cities: RosterCityInput[];
}): ActiveCaptain[] {
  const tradeMap = new Map(input.trades.map((t) => [t.id, t]));
  const cityMap = new Map(input.cities.map((c) => [c.id, c]));
  const banned = new Set<string>();
  for (const phone of input.bannedPhones ?? []) {
    const clean = cleanPhone(phone);
    if (clean) banned.add(clean);
  }

  const trashed = new Set<string>();
  const activeMembers = new Map<string, RosterMemberRow>();
  for (const row of input.members) {
    const phone = cleanPhone(row.phone);
    if (!/^07\d{9}$/.test(phone)) continue;
    if (row.trashed_at != null && Number(row.trashed_at) > 0) {
      trashed.add(phone);
      continue;
    }
    activeMembers.set(phone, row);
  }

  const deskByPhone = new Map<string, RosterDeskRow>();
  for (const row of input.desk) {
    const phone = cleanPhone(row.phone);
    if (!/^07\d{9}$/.test(phone)) continue;
    const prev = deskByPhone.get(phone);
    if (!prev) {
      deskByPhone.set(phone, row);
      continue;
    }
    const prevScore = Math.max(Number(prev.approved_at ?? 0), Number(prev.rejected_at ?? 0));
    const nextScore = Math.max(Number(row.approved_at ?? 0), Number(row.rejected_at ?? 0));
    if (nextScore >= prevScore) deskByPhone.set(phone, row);
  }

  const settingsByPhone = new Map<string, RosterSettingsRow>();
  for (const row of input.settings) {
    const phone = cleanPhone(row.captain_id);
    if (!/^07\d{9}$/.test(phone)) continue;
    settingsByPhone.set(phone, row);
  }

  const rankByPhone = new Map<string, RosterRankRow>();
  for (const row of input.ranks ?? []) {
    const phone = cleanPhone(row.phone);
    if (!/^07\d{9}$/.test(phone)) continue;
    rankByPhone.set(phone, row);
  }

  const candidatePhones = new Set<string>();
  for (const [phone, member] of activeMembers) {
    if (member.role === "captain" || member.role === "owner") {
      candidatePhones.add(phone);
    }
  }
  for (const [phone, row] of deskByPhone) {
    if (Number(row.approved_at ?? 0) > 0) {
      candidatePhones.add(phone);
    }
  }
  for (const [phone, row] of settingsByPhone) {
    if (flagOn(row.radar_enabled) && String(row.craft_id ?? "").trim()) {
      candidatePhones.add(phone);
    }
  }

  const result: ActiveCaptain[] = [];
  for (const phone of candidatePhones) {
    if (trashed.has(phone) || banned.has(phone)) continue;
    const member = activeMembers.get(phone);
    const desk = deskByPhone.get(phone);
    const settings = settingsByPhone.get(phone);
    const isOwner = member?.role === "owner";

    if (!isOwner) {
      const state = deskAccountState({
        banned: false,
        hasDesk: Boolean(desk),
        approvedAt: Number(desk?.approved_at ?? 0),
        rejectedAt: Number(desk?.rejected_at ?? 0),
      });
      if (state !== "APPROVED") continue;
    }

    const storedTradeId =
      resolveTradeId(member?.trade_id, input.trades) ||
      resolveTradeId(settings?.craft_id, input.trades);
    const combinedDossier = [desk?.address ?? "", member?.address ?? ""].filter(Boolean).join(" · ");
    const facts = readCaptainFacts(combinedDossier, input.trades, input.cities, {
      tradeId: storedTradeId,
      cityId: member?.city_id,
      age: member?.age,
    });

    const trade = tradeMap.get(facts.tradeId);
    if (!trade) continue;

    const city = cityMap.get(facts.cityId) ?? cityMap.get("baghdad") ?? input.cities[0];
    const cityId = city?.id ?? "baghdad";
    const radarEnabled = flagOn(settings?.radar_enabled);
    const activeOrderId = String(settings?.active_order_id ?? "").trim();
    const busy = settings?.availability === "BUSY" || activeOrderId.length > 0;
    const available = radarEnabled && !busy;
    const rank = rankByPhone.get(phone);
    const jobs = Number(input.doneJobs?.get(phone) ?? 0);

    result.push({
      phone,
      name: sanitizeDisplayName(member?.name || desk?.name || ""),
      tradeId: trade.id,
      cityId,
      area: extractSafeArea(combinedDossier, city),
      years: extractYears(combinedDossier),
      rating: Number(rank?.score ?? 0),
      reviews: Number(rank?.reviews ?? 0),
      jobs: Number.isFinite(jobs) && jobs > 0 ? Math.round(jobs) : 0,
      price: trade.base,
      available,
      busy,
      radarEnabled,
      smartAlertsEnabled: settings?.smart_alerts_enabled == null ? true : flagOn(settings.smart_alerts_enabled),
      isVisible: settings?.is_visible == null ? true : flagOn(settings.is_visible),
      activeOrderId,
      lastLat: settings?.last_lat == null ? null : Number(settings.last_lat),
      lastLng: settings?.last_lng == null ? null : Number(settings.last_lng),
      lastSeenAt: settings?.last_seen_at == null ? null : Number(settings.last_seen_at),
      lastAccuracy: settings?.last_accuracy == null ? null : Number(settings.last_accuracy),
      dossier: combinedDossier,
    });
  }

  return result;
}

export function summarizeRoster(captains: ActiveCaptain[], customerCount: number): RosterSummary {
  const trades = new Map<string, { n: number; ready: number; names: string[] }>();
  const cities = new Map<string, { n: number; ready: number }>();
  let readyTotal = 0;

  for (const captain of captains) {
    const isReady = captain.available ? 1 : 0;
    readyTotal += isReady;

    const tradeSlot = trades.get(captain.tradeId) ?? { n: 0, ready: 0, names: [] };
    tradeSlot.n += 1;
    tradeSlot.ready += isReady;
    if (captain.name && tradeSlot.names.length < 8 && !tradeSlot.names.includes(captain.name)) {
      tradeSlot.names.push(captain.name);
    }
    trades.set(captain.tradeId, tradeSlot);

    const citySlot = cities.get(captain.cityId) ?? { n: 0, ready: 0 };
    citySlot.n += 1;
    citySlot.ready += isReady;
    cities.set(captain.cityId, citySlot);
  }

  return {
    captains: captains.length,
    customers: Math.max(0, Math.round(Number(customerCount) || 0)),
    ready: readyTotal,
    trades: [...trades.entries()].map(([id, slot]) => ({ id, n: slot.n, ready: slot.ready, names: slot.names })),
    cities: [...cities.entries()].map(([id, slot]) => ({ id, n: slot.n, ready: slot.ready })),
  };
}

export function toPublicCaptain(captain: ActiveCaptain, opaqueId: string): PublicCaptain {
  return {
    id: opaqueId,
    name: captain.name,
    tradeId: captain.tradeId,
    cityId: captain.cityId,
    area: captain.area,
    years: captain.years,
    rating: captain.rating,
    reviews: captain.reviews,
    jobs: captain.jobs,
    price: captain.price,
    available: captain.available,
    busy: captain.busy,
    verified: true,
  };
}
