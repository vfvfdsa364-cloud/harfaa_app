import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("حجز محفظة حرفة يتحقق من verifiedPhone قبل كوكي الجلسة ويمرر كابتن الطلب المقبول", () => {
  const wallet = readFileSync(new URL("./wallet.ts", import.meta.url), "utf8");
  const liveJobs = readFileSync(new URL("./live-jobs.ts", import.meta.url), "utf8");

  assert.match(wallet, /if \(phone === ZAIN_CASH_NUMBER && verifiedPhone !== phone\)/);
  assert.doesNotMatch(wallet, /const own = \(await accountPhone\(\)\) \|\| verifiedPhone/);
  assert.match(liveJobs, /prev && prev\.makerId && prev\.makerId === row\.makerId && \(prev\.status === "accepted" \|\| prev\.status === "matched"\)/);
});
