import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDailyReport,
  buildWeeklyReport,
  compactDinar,
  niceCeiling,
  type EarnJobInput,
  type EarnPaymentInput,
} from "./earnings-report.ts";

// 2026-12-08 12:00 Asia/Baghdad (UTC+3) = 2026-12-08T09:00:00Z (Tuesday)
const NOW = Date.UTC(2026, 11, 8, 9, 0, 0);
const DAY = 86_400_000;

function doneJob(id: string, daysAgo: number, earned: number): EarnJobInput {
  const ts = NOW - daysAgo * DAY;
  return {
    id,
    requestId: `req-${id}`,
    status: "done",
    earned,
    quote: earned,
    createdAt: ts,
    confirmedAt: ts,
  };
}

function trialPay(id: string, amount: number, daysAgo: number): EarnPaymentInput {
  return {
    id: `pay-${id}`,
    requestId: `req-${id}`,
    amount,
    method: "trial",
    note: "فترة التجربة مجانية. لا استقطاع.",
    fee: 0,
    feeRate: 0,
    captainNet: amount,
    feeDeducted: false,
    createdAt: NOW - daysAgo * DAY,
  };
}

test("daily earnings report groups last 7 days in Baghdad time with commission and waived trial payments", () => {
  const jobs: EarnJobInput[] = [
    doneJob("j1", 0, 50_000), // today, cash -> 10% fee = 5,000, net = 45,000
    doneJob("j2", 0, 20_000), // today, trial waived -> 0 fee, net = 20,000
    doneJob("j3", 1, 30_000), // yesterday -> 10% fee = 3,000, net = 27,000
    doneJob("j4", 5, 40_000), // 5 days ago -> 10% fee = 4,000, net = 36,000
    doneJob("j5", 10, 90_000), // outside 7-day window
    { ...doneJob("j6", 0, 100_000), status: "accepted" }, // not done
  ];
  const payments: EarnPaymentInput[] = [trialPay("j2", 20_000, 0)];

  const report = buildDailyReport(jobs, payments, NOW, 7);
  assert.equal(report.buckets.length, 7);
  assert.equal(report.buckets[6].isCurrent, true);
  assert.equal(report.buckets[6].label, "اليوم");
  assert.equal(report.buckets[6].jobsCount, 2);
  assert.equal(report.buckets[6].gross, 70_000);
  assert.equal(report.buckets[6].fee, 5_000);
  assert.equal(report.buckets[6].net, 65_000);

  assert.equal(report.buckets[5].label, "أمس");
  assert.equal(report.buckets[5].net, 27_000);
  assert.equal(report.totalJobs, 4);
  assert.equal(report.totalGross, 140_000);
  assert.equal(report.totalFee, 12_000);
  assert.equal(report.totalNet, 128_000);
  assert.equal(report.bestBucket?.key, report.buckets[6].key);
  assert.equal(report.deltaPct, Math.round(((65_000 - 27_000) / 27_000) * 100));
});

test("weekly earnings report groups Saturday-to-Friday weeks accurately", () => {
  // NOW is Tuesday 2026-12-08. Week start is Saturday 2026-12-05 (3 days ago).
  const jobs: EarnJobInput[] = [
    doneJob("w0a", 0, 40_000), // Tue Dec 8 (current week) -> net 36,000
    doneJob("w0b", 3, 20_000), // Sat Dec 5 (current week) -> net 18,000
    doneJob("w1", 4, 50_000),  // Fri Dec 4 (previous week) -> net 45,000
    doneJob("w3", 20, 80_000), // 3 weeks ago -> net 72,000
  ];

  const report = buildWeeklyReport(jobs, [], NOW, 6);
  assert.equal(report.buckets.length, 6);
  assert.equal(report.buckets[5].isCurrent, true);
  assert.equal(report.buckets[5].label, "هذا الأسبوع");
  assert.equal(report.buckets[5].jobsCount, 2);
  assert.equal(report.buckets[5].net, 54_000);
  assert.equal(report.buckets[4].label, "الأسبوع الماضي");
  assert.equal(report.buckets[4].net, 45_000);
  assert.equal(report.deltaPct, 20);
  assert.equal(report.totalJobs, 4);
  assert.equal(report.totalNet, 171_000);
  assert.equal(report.bestBucket?.net, 72_000);
});

test("compactDinar and niceCeiling format readable chart scales", () => {
  assert.equal(compactDinar(0), "0");
  assert.equal(compactDinar(25_000), "25 ألف");
  assert.equal(compactDinar(1_250_000), "1.3 م");
  assert.equal(niceCeiling(0), 50_000);
  assert.ok(niceCeiling(42_000) >= 48_000);
});
