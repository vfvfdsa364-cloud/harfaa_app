import { arNum } from "@/lib/format";

export type Point = { lat: number; lng: number };
export type Fix = Point & { accuracy: number };

export function kmBetween(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function kmBox(origin: Point, km: number) {
  const latPad = km / 110;
  const mid = origin.lat * (Math.PI / 180);
  const lngPad = km / (110 * Math.max(0.25, Math.cos(mid)));
  return {
    minLat: origin.lat - latPad,
    maxLat: origin.lat + latPad,
    minLng: origin.lng - lngPad,
    maxLng: origin.lng + lngPad,
  };
}

export function withinKm(a: Point, b: Point, km: number) {
  const latPad = km / 110;
  if (Math.abs(a.lat - b.lat) > latPad) return false;
  const mid = ((a.lat + b.lat) / 2) * (Math.PI / 180);
  const lngPad = km / (110 * Math.max(0.25, Math.cos(mid)));
  if (Math.abs(a.lng - b.lng) > lngPad) return false;
  return kmBetween(a, b) <= km;
}

export function distanceLabel(km: number) {
  if (!(km > 0)) return `${arNum(0)} م`;
  if (km < 1) return `${arNum(Math.max(1, Math.round(km * 1000)))} م`;
  if (km < 10) return `${arNum(km, 1)} كم`;
  return `${arNum(Math.round(km))} كم`;
}

export function validPoint(lat: unknown, lng: unknown): Point | null {
  const a = Number(lat);
  const b = Number(lng);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (a < -90 || a > 90 || b < -180 || b > 180) return null;
  if (Math.abs(a) < 0.0001 && Math.abs(b) < 0.0001) return null;
  return { lat: a, lng: b };
}

/** يبقي أدق قراءة. القفزة البعيدة بدقة سيئة تُهمل. التحرك الحقيقي بدقة جيدة يُقبل حتى لا يتجمد الموقع. */
export function chooseFix(prev: Fix | null, next: Fix): Fix | null {
  const point = validPoint(next.lat, next.lng);
  if (!point) return prev;
  const accuracy = Number.isFinite(next.accuracy) ? Math.max(0, next.accuracy) : 999;
  const fix = { lat: point.lat, lng: point.lng, accuracy };
  if (!prev) return accuracy > 2000 ? null : fix;
  const moved = kmBetween(prev, fix) * 1000;
  const better = accuracy + 20 < prev.accuracy;
  const accurate = accuracy <= 50;
  if (moved > 1500 && !accurate && !better) return prev;
  const worse = accuracy > Math.max(80, prev.accuracy * 2.5);
  if (worse && !better && moved > 30) return prev;
  return fix;
}

export function mapsNav(to: Point) {
  return `https://www.google.com/maps/dir/?api=1&destination=${to.lat},${to.lng}`;
}

export function wazeNav(to: Point) {
  return `https://waze.com/ul?ll=${to.lat},${to.lng}&navigate=yes`;
}

export function wazeEmbed(point: Point) {
  return `https://embed.waze.com/iframe?zoom=16&lat=${point.lat}&lon=${point.lng}&pin=1`;
}

export function wazeFollow(from: Point, to: Point) {
  return `https://www.waze.com/live-map/directions?from=ll.${from.lat}%2C${from.lng}&to=ll.${to.lat}%2C${to.lng}`;
}

const gpsOptions: PositionOptions = { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 };

function toFix(pos: GeolocationPosition): Fix | null {
  const point = validPoint(pos.coords.latitude, pos.coords.longitude);
  if (!point) return null;
  const accuracy = Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : 999;
  return { ...point, accuracy };
}

/** يدمج العينات الدقيقة المتقاربة. العينة البعيدة لا تُسحب إلى الوسط. */
export function blendFixes(samples: Fix[]): Fix | null {
  const last = samples[samples.length - 1];
  if (!last) return null;
  const near = samples.filter((fix) => fix.accuracy <= 40 && kmBetween(last, fix) * 1000 <= 20);
  if (near.length < 2) return last;
  let weight = 0;
  let lat = 0;
  let lng = 0;
  let accuracy = last.accuracy;
  for (const fix of near) {
    const share = 1 / Math.max(1, fix.accuracy);
    lat += fix.lat * share;
    lng += fix.lng * share;
    weight += share;
    accuracy = Math.min(accuracy, fix.accuracy);
  }
  const point = validPoint(lat / weight, lng / weight);
  return point ? { ...point, accuracy } : last;
}

export function watchGps(onFix: (fix: Fix) => void, onError?: () => void) {
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    onError?.();
    return () => undefined;
  }
  let bestAcc = Infinity;
  const recent: Fix[] = [];
  const id = navigator.geolocation.watchPosition(
    (pos) => {
      const fix = toFix(pos);
      if (!fix) return;
      if (fix.accuracy > 80 && bestAcc <= 30) return;
      bestAcc = Math.min(bestAcc, fix.accuracy);
      recent.push(fix);
      if (recent.length > 4) recent.shift();
      const blended = blendFixes(recent);
      if (blended) onFix(blended);
    },
    () => onError?.(),
    gpsOptions,
  );
  return () => navigator.geolocation.clearWatch(id);
}

export function readGps() {
  return new Promise<Fix>((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("denied"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const fix = toFix(pos);
        if (fix) resolve(fix);
        else reject(new Error("denied"));
      },
      () => reject(new Error("denied")),
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 4000 },
    );
  });
}

export function askHere() {
  return new Promise<Fix>((resolve, reject) => {
    let best: Fix | null = null;
    let settled = false;
    const finish = (fix: Fix | null) => {
      if (settled) return;
      settled = true;
      stop();
      if (fix) resolve(fix);
      else reject(new Error("denied"));
    };
    const stop = watchGps(
      (fix) => {
        if (!best || fix.accuracy < best.accuracy) best = fix;
        if (fix.accuracy <= 20) finish(fix);
      },
      () => finish(best),
    );
    window.setTimeout(() => finish(best), 15000);
  });
}
