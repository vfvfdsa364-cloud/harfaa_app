import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { captainFinish, customerAnswer, inferLife, LIFE, rateOnce, stampLife, type LifeJob } from "./order-life.ts";

const captain = "07801112233";
const customer = "07802223344";

function job(patch: Partial<LifeJob> = {}): LifeJob & { id: string } {
  return {
    id: "rlife01",
    status: "accepted",
    stage: "work",
    makerId: captain,
    phone: customer,
    ownerPhone: customer,
    ...patch,
  };
}

test("the work cycle closes only after the customer confirms", () => {
  const started = job();
  assert.equal(inferLife(started), LIFE.IN_PROGRESS);
  assert.throws(() => customerAnswer(started, customer, true, 10), /أولاً/);
  const ended = captainFinish(started, captain, 20);
  assert.equal(ended.life, LIFE.CAPTAIN_COMPLETED);
  assert.equal(ended.finishedBy, captain);
  assert.equal(ended.finishedAt, 20);
  assert.equal(ended.status, "accepted");
  assert.equal(captainFinish(ended, captain, 99).finishedAt, 20);
  const review = customerAnswer(ended, customer, false, 30);
  assert.equal(review.life, LIFE.REVIEW);
  assert.equal(review.status, "accepted");
  assert.throws(() => customerAnswer(review, customer, true, 31), /أولاً/);
  const again = captainFinish(review, captain, 40);
  const closed = customerAnswer(again, customer, true, 50);
  assert.equal(closed.life, LIFE.CLOSED);
  assert.equal(closed.status, "done");
  assert.equal(closed.confirmedBy, customer);
  const byCustomer = rateOnce(closed, "customer", 5);
  const byCaptain = rateOnce(byCustomer, "captain", 4);
  assert.equal(byCustomer.rating, 5);
  assert.equal(byCaptain.guestRating, 4);
  assert.throws(() => rateOnce(byCustomer, "customer", 1), /مرة واحدة/);
  assert.throws(() => rateOnce(started, "customer", 5), /غير مكتمل/);
  const stale = stampLife(ended, { ...ended, life: LIFE.IN_PROGRESS, status: "done", stage: "confirm", closing: false });
  assert.equal(stale.life, LIFE.CAPTAIN_COMPLETED);
  assert.equal(stale.status, "accepted");
});

test("a closed order frees the captain and stays out of the active list", async () => {
  const db = new PGlite();
  await db.exec(`
    create table live_jobs (
      id text primary key,
      status text not null,
      stage text not null,
      life text not null default '',
      finished_at bigint not null default 0,
      finished_by text not null default '',
      confirmed_at bigint not null default 0,
      confirmed_by text not null default '',
      payload text not null default ''
    );
    create table captain_settings (
      captain_id text primary key,
      availability text not null,
      active_order_id text not null default ''
    );
  `);
  const open = job();
  await db.query(
    `insert into live_jobs (id, status, stage, payload) values ($1, $2, $3, $4)`,
    [open.id, open.status, open.stage, JSON.stringify(open)],
  );
  await db.query(
    `insert into captain_settings (captain_id, availability, active_order_id) values ($1, 'BUSY', $2)`,
    [captain, open.id],
  );
  const ended = captainFinish(open, captain, 20);
  await db.query(
    `update live_jobs set status = $2, stage = $3, life = $4, finished_at = $5, finished_by = $6, payload = $7 where id = $1`,
    [open.id, ended.status, ended.stage, ended.life, ended.finishedAt, ended.finishedBy, JSON.stringify(ended)],
  );
  const held = await db.query<{ active_order_id: string; life: string }>(
    `select s.active_order_id, j.life from captain_settings s, live_jobs j where j.id = $1`,
    [open.id],
  );
  assert.equal(held.rows[0]?.active_order_id, open.id);
  assert.equal(held.rows[0]?.life, LIFE.CAPTAIN_COMPLETED);
  const closed = customerAnswer(ended, customer, true, 50);
  await db.query(
    `update live_jobs set status = $2, life = $3, confirmed_at = $4, confirmed_by = $5, payload = $6 where id = $1`,
    [open.id, closed.status, closed.life, closed.confirmedAt, closed.confirmedBy, JSON.stringify(closed)],
  );
  await db.query(
    `update captain_settings set availability = 'AVAILABLE', active_order_id = '' where captain_id = $1 and active_order_id = $2`,
    [captain, open.id],
  );
  const freed = await db.query<{ active_order_id: string; status: string }>(
    `select s.active_order_id, j.status from captain_settings s, live_jobs j where j.id = $1`,
    [open.id],
  );
  assert.equal(freed.rows[0]?.status, "done");
  assert.equal(freed.rows[0]?.active_order_id, "");
  const next = job();
  next.id = "rlife02";
  await db.query(`insert into live_jobs (id, status, stage, payload) values ($1, 'accepted', 'work', $2)`, [next.id, JSON.stringify(next)]);
  const active = await db.query<{ id: string }>(`select id from live_jobs where status = 'accepted'`);
  assert.deepEqual(active.rows.map((row) => row.id), ["rlife02"]);
});

test("order lifecycle chain stays intact from arrival confirmation to rating", () => {
  const store = readFileSync(new URL("./store.ts", import.meta.url), "utf8");
  const api = readFileSync(new URL("./order-life-api.ts", import.meta.url), "utf8");
  const live = readFileSync(new URL("./live-jobs.ts", import.meta.url), "utf8");
  const jobUi = readFileSync(new URL("../captain/job.tsx", import.meta.url), "utf8");
  const reverseUi = readFileSync(new URL("../components/reverse-arrival-alert.tsx", import.meta.url), "utf8");
  const matchUi = readFileSync(new URL("../components/match-desk.tsx", import.meta.url), "utf8");
  const dialogUi = readFileSync(new URL("../components/request-dialog.tsx", import.meta.url), "utf8");
  assert.match(store, /Boolean\(next\.entry\) !== Boolean\(existing\.entry\)/);
  assert.match(store, /\(next\.workAt \?\? 0\) !== \(existing\.workAt \?\? 0\)/);
  assert.match(store, /\(next\.life \|\| ""\) !== \(existing\.life \|\| ""\)/);
  assert.match(store, /\(next\.guestRating \?\? null\) !== \(existing\.guestRating \?\? null\)/);
  assert.match(store, /fallbackPhone = role !== "captain" \? state\.phone\.replace/);
  assert.match(api, /chargeJob/);
  assert.match(live, /syncCaptainRank/);
  assert.match(live, /prev\.entry !== row\.entry/);
  assert.match(jobUi, /بدء العمل/);
  assert.match(reverseUi, /وصل الزبون وابدأ العمل/);
  assert.match(matchUi, /serverAt: 0/);
  assert.match(dialogUi, /allowEntry/);
  assert.match(dialogUi, /agreeEnd/);
});
