import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { isBookingTrade, meetLabel, shopVisit } from "./visit.ts";

const SIX_REVERSED_TRADES = ["barber", "tailor", "mechanic", "autobody", "autoelec", "diag"] as const;

test("reversed customer-to-shop flow is strictly scoped to the 6 booking trades only", () => {
  for (const id of SIX_REVERSED_TRADES) {
    assert.equal(isBookingTrade(id), true, `${id} must be one of the 6 booking trades`);
    assert.equal(shopVisit(id, "shop"), true);
    assert.equal(shopVisit(id, undefined), true);
    assert.equal(shopVisit(id, "captain"), false);
  }

  // Non-booking trades NEVER activate reversed shop flow even if meet="shop" is passed
  for (const id of ["electric", "plumb", "phones", "cleaning", "car-taxi", "general-worker"]) {
    assert.equal(isBookingTrade(id), false, `${id} must NOT be a booking trade`);
    assert.equal(shopVisit(id, "shop"), false);
    assert.equal(shopVisit(id, "captain"), false);
    assert.equal(shopVisit(id, undefined), false);
  }

  assert.equal(meetLabel("captain"), "مجيء الكابتن إلى الزبون");
  assert.equal(meetLabel("shop"), "مجيء الزبون إلى المحل");
});

test("order dialog, sub-order page, and captain desk expose captain vs customer visit strictly for the 6 booking trades", () => {
  const dialog = readFileSync("src/components/request-dialog.tsx", "utf8");
  const sub = readFileSync("src/routes/sub.tsx", "utf8");
  const capJob = readFileSync("src/captain/job.tsx", "utf8");
  const capCard = readFileSync("src/captain/job-card.tsx", "utf8");

  assert.match(dialog, /const booking = customerVisits\(tradeId\)/);
  assert.match(dialog, /\{booking && \(/);
  assert.match(dialog, /مجيء الكابتن إليك/);
  assert.match(dialog, /مجيء الزبون إلى المحل/);
  assert.match(dialog, /meet:\s*effectiveSubMeet/);

  assert.match(sub, /const isBooking = Boolean\(trade && isBookingTrade\(trade\.id\)\)/);
  assert.match(sub, /\{isBooking && \(/);
  assert.match(sub, /مجيء الكابتن للموقع/);
  assert.match(sub, /مجيء الزبون إلى المحل/);
  assert.match(sub, /meet=\{isBooking \? meet : null\}/);

  assert.match(capJob, /isBookingTrade\(job\.tradeId\) && job\.requestId && stage === "confirm"/);
  assert.match(capCard, /customerVisits\(job\.tradeId\) && <p/);
});
