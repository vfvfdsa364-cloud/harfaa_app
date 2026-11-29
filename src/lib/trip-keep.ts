export const TRIP_KEEP_MS = 10 * 24 * 60 * 60 * 1000;

type TripPoint = {
  createdAt?: number;
  lat?: number | null;
  lng?: number | null;
  captainLat?: number | null;
  captainLng?: number | null;
};

export function tripExpired(createdAt: number, now = Date.now()) {
  return createdAt > 0 && now - createdAt >= TRIP_KEEP_MS;
}

export function withoutOldTrip<T extends TripPoint>(row: T, now = Date.now()): T {
  if (!tripExpired(row.createdAt ?? 0, now)) return row;
  if (row.lat == null && row.lng == null && row.captainLat == null && row.captainLng == null) return row;
  return { ...row, lat: null, lng: null, captainLat: null, captainLng: null };
}
