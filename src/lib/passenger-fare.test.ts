import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  IRAQ_LANDMARKS,
  analyzeIraqRoad,
  calculatePassengerFare,
  crossesBaghdadTigris,
  formatTripNote,
  iraqTrafficProfile,
  seasonalIraqWeather,
  type WeatherSnapshot,
} from "./passenger-fare.ts";

// Note: Asia/Baghdad is UTC+3 year-round.
const baghdadUtc = (isoBaghdad: string) => new Date(`${isoBaghdad}+03:00`).getTime();

const CLEAR_WEATHER: WeatherSnapshot = {
  condition: "clear",
  tempC: 26,
  windKmh: 10,
  rainMm: 0,
  label: "طقس صافٍ (26°م)",
  source: "manual",
};

const MANSOUR = IRAQ_LANDMARKS.find((p) => p.id === "bgw-mansour")!.point;
const KARRADA = IRAQ_LANDMARKS.find((p) => p.id === "bgw-karrada")!.point;
const ZAYOUNA = IRAQ_LANDMARKS.find((p) => p.id === "bgw-zayouna")!.point;
const AIRPORT = IRAQ_LANDMARKS.find((p) => p.id === "bgw-airport")!.point;
const NAJAF = IRAQ_LANDMARKS.find((p) => p.id === "njf-center")!.point;

test("passenger fare scales accurately with pickup-to-destination distance and vehicle class", () => {
  const calmTime = baghdadUtc("2026-04-10T08:30:00"); // Friday morning (calm)

  const shortTaxi = calculatePassengerFare({
    tradeId: "car-taxi",
    cityId: "baghdad",
    from: KARRADA,
    to: ZAYOUNA,
    now: calmTime,
    weather: CLEAR_WEATHER,
  });

  const mediumTaxi = calculatePassengerFare({
    tradeId: "car-taxi",
    cityId: "baghdad",
    from: KARRADA,
    to: AIRPORT,
    now: calmTime,
    weather: CLEAR_WEATHER,
  });

  const intercityTaxi = calculatePassengerFare({
    tradeId: "car-taxi",
    cityId: "baghdad",
    from: KARRADA,
    to: NAJAF,
    now: calmTime,
    weather: CLEAR_WEATHER,
  });

  const intercityCoach = calculatePassengerFare({
    tradeId: "bus-coach",
    cityId: "baghdad",
    from: KARRADA,
    to: NAJAF,
    now: calmTime,
    weather: CLEAR_WEATHER,
  });

  assert.ok(shortTaxi.roadKm > shortTaxi.directKm, "road distance must include street tortuosity");
  assert.ok(mediumTaxi.recommended > shortTaxi.recommended, "longer trip must cost more");
  assert.ok(intercityTaxi.recommended > mediumTaxi.recommended, "intercity trip must cost more than city trip");
  assert.ok(intercityCoach.recommended > intercityTaxi.recommended, "coach bus must cost more than taxi");
  assert.ok(shortTaxi.eco <= shortTaxi.recommended && shortTaxi.recommended < shortTaxi.priority);
  assert.ok(mediumTaxi.airportFee > 0, "airport destination should include airport corridor fee");
});

test("Baghdad and Iraq rush-hour traffic algorithm elevates fares during peak windows and eases on Friday morning", () => {
  const wedMorningRush = baghdadUtc("2026-04-08T08:15:00"); // Wednesday 08:15 Baghdad
  const wedMiddayRush = baghdadUtc("2026-04-08T14:00:00"); // Wednesday 14:00 Baghdad (peak school/gov exit)
  const wedEveningRush = baghdadUtc("2026-04-08T19:30:00"); // Wednesday 19:30 Baghdad
  const friMorningCalm = baghdadUtc("2026-04-10T09:00:00"); // Friday 09:00 Baghdad

  const bgdMidday = iraqTrafficProfile("baghdad", wedMiddayRush);
  const bgdMorning = iraqTrafficProfile("baghdad", wedMorningRush);
  const bgdEvening = iraqTrafficProfile("baghdad", wedEveningRush);
  const bgdFri = iraqTrafficProfile("baghdad", friMorningCalm);
  const wasitMidday = iraqTrafficProfile("wasit", wedMiddayRush);

  assert.equal(bgdMidday.band, "midday_rush");
  assert.equal(bgdMorning.band, "morning_rush");
  assert.equal(bgdEvening.band, "evening_rush");
  assert.equal(bgdFri.band, "calm");
  assert.ok(bgdMidday.multiplier > bgdFri.multiplier);
  assert.ok(bgdMidday.multiplier > wasitMidday.multiplier, "Baghdad rush multiplier exceeds smaller governorate");
  assert.ok(bgdMidday.avgSpeedKmh < bgdFri.avgSpeedKmh, "Baghdad rush slows effective street speed");

  const fareRush = calculatePassengerFare({
    tradeId: "car-taxi",
    cityId: "baghdad",
    from: MANSOUR,
    to: KARRADA,
    now: wedMiddayRush,
    weather: CLEAR_WEATHER,
  });
  const fareCalm = calculatePassengerFare({
    tradeId: "car-taxi",
    cityId: "baghdad",
    from: MANSOUR,
    to: KARRADA,
    now: friMorningCalm,
    weather: CLEAR_WEATHER,
  });

  assert.ok(fareRush.recommended > fareCalm.recommended, "Baghdad midday rush must raise fare over Friday morning");
  assert.ok(fareRush.etaMinutes > fareCalm.etaMinutes, "Baghdad midday rush must increase ETA minutes");
});

