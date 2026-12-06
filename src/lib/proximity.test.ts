import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("./match.ts", import.meta.url), "utf8");
const start = source.indexOf("export function proximityRank");
const end = source.indexOf("export function nextRejection");
const body = source.slice(start, end).replace("export function", "function").replace(/: number/g, "");
const proximityRank = new Function(`${body}; return proximityRank;`)() as (
  km: number,
  accuracyM?: number,
  ageMs?: number,
) => number;

test("a precise phone ranks ahead of a closer fuzzy fix", () => {
  const precise = proximityRank(0.2, 12, 2_000);
  const fuzzy = proximityRank(0.15, 800, 2_000);
  assert.ok(precise < fuzzy);
});

test("a live phone ranks ahead of the same distance from ten minutes ago", () => {
  const live = proximityRank(1, 20, 1_000);
  const old = proximityRank(1, 20, 10 * 60 * 1000);
  assert.ok(live < old);
});

test("unknown location stays last", () => {
  assert.equal(proximityRank(-1, 5, 0), 1_000_000);
  assert.ok(proximityRank(40, 20, 0) < proximityRank(-1, 5, 0));
});
