import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { livePullSql } from "./live-pull.ts";

const STAMP = 1796496051661;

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

test("a millisecond since value is read as bigint, not integer", async () => {
  const query = livePullSql({ phone: "07800000000", tradeId: "", cityId: "", wide: "", since: STAMP }, STAMP);
  assert.ok(query);
  assert.match(query.text, /\$2::bigint = 0/);
  assert.match(readFileSync(new URL("./live-jobs.ts", import.meta.url), "utf8"), /since\}::bigint = 0/);
  const db = new PGlite();
  await db.exec(`
    create table live_jobs (
      id text primary key,
      phone text not null,
      owner_phone text not null default '',
      status text not null,
      payload text not null,
      updated_at bigint not null
    )
  `);
  await db.query(
    "insert into live_jobs (id, phone, owner_phone, status, payload, updated_at) values ($1,$2,$3,$4,$5,$6)",
    ["j1", "07800000000", "07800000000", "done", "{}", STAMP + 1500],
  );
  const rows = await db.query(query.text, query.params);
  assert.equal(rows.rows.length, 1);
  const bare = db.query("select 1 from live_jobs where ($1 = 0 or updated_at > $1)", [STAMP]);
  await assert.rejects(bare, /out of range for type integer/);
});

test("a city captain pull filters trade and city together", () => {
  const query = livePullSql({ phone: "", tradeId: "gas", cityId: "baghdad", wide: "", since: 0 }, 10);
  assert.ok(query);
  assert.match(query.text, /trade_id = \$1 and city_id = \$2/);
  assert.equal(query.params[0], "gas");
  assert.equal(query.params[1], "baghdad");
});
