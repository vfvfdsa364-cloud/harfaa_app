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

test("reversed flow applies exclusively to shop visits while keeping normal visits untouched", () => {
  const orderStatus = readFileSync(new URL("./order-status.ts", import.meta.url), "utf8");
  const deal = readFileSync(new URL("./deal.ts", import.meta.url), "utf8");
  const store = readFileSync(new URL("./store.ts", import.meta.url), "utf8");
  const chime = readFileSync(new URL("./chime.ts", import.meta.url), "utf8");
  const requests = readFileSync(new URL("../routes/requests.tsx", import.meta.url), "utf8");
  const dialog = readFileSync(new URL("../components/request-dialog.tsx", import.meta.url), "utf8");
  const capJob = readFileSync(new URL("../captain/job.tsx", import.meta.url), "utf8");
  const capCard = readFileSync(new URL("../captain/job-card.tsx", import.meta.url), "utf8");
  const alertUi = readFileSync(new URL("../components/reverse-arrival-alert.tsx", import.meta.url), "utf8");
  const prefs = readFileSync(new URL("../components/preferences.tsx", import.meta.url), "utf8");

  // 1. Reversed flow status labels for customer and captain
  assert.match(orderStatus, /row\.tradeId && shopVisit\(row\.tradeId, row\.meet\)/);
  assert.match(orderStatus, /row\.role === "captain" \? "الزبون في الطريق إلى المحل" : "أنت في الطريق إلى المحل"/);
  assert.match(orderStatus, /row\.role === "captain" \? "وصل الزبون إلى المحل" : "وصلت إلى المحل"/);

  // 2. Deal labels
  assert.match(deal, /row\.tradeId && shopVisit\(row\.tradeId, row\.meet\)/);
  assert.match(deal, /row\.role === "captain" \? "الزبون في الطريق إلى المحل" : "في الطريق إلى المحل"/);
  assert.match(deal, /row\.role === "captain" \? "وصل الزبون إلى المحل" : "وصلت إلى المحل"/);

  // 3. Normal flow preserved
  assert.match(orderStatus, /CAPTAIN_ON_WAY:\s*"الحرفي في الطريق إليك"/);
  assert.match(orderStatus, /ARRIVED:\s*"وصل الحرفي"/);

  // 4. Store actions for reversed flow
  assert.match(store, /draft\.meet === "shop"/);
  assert.match(store, /makerById\(draft\.makerId\)/);
  assert.match(store, /initialStatus = autoAcceptShop \? \("accepted" as const\)/);
  assert.match(store, /initialStage = autoAcceptShop \? \("go" as const\)/);
  assert.match(store, /cue = shop \? "ز:وصل الزبون إلى المحل"/);

  // 5. Customer UI & interactive arrival visual/audio alerts
  assert.match(requests, /<ReverseCustomerArrivalCard/);
  assert.match(dialog, /<ReverseCustomerArrivalCard/);
  assert.match(alertUi, /التوجه إلى موقع الكابتن عبر ويز/);
  assert.match(alertUi, /لقد وصلت/);
  assert.match(alertUi, /بانتظار تأكيد الكابتن لوصولك وبدء الخدمة/);
  assert.match(alertUi, /playCustomerArrival\(\)/);
  assert.match(alertUi, /notice\("تم إشعار الكابتن بوصولك للموقع ✓", "ok"\)/);
  assert.match(alertUi, /arrive-enter arrive-pulse/);
  assert.match(alertUi, /إعادة تنبيه الكابتن/);

  // 6. Captain UI & global reverse-flow arrival audio/visual feedback
  assert.match(capJob, /<ReverseCaptainArrivalPanel/);
  assert.match(alertUi, /المسار المعكوس · تأكيد وصول الزبون/);
  assert.match(alertUi, /تأكيد وصول الزبون \(وصل الزبون وابدأ العمل\)/);
  assert.match(alertUi, /playCaptainArrivePing\(\)/);
  assert.match(capCard, /الزبون قادم إلى موقعك/);
  assert.match(capCard, /الزبون وصل للموقع!/);
  assert.match(prefs, /playCaptainArrivePing\(\)/);
  assert.match(chime, /export function playCustomerArrival\(\)/);
  assert.match(chime, /export function playCaptainArrivePing\(\)/);
});

test("compressed 1-tap order dialog uses smart defaults and guarantees delivery with cityPoint fallback", () => {
  const dialog = readFileSync(new URL("../components/request-dialog.tsx", import.meta.url), "utf8");
  const requests = readFileSync(new URL("../routes/requests.tsx", import.meta.url), "utf8");

  assert.match(dialog, /setPrice\(String\(defaultPrice\)\)/);
  assert.match(dialog, /setMore\(false\)/);
  assert.match(dialog, /fallbackPin = point \?\? cityPoint\(cityId\)/);
  assert.match(dialog, /\(builtNote \|\| `طلب \$\{trade\?\.name \?\? "حرفة"\}`\)/);
  assert.match(dialog, /إرسال الطلب الآن/);
  assert.doesNotMatch(dialog, /!way && booking/);
  assert.match(requests, /line-clamp-2/);
});

test("instant offer pops up for captain and transitions directly to Menu 2 without a Details button", () => {
  const alarm = readFileSync(new URL("../components/captain-alarm.tsx", import.meta.url), "utf8");
  const desk = readFileSync(new URL("../components/match-desk.tsx", import.meta.url), "utf8");
  const capCard = readFileSync(new URL("../captain/job-card.tsx", import.meta.url), "utf8");

  assert.match(alarm, /<Dialog\.Root/);
  assert.match(alarm, /<PriceChoice/);
  assert.match(alarm, /setPopupJobId\(nextJobId\)/);
  assert.match(alarm, /<CaptainActivePanel job=\{popupJob\} embedded/);
  assert.match(desk, /harfaa:captain-popup/);
  assert.match(capCard, /<CaptainActivePanel job=\{job\} embedded \/>/);
  assert.doesNotMatch(capCard, /التفاصيل/);
});
