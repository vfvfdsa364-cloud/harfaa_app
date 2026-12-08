import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("الطلب المفتوح يُحفظ في openOffers ولا يعترض الطلبات اللحظية أو التنبيه", () => {
  const server = readFileSync(new URL("./match-desk.server.ts", import.meta.url), "utf8");
  const alarm = readFileSync(new URL("../components/captain-alarm.tsx", import.meta.url), "utf8");
  const desk = readFileSync(new URL("../components/match-desk.tsx", import.meta.url), "utf8");
  const jobs = readFileSync(new URL("../captain/jobs.tsx", import.meta.url), "utf8");
  const shell = readFileSync(new URL("../components/shell.tsx", import.meta.url), "utf8");

  // 1. captainWatch separates instantOffers from openOffers (including missed open offers)
  const watchStart = server.indexOf("export async function captainWatch");
  const watch = server.slice(watchStart);
  assert.match(watch, /const instantOffers: MatchOfferCard\[] = \[]/);
  assert.match(watch, /const pendingOpenOffers: MatchOfferCard\[] = \[]/);
  assert.match(watch, /missedOpenOffers\(sql, who\.phone/);
  assert.match(watch, /if \(instantOffers\.length\)[\s\S]*offers: instantOffers, openOffers/);

  // 2. respondOffer skips markBusy and preserves pending offers when accepting an open request
  const respondStart = server.indexOf("export async function respondOffer");
  const respondEnd = server.indexOf("export async function customerRespond");
  const respond = server.slice(respondStart, respondEnd);
  assert.match(respond, /const isOpen = row\.mode === "open"/);
  assert.match(respond, /if \(!isOpen\) \{[\s\S]*markBusy/);
  assert.match(respond, /if \(!isOpen\) \{[\s\S]*status = 'expired'/);

  // 3. CaptainAlarm ignores open offers for ringing/banner so only instant offers ring
  assert.match(alarm, /item\.id && !item\.revealed && item\.mode !== "open"/);
  assert.match(alarm, /setOpenOffers/);

  // 4. CaptainJobs mounts CaptainOpenOffers and Shell badge counts open offers
  assert.match(desk, /export function CaptainOpenOffers/);
  assert.match(jobs, /<CaptainOpenOffers \/>/);
  assert.match(shell, /freshJobs \+ openOffersCount/);
});
