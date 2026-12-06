import assert from "node:assert/strict";
import test from "node:test";
import { canFinishStage } from "./finish-stage.ts";

test("an agreed job can be finished before the work meter starts", () => {
  assert.equal(canFinishStage("go"), true);
  assert.equal(canFinishStage("arrived"), true);
  assert.equal(canFinishStage("work"), true);
  assert.equal(canFinishStage("ask"), false);
  assert.equal(canFinishStage("offer"), false);
  assert.equal(canFinishStage(""), false);
});
