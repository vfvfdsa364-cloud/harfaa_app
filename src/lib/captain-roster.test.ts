import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildActiveCaptains, summarizeRoster, toPublicCaptain } from "./captain-roster.ts";

const trades = [
  { id: "mechanic", name: "ميكانيك سيارات", base: 25000 },
  { id: "weld", name: "لحام", base: 20000 },
  { id: "tailor", name: "خياطة", base: 15000 },
];

const cities = [
  { id: "baghdad", name: "بغداد", areas: ["الكرادة", "المنصور", "الدورة"] },
  { id: "basra", name: "البصرة", areas: ["العشار", "الزبير"] },
];

test("includes active member captain without desk_codes row (exact mechanic visibility bug)", () => {
  const captains = buildActiveCaptains({
    members: [
      {
        phone: "07801718055",
        name: "ضياء محسن عطيه",
        role: "captain",
        trade_id: "mechanic",
        city_id: "baghdad",
        address: "ميكانيك سيارات · بغداد · الكرادة · خبرة 6 سنة",
        age: 30,
        trashed_at: null,
      },
    ],
    desk: [],
    settings: [
      {
        captain_id: "07801718055",
        radar_enabled: true,
        availability: "AVAILABLE",
        active_order_id: "",
        craft_id: "mechanic",
      },
    ],
    trades,
    cities,
  });

  assert.equal(captains.length, 1);
  assert.equal(captains[0]?.name, "ضياء محسن عطيه");
  assert.equal(captains[0]?.tradeId, "mechanic");
  assert.equal(captains[0]?.cityId, "baghdad");
  assert.equal(captains[0]?.area, "الكرادة");
  assert.equal(captains[0]?.years, 6);
  assert.equal(captains[0]?.available, true);

  const summary = summarizeRoster(captains, 12);
  assert.equal(summary.captains, 1);
  assert.equal(summary.ready, 1);
  assert.deepEqual(summary.trades, [{ id: "mechanic", n: 1, ready: 1, names: ["ضياء محسن عطيه"] }]);
  assert.deepEqual(summary.cities, [{ id: "baghdad", n: 1, ready: 1 }]);
});

test("deduplicates members + desk_codes and resolves Arabic trade names", () => {
  const captains = buildActiveCaptains({
    members: [
      {
        phone: "07701234567",
        name: "أحمد علي",
        role: "captain",
        trade_id: "ميكانيك سيارات",
        city_id: "basra",
        address: "",
        age: null,
        trashed_at: null,
      },
    ],
    desk: [
      {
        phone: "07701234567",
        name: "أحمد علي",
        address: "ميكانيك سيارات · البصرة",
        approved_at: 1_700_000_000_000,
        rejected_at: 0,
      },
    ],
    settings: [],
    trades,
    cities,
  });

  assert.equal(captains.length, 1);
  assert.equal(captains[0]?.tradeId, "mechanic");
  assert.equal(captains[0]?.cityId, "basra");
  assert.equal(captains[0]?.available, false);
});

test("excludes pending, rejected, trashed, and banned captains", () => {
  const captains = buildActiveCaptains({
    members: [
      { phone: "07700000001", name: "قيد المراجعة", role: "captain", trade_id: "mechanic", city_id: "baghdad", address: "", age: 28, trashed_at: null },
      { phone: "07700000002", name: "مرفوض", role: "captain", trade_id: "mechanic", city_id: "baghdad", address: "", age: 28, trashed_at: null },
      { phone: "07700000003", name: "محذوف", role: "captain", trade_id: "mechanic", city_id: "baghdad", address: "", age: 28, trashed_at: 1_700_000_000_000 },
      { phone: "07700000004", name: "محظور", role: "captain", trade_id: "mechanic", city_id: "baghdad", address: "", age: 28, trashed_at: null },
      { phone: "07700000005", name: "معتمد", role: "captain", trade_id: "weld", city_id: "baghdad", address: "", age: 32, trashed_at: null },
    ],
    desk: [
      { phone: "07700000001", name: "قيد المراجعة", address: "ميكانيك سيارات", approved_at: 0, rejected_at: 0 },
      { phone: "07700000002", name: "مرفوض", address: "ميكانيك سيارات", approved_at: 100, rejected_at: 200 },
      { phone: "07700000003", name: "محذوف", address: "ميكانيك سيارات", approved_at: 100, rejected_at: 0 },
      { phone: "07700000005", name: "معتمد", address: "لحام", approved_at: 500, rejected_at: 0 },
    ],
    settings: [],
    bannedPhones: new Set(["07700000004"]),
    trades,
    cities,
  });

  assert.equal(captains.length, 1);
  assert.equal(captains[0]?.phone, "07700000005");
  assert.equal(captains[0]?.tradeId, "weld");
});

test("toPublicCaptain never leaks phone numbers or private street addresses", () => {
  const [captain] = buildActiveCaptains({
    members: [
      {
        phone: "07801718055",
        name: "ضياء 07801718055",
        role: "captain",
        trade_id: "mechanic",
        city_id: "baghdad",
        address: "محلة 905 زقاق 12 دار 4 هاتف 07801718055",
        age: 30,
        trashed_at: null,
      },
    ],
    desk: [],
    settings: [],
    trades,
    cities,
  });

  assert.ok(captain);
  const pub = toPublicCaptain(captain, "cap_a1b2c3d4e5f6");
  const serialized = JSON.stringify(pub);
  assert.doesNotMatch(serialized, /07801718055/);
  assert.doesNotMatch(serialized, /905/);
  assert.equal(pub.area, "بغداد");
  assert.equal(pub.name, "ضياء");
  assert.equal("phone" in pub, false);
});

test("trade page shows live registered captains and roster server stays isolated", () => {
  const tradePage = readFileSync(new URL("../routes/c.$id.tsx", import.meta.url), "utf8");
  const rosterServer = readFileSync(new URL("./captain-roster.server.ts", import.meta.url), "utf8");
  assert.match(tradePage, /liveNames/);
  assert.match(tradePage, /rosterPulse/);
  assert.match(rosterServer, /export async function listTradeCaptains/);
});
