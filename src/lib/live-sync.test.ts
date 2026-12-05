import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { shouldTakeLive } from "./live-sync.ts";

describe("shouldTakeLive", () => {
  it("keeps a newer agreement even if the phone clock is ahead", () => {
    assert.equal(
      shouldTakeLive({ status: "accepted", stage: "offer", syncedAt: Date.now() + 60_000, serverAt: 100 }, { status: "accepted", stage: "ask", updatedAt: 200, quote: 25000 }),
      true,
    );
  });

  it("does not roll the deal back to an older stage", () => {
    assert.equal(
      shouldTakeLive({ status: "accepted", stage: "ask", syncedAt: 500, serverAt: 100 }, { status: "accepted", stage: "offer", updatedAt: 400, quote: 25000 }),
      false,
    );
  });

  it("accepts the captain's yes and a cancellation", () => {
    assert.equal(shouldTakeLive({ status: "accepted", stage: "ask", serverAt: 10 }, { status: "accepted", stage: "go", updatedAt: 11 }), true);
    assert.equal(shouldTakeLive({ status: "accepted", stage: "go", serverAt: 10 }, { status: "cancelled", stage: "go", updatedAt: 9 }), true);
  });

  it("takes a newer location even when this phone clock is ahead", () => {
    assert.equal(
      shouldTakeLive(
        { status: "accepted", stage: "go", syncedAt: Date.now() + 120_000, serverAt: 1000 },
        { status: "accepted", stage: "go", updatedAt: 5000 },
      ),
      true,
    );
  });

  it("does not let a radar rewrite undo an accepted order", () => {
    assert.equal(
      shouldTakeLive({ status: "accepted", stage: "ask", serverAt: 100 }, { status: "new", stage: "work", updatedAt: 900, quote: 25000 }),
      false,
    );
    assert.equal(
      shouldTakeLive({ status: "sent", stage: "confirm", serverAt: 100 }, { status: "new", stage: "go", updatedAt: 900 }),
      false,
    );
  });

  it("does not reapply a server snapshot already on the phone", () => {
    assert.equal(
      shouldTakeLive({ status: "accepted", stage: "go", syncedAt: 100, serverAt: 5000 }, { status: "accepted", stage: "go", updatedAt: 5000 }),
      false,
    );
  });
});
