import { createServerFn } from "@tanstack/react-start";
import { seasonalIraqWeather, type WeatherCondition, type WeatherSnapshot } from "@/lib/passenger-fare";

type CachedWeather = {
  expiresAt: number;
  snapshot: WeatherSnapshot;
};

const CACHE_TTL_MS = 15 * 60 * 1000;
const weatherCache = new Map<string, CachedWeather>();

function classifyOpenMeteo(tempC: number, windKmh: number, rainMm: number, code: number): { condition: WeatherCondition; label: string } {
  const t = Math.round(tempC);
  // WMO codes: rain / showers / drizzle / thunderstorm
  if (rainMm >= 0.4 || (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || (code >= 95 && code <= 99)) {
    return { condition: "rain", label: `أمطار حالياً (${t}°م)` };
  }
  // High winds + fog/haze codes in Iraq typically indicate dust / sandstorm
  if (windKmh >= 34 || code === 45 || code === 48) {
    return { condition: "dust", label: `غبار ورياح نشطة (${t}°م)` };
  }
  if (t >= 45) {
    return { condition: "extreme_heat", label: `حرّ لاهب (${t}°م)` };
  }
  if (t >= 39) {
    return { condition: "hot", label: `جو حار (${t}°م)` };
  }
  return { condition: "clear", label: `طقس صافٍ (${t}°م)` };
}

export const getIraqWeather = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { lat?: unknown; lng?: unknown; cityId?: unknown };
    const lat = Number(row.lat);
    const lng = Number(row.lng);
    const cityId = String(row.cityId ?? "baghdad").trim().slice(0, 32) || "baghdad";
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 28 || lat > 38 || lng < 38 || lng > 49) {
      return { lat: 33.3152, lng: 44.3661, cityId };
    }
    return { lat, lng, cityId };
  })
  .handler(async ({ data }): Promise<WeatherSnapshot> => {
    const key = `${data.lat.toFixed(1)},${data.lng.toFixed(1)}`;
    const now = Date.now();
    const cached = weatherCache.get(key);
    if (cached && cached.expiresAt > now) {
      return cached.snapshot;
    }

    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${data.lat.toFixed(3)}&longitude=${data.lng.toFixed(3)}&current=temperature_2m,precipitation,rain,wind_speed_10m,weather_code&timezone=Asia%2FBaghdad`;
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) throw new Error("weather_http");
      const json = (await res.json()) as {
        current?: {
          temperature_2m?: number;
          precipitation?: number;
          rain?: number;
          wind_speed_10m?: number;
          weather_code?: number;
        };
      };
      const cur = json.current;
      if (!cur || typeof cur.temperature_2m !== "number") throw new Error("weather_shape");
      const tempC = Math.round(cur.temperature_2m);
      const windKmh = Math.round(Number(cur.wind_speed_10m ?? 0));
      const rainMm = Math.max(Number(cur.rain ?? 0), Number(cur.precipitation ?? 0));
      const code = Number(cur.weather_code ?? 0);
      const { condition, label } = classifyOpenMeteo(tempC, windKmh, rainMm, code);
      const snapshot: WeatherSnapshot = {
        condition,
        tempC,
        windKmh,
        rainMm,
        label,
        source: "live",
      };
      if (weatherCache.size > 120) weatherCache.clear();
      weatherCache.set(key, { expiresAt: now + CACHE_TTL_MS, snapshot });
      return snapshot;
    } catch {
      return seasonalIraqWeather(data.cityId, now);
    }
  });
