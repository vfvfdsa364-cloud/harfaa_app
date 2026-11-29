import assert from "node:assert/strict";
import { test } from "node:test";
import { livePullSql } from "./live-pull.ts";

test("an empty pull does not touch the table", () => {
  assert.equal(livePullSql({ phone: "", tradeId: "", cityId: "", wide: "", since: 0 }, 10), null);
});

test("a customer pull uses phone and owner indexes, not a full scan", () => {
  const query = livePullSql({ phone: "07800000000", tradeId: "", cityId: "baghdad", wide: "", since: 50 }, 10);
  assert.ok(query);
  assert.match(query.text, /phone = \$1/);
  assert.match(query.text, /owner_phone = \$5/);
  assert.doesNotMatch(query.text, /trade_id/);
  assert.deepEqual(query.params, ["07800000000", 50, 50, 10, "07800000000", 50, 50, 10]);
});

test("a city captain pull filters trade and city together", () => {
  const query = livePullSql({ phone: "", tradeId: "gas", cityId: "baghdad", wide: "", since: 0 }, 10);
  assert.ok(query);
  assert.match(query.text, /trade_id = \$1 and city_id = \$2/);
  assert.equal(query.params[0], "gas");
  assert.equal(query.params[1], "baghdad");
});
