import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { calculateServicePriceOptions, parseOrderDetails } from "./service-pricing.ts";
import { briefsFor, briefText } from "../data/briefs.ts";

test("calculateServicePriceOptions adapts prices to service scope, complexity, and rush timing", () => {
  const light = calculateServicePriceOptions({
    basePrice: 20000,
    picks: { job: "إنارة وسويجات", size: "غرفة" },
    when: "today",
  });
  const largeComplex = calculateServicePriceOptions({
    basePrice: 20000,
    picks: { job: "تأسيس جديد", size: "بيت كامل" },
    when: "now",
  });

  assert.equal(light.presets.length, 3);
  assert.ok(light.presets[0].amount < light.presets[1].amount);
  assert.ok(light.presets[1].amount < light.presets[2].amount);
  assert.ok(largeComplex.recommended > light.recommended);
  assert.ok(largeComplex.presets[0].amount >= 1000);
  assert.match(largeComplex.reason, /نطاق كبير/);
  assert.match(largeComplex.reason, /طلب عاجل/);
});

test("parseOrderDetails separates structured key-value service details from free notes", () => {
  const note = [
    "ما نوع عمل الكهرباء؟: عطل مفاجئ",
    "حجم العمل: طابق كامل",
    "هل المواد متوفرة؟: أحتاج الكابتن يجلبها",
    "القاطع الرئيسي يفصل باستمرار",
  ].join("\n");

  const parsed = parseOrderDetails(note);
  assert.equal(parsed.details.length, 3);
  assert.deepEqual(parsed.details[0], {
    label: "ما نوع عمل الكهرباء؟",
    value: "عطل مفاجئ",
  });
  assert.deepEqual(parsed.freeLines, ["القاطع الرئيسي يفصل باستمرار"]);
});

test("briefsFor provides tailored captain-clarity options for core Iraqi trades and formats notes cleanly", () => {
  for (const tradeId of ["electric", "plumb", "ac", "cleaning", "moving", "appliances", "kia-cargo", "car-taxi"]) {
    const items = briefsFor(tradeId, []);
    assert.ok(items.length >= 2, `${tradeId} should expose at least 2 clarity questions`);
  }
  const acBriefs = briefsFor("ac", []);
  const formatted = briefText(acBriefs, { job: "تعبئة غاز", count: "جهازان" }, "الدور الثاني");
  const parsed = parseOrderDetails(formatted);
  assert.equal(parsed.details.length, 2);
  assert.equal(parsed.freeLines[0], "الدور الثاني");
});

test("RequestDialog renders 2-step details-first then price-options flow and captain cards show structured details", () => {
  const dialog = readFileSync("src/components/request-dialog.tsx", "utf8");
  const matchDesk = readFileSync("src/components/match-desk.tsx", "utf8");
  const jobCard = readFileSync("src/captain/job-card.tsx", "utf8");

  assert.match(dialog, /calculateServicePriceOptions/);
  assert.match(dialog, /const \[step, setStep\] = useState<1 \| 2>\(1\)/);
  assert.match(dialog, /تفاصيل الخدمة التي يحتاج فهمها الكابتن/);
  assert.match(dialog, /التالي: خيارات السعر للكابتن/);
  assert.match(dialog, /ملخص التفاصيل التي ستصل للكابتن/);
  assert.match(dialog, /اختر السعر المناسب ليوافق عليه الكابتن/);

  // Service details appear before price options in Step 1 -> Step 2 order
  const detailsIdx = dialog.indexOf("تفاصيل الخدمة التي يحتاج فهمها الكابتن");
  const pricesIdx = dialog.indexOf("اختر السعر المناسب ليوافق عليه الكابتن");
  assert.ok(detailsIdx > 0 && pricesIdx > detailsIdx);

  // Captain review cards parse and render structured service details cleanly
  assert.match(matchDesk, /parseOrderDetails\(note\)/);
  assert.match(matchDesk, /تفاصيل الخدمة المطلوبة/);
  assert.match(jobCard, /<CompactNote note=\{job\.note\} \/>/);
});
