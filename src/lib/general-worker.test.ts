import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import {
  calculateGeneralWorkerQuote,
  formatGeneralWorkerNote,
  formatHoursCount,
  formatWorkerCount,
  GENERAL_WORKER_MODES,
  GENERAL_WORKER_TRADE_ID,
  isGeneralWorkerTrade,
} from "./general-worker.ts";

test("general-worker trade id and modes are properly defined", () => {
  assert.equal(GENERAL_WORKER_TRADE_ID, "general-worker");
  assert.equal(isGeneralWorkerTrade("general-worker"), true);
  assert.equal(isGeneralWorkerTrade("masonry"), false);
  assert.deepEqual(
    GENERAL_WORKER_MODES.map((m) => m.label),
    ["يومية", "ساعات", "قطعية"],
  );
});

test("daily mode scales cleanly by worker count and stays timed (byTime=true)", () => {
  const one = calculateGeneralWorkerQuote({ mode: "daily", workers: 1 });
  const three = calculateGeneralWorkerQuote({ mode: "daily", workers: 3 });

  assert.equal(one.modeLabel, "يومية");
  assert.equal(one.byTime, true);
  assert.equal(one.recommended, 25000);
  assert.equal(one.workersLabel, "عامل واحد");

  assert.equal(three.recommended, 75000);
  assert.equal(three.workersLabel, "3 عمال");
  assert.equal(three.presets.length, 3);
  assert.ok(three.presets[0]!.amount < three.presets[1]!.amount);
  assert.ok(three.presets[1]!.amount < three.presets[2]!.amount);
});

test("hourly mode scales by workers and hours and stays timed (byTime=true)", () => {
  const quote = calculateGeneralWorkerQuote({ mode: "hourly", workers: 2, hours: 4 });
  assert.equal(quote.modeLabel, "ساعات");
  assert.equal(quote.byTime, true);
  assert.equal(quote.workersLabel, "عاملان");
  assert.equal(quote.hoursLabel, "4 ساعات");
  assert.equal(quote.recommended, 40000);
});

test("lump-sum (قطعية) mode scales by workers and disables time meter (byTime=false)", () => {
  const quote = calculateGeneralWorkerQuote({ mode: "lump", workers: 4 });
  assert.equal(quote.modeLabel, "قطعية");
  assert.equal(quote.byTime, false);
  assert.equal(quote.workersLabel, "4 عمال");
  assert.equal(quote.recommended, 80000);
  assert.match(quote.billingSummary, /بدون عداد وقت/);
});

test("worker count and hours clamp safely and pluralize in Arabic", () => {
  assert.equal(formatWorkerCount(0), "عامل واحد");
  assert.equal(formatWorkerCount(1), "عامل واحد");
  assert.equal(formatWorkerCount(2), "عاملان");
  assert.equal(formatWorkerCount(5), "5 عمال");
  assert.equal(formatWorkerCount(99), "10 عمال");

  assert.equal(formatHoursCount(1), "ساعة واحدة");
  assert.equal(formatHoursCount(2), "ساعتان");
  assert.equal(formatHoursCount(6), "6 ساعات");
  assert.equal(formatHoursCount(99), "12 ساعة");
});

test("formatGeneralWorkerNote includes mode, worker count, and user note", () => {
  const hourly = calculateGeneralWorkerQuote({ mode: "hourly", workers: 3, hours: 5 });
  const noteHourly = formatGeneralWorkerNote({ quote: hourly, userNote: "تحميل أكياس إسمنت" });
  assert.match(noteHourly, /نظام العمل: ساعات \(5 ساعات\)/);
  assert.match(noteHourly, /العدد المطلوب: 3 عمال/);
  assert.match(noteHourly, /تحميل أكياس إسمنت/);

  const lump = calculateGeneralWorkerQuote({ mode: "lump", workers: 2 });
  const noteLump = formatGeneralWorkerNote({ quote: lump });
  assert.match(noteLump, /نظام العمل: قطعية \(مبلغ ثابت بدون وقت\)/);
  assert.match(noteLump, /العدد المطلوب: عاملان/);
});

test("general-worker catalog entry, tone, briefs, assets, dialog, and store wiring are present", () => {
  const catalog = readFileSync("src/data/catalog.ts", "utf8");
  const tones = readFileSync("src/data/tones.ts", "utf8");
  const briefs = readFileSync("src/data/briefs.ts", "utf8");
  const dialog = readFileSync("src/components/request-dialog.tsx", "utf8");
  const store = readFileSync("src/lib/store.ts", "utf8");

  assert.match(catalog, /id:\s*"general-worker".*name:\s*"العامل العام"/);
  assert.match(tones, /"general-worker":/);
  assert.match(briefs, /"general-worker":/);
  assert.match(dialog, /GeneralWorkerPanel/);
  assert.match(dialog, /formatGeneralWorkerNote/);
  assert.match(dialog, /byTime:\s*isGeneralWorker && workerQuote \? workerQuote\.byTime : undefined/);
  assert.match(store, /byTime:\s*draft\.byTime/);
  assert.match(store, /base\.byTime === false \? false :/);
  assert.match(store, /job\.byTime === false \? false :/);

  assert.equal(existsSync("public/trades/general-worker.jpg"), true);
  assert.equal(existsSync("public/trades/general-worker.webp"), true);
  assert.ok(statSync("public/trades/general-worker.webp").size > 1000);
});
