import test from "node:test";
import assert from "node:assert/strict";
import {
  computeOnlinePaymentSplit,
  summarizeOwnerZainCash,
  validateOwnerWithdrawal,
} from "./finance-ledger.ts";

test("computeOnlinePaymentSplit deducts 10% commission and credits 90% to captain", () => {
  const split = computeOnlinePaymentSplit({ amount: 25000, feeRate: 10, existingHeldFee: 2500, trialFree: false });
  assert.equal(split.grossAmount, 25000);
  assert.equal(split.commission, 2500);
  assert.equal(split.captainNet, 22500);
  assert.equal(split.releaseHeldAmount, 2500);
});

test("computeOnlinePaymentSplit waives commission during free trial", () => {
  const split = computeOnlinePaymentSplit({ amount: 30000, feeRate: 10, trialFree: true });
  assert.equal(split.commission, 0);
  assert.equal(split.captainNet, 30000);
});

test("computeOnlinePaymentSplit rejects out-of-range amounts", () => {
  assert.throws(() => computeOnlinePaymentSplit({ amount: 500 }), /1,000/);
  assert.throws(() => computeOnlinePaymentSplit({ amount: 9_000_000 }), /5,000,000/);
});

test("summarizeOwnerZainCash consolidates captain topups, customer topups, commissions, and withdrawals", () => {
  const summary = summarizeOwnerZainCash([
    { source: "CAPTAIN_TOPUP", amount: 20000 },
    { source: "CAPTAIN_TOPUP", amount: 15000 },
    { source: "CUSTOMER_TOPUP", amount: 50000 },
    { source: "COMMISSION", amount: 2500 },
    { source: "COMMISSION", amount: 1500 },
    { source: "WITHDRAWAL", amount: 30000 },
  ]);
  assert.equal(summary.captainWalletInflow, 35000);
  assert.equal(summary.customerWalletInflow, 50000);
  assert.equal(summary.commissionsInflow, 4000);
  assert.equal(summary.grossZainCashTotal, 89000);
  assert.equal(summary.totalWithdrawn, 30000);
  assert.equal(summary.availableToWithdraw, 0);
  assert.equal(summary.overdrawn, 26000);
});

test("available withdrawal is commission profit only", () => {
  const summary = summarizeOwnerZainCash([
    { source: "CAPTAIN_TOPUP", amount: 20000 },
    { source: "CUSTOMER_TOPUP", amount: 50000 },
    { source: "COMMISSION", amount: 8000 },
    { source: "WITHDRAWAL", amount: 3000 },
  ]);
  assert.equal(summary.availableToWithdraw, 5000);
  assert.equal(summary.overdrawn, 0);
  assert.equal(summary.grossZainCashTotal, 78000);
});

test("validateOwnerWithdrawal rejects amounts exceeding available balance or bad phone", () => {
  assert.deepEqual(
    validateOwnerWithdrawal({ amount: 15000, availableToWithdraw: 59000, destinationPhone: "07824283286" }),
    { amount: 15000, destinationPhone: "07824283286" },
  );
  assert.throws(
    () => validateOwnerWithdrawal({ amount: 60000, availableToWithdraw: 59000, destinationPhone: "07824283286" }),
    /أرباح العمولة المتاحة/,
  );
  assert.throws(
    () => validateOwnerWithdrawal({ amount: 5000, availableToWithdraw: 59000, destinationPhone: "12345" }),
    /رقم محفظة زين كاش/,
  );
});
