import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("حجز محفظة حرفة يتحقق من verifiedPhone قبل كوكي الجلسة ويمرر كابتن الطلب المقبول", () => {
  const wallet = readFileSync(new URL("./wallet.ts", import.meta.url), "utf8");
  const liveJobs = readFileSync(new URL("./live-jobs.ts", import.meta.url), "utf8");

  assert.match(wallet, /if \(phone === ZAIN_CASH_NUMBER && verifiedPhone !== phone\)/);
  assert.doesNotMatch(wallet, /const own = \(await accountPhone\(\)\) \|\| verifiedPhone/);
  assert.ok(wallet.indexOf("from wallet_holds where job_id = ${job.id}") < wallet.indexOf("if (phone === ZAIN_CASH_NUMBER && verifiedPhone !== phone)"));
  assert.match(wallet, /const actor = await openCaptain\(data\.phone, data\.deviceKey\);/);
  assert.match(wallet, /await chargeJob\(sql, \{ \.\.\.data, phone: actor\.phone, stage: "work", status: "accepted" \}, "", "", actor\.phone\);/);
  assert.match(liveJobs, /\(actor\.role === "captain" \|\| actor\.role === "owner"\) && actor\.phone === rowMaker/);
  assert.match(liveJobs, /prev && prev\.makerId && prev\.makerId === row\.makerId && \(prev\.status === "accepted" \|\| prev\.status === "matched"\)/);
  assert.match(liveJobs, /prev\.status === "arrived" \|\| prev\.status === "working"/);
  assert.match(liveJobs, /acceptedCaptain && acceptedCaptain === rowMaker/);
  assert.match(wallet, /async function captainConfirmedJob\(/);
  assert.match(wallet, /if \(own !== phone && !\(await captainConfirmedJob\(sql, job\.id, phone\)\)\)/);
});
