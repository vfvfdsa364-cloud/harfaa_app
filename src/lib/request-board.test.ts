import assert from "node:assert/strict";
import test from "node:test";
import { splitRequestBoards } from "./request-board.ts";

test("a search older than five and a half minutes stays countable in the finished list", () => {
  const now = 1_000_000;
  const staleAt = now - (30_000 + 5 * 60 * 1000) - 1;
  const rows = [
    { id: "live", status: "sent", createdAt: now - 1000 },
    { id: "stale", status: "sent", createdAt: staleAt },
    { id: "done", status: "done", createdAt: now - 10 },
    { id: "cancelled", status: "cancelled", createdAt: now - 10 },
  ];
  const boards = splitRequestBoards(rows, now);
  assert.deepEqual(boards.open.map((row) => row.id), ["live"]);
  assert.deepEqual(boards.done.map((row) => row.id), ["stale", "done"]);
  assert.deepEqual(boards.cancelled.map((row) => row.id), ["cancelled"]);
  assert.equal(boards.open.length, 1);
  assert.equal(boards.open.length + boards.done.length + boards.cancelled.length, rows.length);
});
