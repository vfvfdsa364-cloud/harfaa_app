import assert from "node:assert/strict";
import test from "node:test";
import { readCaptainFacts } from "./captain-form.ts";

const trades = [
  { id: "diag", name: "كشف الأعطال" },
  { id: "mechanic", name: "ميكانيك سيارات" },
];
const cities = [
  { id: "baghdad", name: "بغداد" },
  { id: "babylon", name: "بابل" },
];

test("complete dossier fills trade, city and age", () => {
  const facts = readCaptainFacts("كشف الأعطال · العمر 30 · خبرة 5 سنة · يتحمل العمل الشاق · بغداد", trades, cities);
  assert.equal(facts.tradeId, "diag");
  assert.equal(facts.cityId, "baghdad");
  assert.equal(facts.age, 30);
  assert.deepEqual(facts.gaps, []);
});

test("stored columns count even if the dossier text is short", () => {
  const facts = readCaptainFacts("ميكانيك سيارات", trades, cities, { tradeId: "mechanic", cityId: "baghdad", age: 30 });
  assert.deepEqual(facts.gaps, []);
});

test("missing city is not a gap and defaults to Baghdad", () => {
  const facts = readCaptainFacts("كشف الأعطال", trades, cities);
  assert.equal(facts.tradeId, "diag");
  assert.equal(facts.cityId, "baghdad");
  assert.deepEqual(facts.gaps, ["العمر"]);
});
