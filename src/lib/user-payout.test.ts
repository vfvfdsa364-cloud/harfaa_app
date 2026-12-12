import assert from "node:assert/strict";
import test from "node:test";
import { spendableBalance, userWithdrawDecision, userWithdrawNote } from "./user-payout.ts";

test("القابل للسحب هو رصيد المستخدم بعد المعلّق", () => {
  assert.equal(spendableBalance(20000, 5000), 15000);
  assert.equal(spendableBalance(1000, 1000), 0);
  assert.equal(spendableBalance(-100, 0), 0);
});

test("لا يُسحب أكثر من رصيد المستخدم", () => {
  assert.equal(userWithdrawDecision(15000, 999).ok, false);
  assert.equal(userWithdrawDecision(15000, 15000).ok, true);
  assert.equal(userWithdrawDecision(15000, 15001).reason, "over");
});

test("السحب يُكتب باسم المحفظة", () => {
  assert.equal(userWithdrawNote("zain"), "سحب إلى زين كاش");
  assert.equal(userWithdrawNote("asia"), "سحب إلى آسيا حوالة");
  assert.equal(userWithdrawNote("qi"), "سحب إلى سوبر كي");
});