test("Baghdad Tigris bridge crossing and Iraqi road surface classes affect route distance, ETA, and fare", () => {
  // Mansour (Karkh) -> Karrada (Rusafa) crosses Tigris
  assert.equal(crossesBaghdadTigris(MANSOUR, KARRADA), true);
  // Karrada (Rusafa) -> Zayouna (Rusafa) stays on same side
  assert.equal(crossesBaghdadTigris(KARRADA, ZAYOUNA), false);

  const crossingRoad = analyzeIraqRoad(MANSOUR, KARRADA, "baghdad", "auto");
  assert.equal(crossingRoad.crossesTigris, true);
  assert.ok(crossingRoad.bridgeDelayMin >= 8);

  const calmTime = baghdadUtc("2026-04-10T09:00:00");
  const arterialFare = calculatePassengerFare({
    tradeId: "car-kia",
    cityId: "baghdad",
    from: KARRADA,
    to: ZAYOUNA,
    now: calmTime,
    weather: CLEAR_WEATHER,
    roadSurface: "arterial",
  });
  const roughFare = calculatePassengerFare({
    tradeId: "car-kia",
    cityId: "baghdad",
    from: KARRADA,
    to: ZAYOUNA,
    now: calmTime,
    weather: CLEAR_WEATHER,
    roadSurface: "rough",
  });

  assert.ok(roughFare.recommended > arterialFare.recommended, "rough/unpaved street must cost more than arterial road");
  assert.ok(roughFare.etaMinutes > arterialFare.etaMinutes, "rough street must take longer");
});

test("Iraq weather algorithm reflects summer heat, dust storms, and heavy rain on streets", () => {
  const summerNoon = baghdadUtc("2026-07-20T14:00:00");
  const winterMorning = baghdadUtc("2026-01-15T09:00:00");

  const julyBasra = seasonalIraqWeather("basra", summerNoon);
  const janErbil = seasonalIraqWeather("erbil", winterMorning);
  assert.equal(julyBasra.condition, "extreme_heat");
  assert.equal(janErbil.condition, "clear");

  const calmTime = baghdadUtc("2026-04-10T09:00:00");
  const clearFare = calculatePassengerFare({
    tradeId: "car-taxi",
    cityId: "baghdad",
    from: MANSOUR,
    to: KARRADA,
    now: calmTime,
    weather: CLEAR_WEATHER,
  });
  const dustFare = calculatePassengerFare({
    tradeId: "car-taxi",
    cityId: "baghdad",
    from: MANSOUR,
    to: KARRADA,
    now: calmTime,
    weather: { condition: "dust", tempC: 35, windKmh: 45, rainMm: 0, label: "عاصفة ترابية", source: "manual" },
  });
  const rainFare = calculatePassengerFare({
    tradeId: "car-taxi",
    cityId: "baghdad",
    from: MANSOUR,
    to: KARRADA,
    now: calmTime,
    weather: { condition: "rain", tempC: 18, windKmh: 20, rainMm: 8, label: "أمطار بغداد", source: "manual" },
  });

  assert.ok(dustFare.recommended > clearFare.recommended, "dust storm raises fare");
  assert.ok(rainFare.recommended >= dustFare.recommended, "heavy rain on Baghdad streets has highest weather impact");
  assert.ok(rainFare.etaMinutes > clearFare.etaMinutes, "rain slows Baghdad street speed");
});

