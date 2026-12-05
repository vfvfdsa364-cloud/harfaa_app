import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { arrivalKeepsClock, arrivedPatch, workStartPatch } from "./work-clock.ts";

describe("arrival does not start the fare clock", () => {
  it("markArrived and the arrival signal stay on arrived without workAt", () => {
    const next = arrivedPatch({ stage: "go", entry: false, workAt: undefined });
    assert.equal(next.stage, "arrived");
    assert.equal(next.workAt, undefined);
    assert.equal(next.entry, false);
    assert.equal(arrivalKeepsClock(next), false);
  });

  it("does not rewind a job that already started", () => {
    const started = { stage: "work", workAt: 1_700_000_000_000, entry: true };
    assert.equal(arrivedPatch(started), started);
  });

  it("opens the clock only from the work-start confirmation", () => {
    const started = workStartPatch({ stage: "arrived", entry: true, workAt: undefined }, 5_000);
    assert.equal(started.stage, "work");
    assert.equal(started.entry, true);
    assert.equal(started.workAt, 5_000);
  });

  it("keeps the saved workAt when work is confirmed again", () => {
    const again = workStartPatch({ stage: "work", workAt: 1_000, entry: true }, 9_000);
    assert.equal(again.workAt, 1_000);
  });
});
