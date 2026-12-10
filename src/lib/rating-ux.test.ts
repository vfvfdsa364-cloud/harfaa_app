import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  RATING_LEVELS,
  RATING_SPARKLES,
  ratingLevelFor,
  ratingTagsFor,
} from "./rating-ux.ts";

test("rating levels cover 1..5 stars with Arabic labels and celebratory flags", () => {
  assert.equal(RATING_LEVELS.length, 5);
  assert.equal(ratingLevelFor(0), null);
  assert.equal(ratingLevelFor(6), null);

  const one = ratingLevelFor(1);
  const four = ratingLevelFor(4);
  const five = ratingLevelFor(5);

  assert.ok(one && one.word === "سيئ" && one.celebratory === false);
  assert.ok(four && four.word === "جيد جداً" && four.celebratory === true);
  assert.ok(five && five.word === "ممتاز" && five.celebratory === true);
});

test("ratingTagsFor adapts context-aware Arabic quick tags by star tier and target", () => {
  assert.deepEqual(ratingTagsFor(0), []);
  const captainHigh = ratingTagsFor(5, "captain");
  const captainLow = ratingTagsFor(2, "captain");
  const customerHigh = ratingTagsFor(5, "customer");
  const customerLow = ratingTagsFor(2, "customer");

  assert.ok(captainHigh.includes("دقيق بالموعد"));
  assert.ok(captainHigh.includes("شغل نظيف ومرتب"));
  assert.ok(captainLow.includes("تأخير بالوصول"));
  assert.ok(customerHigh.includes("تعامل راقي"));
  assert.ok(customerLow.includes("تأخير بالاستقبال"));
  assert.ok(RATING_SPARKLES.length >= 6);
});

test("motion system and animated rating components are wired cleanly while preserving store API", () => {
  const css = readFileSync("src/styles.css", "utf8");
  const rateCaptain = readFileSync("src/components/rate-captain.tsx", "utf8");
  const captainJob = readFileSync("src/captain/job.tsx", "utf8");
  const home = readFileSync("src/routes/index.tsx", "utf8");
  const requests = readFileSync("src/routes/requests.tsx", "utf8");
  const dialog = readFileSync("src/components/request-dialog.tsx", "utf8");
  const shell = readFileSync("src/components/shell.tsx", "utf8");

  assert.match(css, /@keyframes harfaa-star-pop/);
  assert.match(css, /@keyframes harfaa-check-draw/);
  assert.match(css, /@keyframes harfaa-sparkle-burst/);
  assert.match(css, /@keyframes harfaa-sheet-in/);
  assert.match(css, /prefers-reduced-motion: reduce/);

  assert.match(rateCaptain, /rateCaptain\(requestId, picked\)/);
  assert.match(rateCaptain, /harfaa-star-pop/);
  assert.match(rateCaptain, /harfaa-check-draw/);
  assert.match(rateCaptain, /harfaa-sparkle/);

  assert.match(captainJob, /InteractiveStarRow/);
  assert.match(captainJob, /rateCustomer\(job\.id, stars\)/);

  assert.match(home, /harfaa-card/);
  assert.match(home, /harfaa-img-zoom/);
  assert.match(requests, /loadRatingHighlights/);
  assert.match(dialog, /harfaa-sheet-in/);
  assert.match(shell, /harfaa-tap/);
});
