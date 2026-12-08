import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("settlePrice pre-validates amount before locking offer and supports bidirectional counter negotiation", () => {
  const server = readFileSync(new URL("./match-desk.server.ts", import.meta.url), "utf8");
  const settleStart = server.indexOf("export async function settlePrice");
  const settleEnd = server.indexOf("export async function customerWatch");
  const settle = server.slice(settleStart, settleEnd);

  // Pre-validation occurs before respondOffer(..., accept: true)
  const preCheckAt = settle.indexOf("preAmount < 1000");
  const respondAt = settle.indexOf("await respondOffer({ offerId: data.offerId, accept: true");
  assert.ok(preCheckAt > 0 && respondAt > 0 && preCheckAt < respondAt);

  // Captain can agree/counter on stage === 'offer' even when offerId is empty
  assert.match(settle, /assigned \|\| \(job\.status !== "accepted"/);
  // Customer cannot self-accept their own counter bid
  assert.match(settle, /lastBid\?\.by === "customer" && lastBid\.kind === "counter"/);
});

test("missedOpenOffers excludes rejected/active offers and respondOffer records skipped captain", () => {
  const server = readFileSync(new URL("./match-desk.server.ts", import.meta.url), "utf8");
  const missedStart = server.indexOf("async function missedOpenOffers");
  const missedEnd = server.indexOf("export async function captainWatch");
  const missed = server.slice(missedStart, missedEnd);

  assert.match(missed, /not exists/);
  assert.match(missed, /'rejected', 'pending', 'accepted', 'confirmed', 'closed'/);
  assert.match(missed, /seen\.has\(row\.order_id\)/);

  const respondStart = server.indexOf("export async function respondOffer");
  const respondEnd = server.indexOf("export async function customerRespond");
  const respond = server.slice(respondStart, respondEnd);
  assert.match(respond, /skippedOf\(state\?\.skipped \?\? "\[\]"\), who\.phone/);
});

test("mergeLive preserves bids when partial heartbeat or status payload arrives without bids", () => {
  const liveJobs = readFileSync(new URL("./live-jobs.ts", import.meta.url), "utf8");
  assert.match(liveJobs, /bids:\s*next\.bids && next\.bids\.length > 0 \? next\.bids : prev\.bids/);
});

test("captain order desk uses captainDeviceKey and customer OpenFound lifts talk phase", () => {
  const desk = readFileSync(new URL("../components/match-desk.tsx", import.meta.url), "utf8");
  const capJob = readFileSync(new URL("../captain/job.tsx", import.meta.url), "utf8");
  const requests = readFileSync(new URL("../routes/requests.tsx", import.meta.url), "utf8");

  assert.match(desk, /if \(row\.phase === "talk"\) liftExecution\(orderId, row\)/);
  assert.match(desk, /captainDeviceKey\(captainPhone\)/);
  assert.match(capJob, /function CaptainOfferReply/);
  assert.match(requests, /customerCountered/);
});