test("formatTripNote and RequestDialog wire algorithmic passenger pricing to passenger trades and kia-cargo", () => {
  const fare = calculatePassengerFare({
    tradeId: "car-taxi",
    cityId: "baghdad",
    from: MANSOUR,
    to: KARRADA,
    now: baghdadUtc("2026-04-08T14:00:00"),
    weather: CLEAR_WEATHER,
  });
  const summary = formatTripNote({ fromLabel: "المنصور", toLabel: "الكرادة", fare, userNote: "قرب مول المنصور" });
  assert.match(summary, /الانطلاق: المنصور/);
  assert.match(summary, /الوجهة: الكرادة/);
  assert.match(summary, /الكروة الخوارزمية:/);
  assert.match(summary, /قرب مول المنصور/);

  const dialog = readFileSync(new URL("../components/request-dialog.tsx", import.meta.url), "utf8");
  assert.match(dialog, /const isPassenger = distanceFareTrade\(tradeId\)/);
  assert.match(dialog, /isPassenger \? \(\s*<PassengerFarePanel/);
  assert.match(dialog, /formatTripNote/);
});

test("kia-cargo shares the algorithmic fare engine and all passenger vehicles + kia-cargo are blocked from timed billing", () => {
  const calmTime = baghdadUtc("2026-04-10T09:00:00");
  const rushTime = baghdadUtc("2026-04-08T14:00:00");

  const kiaCalm = calculatePassengerFare({
    tradeId: "kia-cargo",
    cityId: "baghdad",
    from: MANSOUR,
    to: KARRADA,
    now: calmTime,
    weather: CLEAR_WEATHER,
  });
  const kiaRush = calculatePassengerFare({
    tradeId: "kia-cargo",
    cityId: "baghdad",
    from: MANSOUR,
    to: KARRADA,
    now: rushTime,
    weather: CLEAR_WEATHER,
  });
  const taxiCalm = calculatePassengerFare({
    tradeId: "car-taxi",
    cityId: "baghdad",
    from: MANSOUR,
    to: KARRADA,
    now: calmTime,
    weather: CLEAR_WEATHER,
  });

  assert.ok(kiaCalm.recommended > taxiCalm.recommended, "kia-cargo tariff should exceed standard taxi");
  assert.ok(kiaRush.recommended > kiaCalm.recommended, "kia-cargo responds to Baghdad rush hour");

  // Catalog, tone, and asset presence
  const catalog = readFileSync(new URL("../data/catalog.ts", import.meta.url), "utf8");
  assert.match(catalog, /id:\s*"kia-cargo",\s*name:\s*"كيا حمل"/);
  assert.doesNotMatch(catalog, /id:\s*"car-private"[^\n]*unit:\s*"ساعة"/);
  assert.doesNotMatch(catalog, /id:\s*"bus-school"[^\n]*unit:\s*"يوم"/);

  const tones = readFileSync(new URL("../data/tones.ts", import.meta.url), "utf8");
  assert.match(tones, /"kia-cargo":/);

  const webpAsset = readFileSync(new URL("../../public/trades/kia-cargo.webp", import.meta.url));
  assert.ok(webpAsset.byteLength > 1000, "kia-cargo.webp icon must exist");

  // Strict exclusion from time-based billing across timed-trade, server order completion, store, and UI
  const timedTrade = readFileSync(new URL("./timed-trade.tsx", import.meta.url), "utf8");
  assert.match(timedTrade, /if \(distanceFareTrade\(trade\?\.id \?\? tradeIdOrName\)\) return false/);

  const orderLifeApi = readFileSync(new URL("./order-life-api.ts", import.meta.url), "utf8");
  assert.match(orderLifeApi, /distanceFareTrade\(prev\.tradeId\)/);

  const store = readFileSync(new URL("./store.ts", import.meta.url), "utf8");
  assert.match(store, /distanceFareTrade\(job\.tradeId\)/);

  const capJob = readFileSync(new URL("../captain/job.tsx", import.meta.url), "utf8");
  assert.match(capJob, /const timed = !passenger && timedBill/);
  assert.match(capJob, /الكروة ثابتة حسب المسافة والخوارزمية — لا تتغير مع الوقت/);
});
