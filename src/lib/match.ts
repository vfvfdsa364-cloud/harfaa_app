import { kmBetween, type Point } from "@/lib/geo";

export const RADAR_KM = 50;
export const NEAR_KM = 50;
export const MATCH_KM = 50;
export const QUICK_KM = 30;
export const MATCH_OFFER_MS = 30_000;
export const MATCH_OPEN_MS = 5 * 60 * 1000;
export const CAPTAIN_SLOTS = 4;
export const MATCH_SWAP_KM = 1;
export const REACH_SLACK_KM = 0.8;

/** نفس المحافظة توصل الطلب حتى لو تجاوز حلقة الرادار. هامش قصير يمتص خطأ GPS عند حافة النطاق. بلا موقع لا تُخترع مسافة. */
export function captainReachable(km: number | null, sameCity: boolean, limitKm: number) {
  if (km != null && km <= limitKm + REACH_SLACK_KM) return true;
  return sameCity;
}

/** أقرب حلقة. تُستخدم للعرض فقط، لا لمنع بقية الحرفيين. */
export function nearestRadar<T extends { km: number }>(rows: T[], radarKm = RADAR_KM): T[] {
  const known = rows.filter((row) => row.km >= 0).slice().sort((a, b) => a.km - b.km);
  for (const ring of [5, 15, 30, radarKm]) {
    const hit = known.filter((row) => row.km <= ring);
    if (hit.length) return hit;
  }
  if (known.length) return [known[0]];
  return rows.filter((row) => row.km < 0).slice(0, 1);
}

/** كل حرفي داخل النطاق يصله الطلب في اللحظة نفسها. القبول الأول هو الفائز. */
export function offerWave<T extends { km: number }>(rows: T[], radarKm = RADAR_KM): T[] {
  return rows.filter((row) => row.km < 0 || row.km <= radarKm);
}
export const MATCH_BLOCK_MS = 60 * 60 * 1000;
export const MATCH_FRESH_MS = 3 * 60 * 1000;

export const SEARCH_STALE_MS = MATCH_OFFER_MS + MATCH_OPEN_MS;

export function radarHolds(origin: Point, place: Point, km: number, _nationwide = false) {
  const limit = Math.max(NEAR_KM, Math.min(km || NEAR_KM, RADAR_KM));
  return kmBetween(origin, place) <= limit;
}

export function searchStale(status: string | undefined, createdAt: number, now = Date.now()) {
  return (!status || status === "sent" || status === "new") && now - createdAt > SEARCH_STALE_MS;
}

export function pointsNear(origin: Point | null, points: Array<Point | null | undefined>, km: number, nationwide: boolean) {
  const places = points.filter((point): point is Point => Boolean(point && Number.isFinite(point.lat) && Number.isFinite(point.lng)));
  if (!origin || places.length === 0) return true;
  return places.some((place) => radarHolds(origin, place, km, nationwide));
}

export function matchScore(km: number, rating: number, pending: number) {
  const stars = Math.max(0, Math.min(5, Number(rating) || 0));
  const load = Math.max(0, Math.round(Number(pending) || 0));
  return proximityRank(km) + load * 0.35 - stars * 0.08;
}

/** ترتيب القرب بين الهاتفين. خطأ GPS يُخصم، والموقع الأقدم يتأخر. بلا نقطة تبقى المسافة مجهولة. */
export function proximityRank(km: number, accuracyM = 0, ageMs = 0) {
  if (!(km >= 0) || !Number.isFinite(km)) return 1_000_000;
  const blurKm = Math.min(0.4, Math.max(0, Number(accuracyM) || 0) / 1000);
  const ageMin = Math.min(10, Math.max(0, Number(ageMs) || 0) / 60_000);
  return km + blurKm + ageMin * 0.03;
}

export function nextRejection(count: number, now: number) {
  const next = Math.max(0, count) + 1;
  if (next >= 3) return { count: 0, blockedUntil: now + MATCH_BLOCK_MS };
  return { count: next, blockedUntil: null as number | null };
}