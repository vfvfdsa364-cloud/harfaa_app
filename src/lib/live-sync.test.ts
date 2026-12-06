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

  it("does not reapply a server snapshot already on the phone", () => {
    assert.equal(
      shouldTakeLive({ status: "accepted", stage: "go", syncedAt: 100, serverAt: 5000 }, { status: "accepted", stage: "go", updatedAt: 5000 }),
      false,
    );
  });

  it("takes entry confirmation, work closing, and post-done rating updates", () => {
    assert.equal(
      shouldTakeLive({ status: "accepted", stage: "arrived", serverAt: 0 }, { status: "accepted", stage: "arrived", updatedAt: 100 }),
      true,
    );
    assert.equal(
      shouldTakeLive({ status: "accepted", stage: "arrived", serverAt: 100 }, { status: "accepted", stage: "arrived", updatedAt: 200 }),
      true,
    );
    assert.equal(
      shouldTakeLive({ status: "accepted", stage: "work", serverAt: 200 }, { status: "accepted", stage: "work", updatedAt: 300 }),
      true,
    );
    assert.equal(
      shouldTakeLive({ status: "done", stage: "work", serverAt: 300 }, { status: "done", stage: "work", updatedAt: 400 }),
      true,
    );
  });
});
