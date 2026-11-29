import assert from "node:assert/strict";
import { createServer } from "vite";
import { PGlite } from "@electric-sql/pglite";

const vite = await createServer({ root: "/workspace", server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
const match = await vite.ssrLoadModule("/src/lib/match.ts");
const geo = await vite.ssrLoadModule("/src/lib/geo.ts");
const catalog = await vite.ssrLoadModule("/src/data/catalog.ts");
const sample = catalog.TRADES.slice(0, 8);
for (const trade of sample) {
  assert.equal(catalog.sameTrade(trade.id, trade.name), true);
  assert.equal(catalog.sameTrade(trade.id, trade.id), true);
}
assert.equal(catalog.sameTrade(sample[0].id, sample[1].id), false);

const here = { lat: 33.3152, lng: 44.3661 };
const near = { lat: 33.31521, lng: 44.3661 };
const far = { lat: 33.8, lng: 44.3661 };
const nearKm = geo.kmBetween(here, near);
const farKm = geo.kmBetween(here, far);
assert.ok(nearKm < match.QUICK_KM, `القريب يجب أن يكون داخل ٣٠ كم، كان ${nearKm}`);
assert.ok(farKm > match.QUICK_KM, `البعيد يجب أن يكون خارج ٣٠ كم، كان ${farKm}`);
const good = { lat: here.lat, lng: here.lng, accuracy: 8 };
const noisy = { lat: far.lat, lng: far.lng, accuracy: 800 };
assert.equal(geo.chooseFix(good, noisy), good);
const tighter = { lat: near.lat, lng: near.lng, accuracy: 6 };
assert.equal(geo.chooseFix(good, tighter)?.accuracy, 6);
const blended = geo.blendFixes([
  { lat: here.lat, lng: here.lng, accuracy: 12 },
  { lat: near.lat, lng: near.lng, accuracy: 8 },
]);
assert.ok(blended && geo.kmBetween(here, blended) * 1000 < 5);
const held = geo.blendFixes([
  { lat: here.lat, lng: here.lng, accuracy: 10 },
  { lat: far.lat, lng: far.lng, accuracy: 10 },
]);
assert.equal(held.lat, far.lat);
const box = geo.kmBox(here, match.QUICK_KM);
assert.ok(near.lat >= box.minLat && near.lat <= box.maxLat && near.lng >= box.minLng && near.lng <= box.maxLng);
assert.ok(far.lat < box.minLat || far.lat > box.maxLat || far.lng < box.minLng || far.lng > box.maxLng);

const db = new PGlite();
await db.exec(`
  create table live_jobs (
    id text primary key,
    accepted_captain text not null default '',
    status text not null,
    expires_at bigint,
    updated_at bigint
  );
  create table match_offers (
    id text primary key,
    order_id text not null,
    captain_id text not null,
    status text not null
  );
`);
const expires = Date.now() + 30_000;
await db.query(
  "insert into live_jobs (id, accepted_captain, status, expires_at, updated_at) values ($1, '', 'new', $2, $3)",
  ["order-1", expires, Date.now()],
);
await db.query("insert into match_offers (id, order_id, captain_id, status) values ($1, $2, $3, 'pending'), ($4, $2, $5, 'pending')", [
  "offer-a",
  "order-1",
  "07700000001",
  "offer-b",
  "07700000002",
]);

const first = await db.query(
  `update live_jobs
   set accepted_captain = $1, status = 'matched', updated_at = $2
   where id = $3 and accepted_captain = '' and expires_at > $2
     and status not in ('cancelled', 'done', 'declined', 'accepted')
   returning id`,
  ["07700000001", Date.now(), "order-1"],
);
assert.equal(first.rows.length, 1);
await db.query("update match_offers set status = 'accepted' where id = $1 and status = 'pending'", ["offer-a"]);
await db.query("update match_offers set status = 'closed' where order_id = $1 and id <> $2 and status = 'pending'", ["order-1", "offer-a"]);

const second = await db.query(
  `update live_jobs
   set accepted_captain = $1, status = 'matched', updated_at = $2
   where id = $3 and accepted_captain = '' and expires_at > $2
     and status not in ('cancelled', 'done', 'declined', 'accepted')
   returning id`,
  ["07700000002", Date.now(), "order-1"],
);
assert.equal(second.rows.length, 0);
const closed = await db.query("select status from match_offers where id = $1", ["offer-b"]);
assert.equal(closed.rows[0].status, "closed");
const kept = await db.query("select accepted_captain from live_jobs where id = $1", ["order-1"]);
assert.equal(kept.rows[0].accepted_captain, "07700000001");

await vite.close();
console.log("quick-order-cycle ok");
