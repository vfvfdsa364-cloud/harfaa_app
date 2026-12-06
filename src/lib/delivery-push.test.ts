import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { Sql } from "./db.ts";
import { duePull } from "./delivery-rules.ts";
import {
  claimNotice,
  ensurePendingOfferIndex,
  expireStuckClaim,
  insertPendingOffer,
  syncOfferPush,
} from "./offer-guard.ts";
import { nextPushAction, pushRecord, subscriptionFingerprint } from "./push-record.ts";

function asSql(db: PGlite): Sql {
  const run = async (text: string, params: unknown[] = []) => {
    const result = await db.query(text, params);
    return result.rows as Record<string, unknown>[];
  };
  const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0] ?? "";
    values.forEach((value, index) => {
      text += `$${index + 1}${strings[index + 1] ?? ""}`;
    });
    return run(text, values);
  }) as Sql;
  sql.query = <T = Record<string, unknown>>(text: string, params?: unknown[]) => run(text, params) as Promise<T[]>;
  return sql;
}

async function base() {
  const db = new PGlite();
  await db.exec(`
    create table match_offers (
      id text primary key,
      order_id text not null,
      captain_id text not null,
      status text not null,
      created_at bigint not null,
      expires_at bigint not null
    );
    create table match_notices (
      id text primary key,
      order_id text not null,
      captain_id text not null,
      attempt integer not null default 1,
      created_at bigint not null,
      ok boolean not null default false
    );
  `);
  return { db, sql: asSql(db) };
}

test("السحب لا يتكرر خلال ثانية ونصف", () => {
  assert.equal(duePull(1_000, 0), true);
  assert.equal(duePull(2_000, 1_000), false);
  assert.equal(duePull(2_500, 1_000), true);
});

test("قبول Push ليس استلام الهاتف", () => {
  const row = pushRecord("accepted");
  assert.deepEqual(row, { ok: true, pushState: "accepted", fail: "" });
  assert.equal("seen" in row, false);
  assert.deepEqual(pushRecord("no-subscription"), { ok: false, pushState: "no-subscription", fail: "no-subscription" });
  assert.deepEqual(pushRecord("failed", "410"), { ok: false, pushState: "failed", fail: "410" });
});

test("قرار إعادة المحاولة يميز الحالات", () => {
  const same = subscriptionFingerprint(["https://push.example/a"]);
  assert.equal(nextPushAction({ state: null, attempt: 0, ageMs: 0, storedFingerprint: "", currentFingerprint: "" }).kind, "claim");
  assert.equal(nextPushAction({ state: "attempted", attempt: 1, ageMs: 10_000, storedFingerprint: "", currentFingerprint: "" }).kind, "wait");
  assert.equal(nextPushAction({ state: "attempted", attempt: 1, ageMs: 60_000, storedFingerprint: "", currentFingerprint: "" }).kind, "expire-claim");
  assert.equal(nextPushAction({ state: "accepted", attempt: 1, ageMs: 99_000, storedFingerprint: "", currentFingerprint: "" }).kind, "stop");
  assert.equal(nextPushAction({ state: "failed", attempt: 1, ageMs: 10_000, storedFingerprint: "", currentFingerprint: "" }).kind, "wait");
  assert.deepEqual(nextPushAction({ state: "failed", attempt: 1, ageMs: 30_000, storedFingerprint: "", currentFingerprint: "" }), { kind: "claim", attempt: 2 });
  assert.equal(nextPushAction({ state: "failed", attempt: 2, ageMs: 30_000, storedFingerprint: "", currentFingerprint: "" }).kind, "wait");
  assert.deepEqual(nextPushAction({ state: "failed", attempt: 2, ageMs: 120_000, storedFingerprint: "", currentFingerprint: "" }), { kind: "claim", attempt: 3 });
  assert.equal(nextPushAction({ state: "failed", attempt: 3, ageMs: 999_000, storedFingerprint: "", currentFingerprint: "" }).kind, "stop");
  assert.equal(nextPushAction({ state: "no-subscription", attempt: 1, ageMs: 999_000, storedFingerprint: same, currentFingerprint: same }).kind, "stop");
  assert.equal(nextPushAction({ state: "no-subscription", attempt: 1, ageMs: 1, storedFingerprint: "", currentFingerprint: "" }).kind, "stop");
  assert.deepEqual(
    nextPushAction({ state: "no-subscription", attempt: 1, ageMs: 1, storedFingerprint: same, currentFingerprint: subscriptionFingerprint(["https://push.example/b"]) }),
    { kind: "claim", attempt: 2 },
  );
});

test("عرض معلّق واحد فقط، وبعد انتهائه يُسمح بصف جديد", async () => {
  const { db, sql } = await base();
  const first = await insertPendingOffer(sql, { id: "o1", orderId: "j1", captainId: "07000000001", now: 1, expires: 100 });
  const second = await insertPendingOffer(sql, { id: "o2", orderId: "j1", captainId: "07000000001", now: 2, expires: 100 });
  assert.equal(first, "o1");
  assert.equal(second, null);
  const raced = await Promise.all([
    insertPendingOffer(sql, { id: "o3", orderId: "j2", captainId: "07000000002", now: 3, expires: 100 }),
    insertPendingOffer(sql, { id: "o4", orderId: "j2", captainId: "07000000002", now: 4, expires: 100 }),
  ]);
  assert.equal(raced.filter(Boolean).length, 1);
  await db.exec(`update match_offers set status = 'expired' where id = 'o1'`);
  const again = await insertPendingOffer(sql, { id: "o5", orderId: "j1", captainId: "07000000001", now: 5, expires: 200 });
  assert.equal(again, "o5");
  const rows = await db.query<{ id: string; status: string }>("select id, status from match_offers where order_id = 'j1' order by id");
  assert.deepEqual(rows.rows.map((row) => row.status).sort(), ["expired", "pending"]);
  await db.exec(`update match_offers set status = 'accepted' where id = 'o5'`);
  await db.exec(`update match_offers set status = 'closed' where id = 'o3' or id = 'o4'`);
  assert.equal(await ensurePendingOfferIndex(sql), "ready");
});

test("التكرار المعلق يمنع الفهرس ولا يغيّر الصفوف", async () => {
  const { db, sql } = await base();
  await db.exec(`
    insert into match_offers (id, order_id, captain_id, status, created_at, expires_at) values
    ('a', 'j', '07000000009', 'pending', 1, 10),
    ('b', 'j', '07000000009', 'pending', 2, 10)
  `);
  const before = await db.query("select id, status from match_offers order by id");
  assert.equal(await ensurePendingOfferIndex(sql), "blocked");
  assert.equal(await insertPendingOffer(sql, { id: "c", orderId: "j", captainId: "07000000009", now: 3, expires: 10 }), null);
  const after = await db.query("select id, status from match_offers order by id");
  assert.deepEqual(after.rows, before.rows);
});

test("حجز المحاولة ذري واسترداد العالق لا يرسل التكرار نفسه", async () => {
  const { db, sql } = await base();
  const now = 1_000_000;
  const first = await claimNotice(sql, {
    id: "n1", offerId: "o1", orderId: "j1", captainId: "07000000001", attempt: 1, now, fingerprint: "",
  });
  const twin = await claimNotice(sql, {
    id: "n1b", offerId: "o1", orderId: "j1", captainId: "07000000001", attempt: 1, now, fingerprint: "",
  });
  assert.equal(first, "n1");
  assert.equal(twin, null);
  let sends = 0;
  await syncOfferPush(sql, {
    id: "n-young", offerId: "o1", orderId: "j1", captainId: "07000000001", now: now + 10_000, open: false, fingerprint: "",
  }, async () => {
    sends += 1;
    return { state: "failed", detail: "should-not-send" };
  });
  assert.equal(sends, 0);
  await syncOfferPush(sql, {
    id: "n2", offerId: "o1", orderId: "j1", captainId: "07000000001", now: now + 61_000, open: false, fingerprint: "",
  }, async () => {
    sends += 1;
    return { state: "failed", detail: "410" };
  });
  assert.equal(sends, 1);
  const notices = await db.query<{ attempt: number; push_state: string; fail: string; ok: boolean }>(
    "select attempt, push_state, fail, ok from match_notices where offer_id = 'o1' order by attempt",
  );
  assert.equal(notices.rows[0]?.fail, "claim-expired");
  assert.equal(notices.rows[0]?.ok, false);
  assert.equal(notices.rows[1]?.fail, "410");
  assert.equal(notices.rows.length, 2);
  const expired = await expireStuckClaim(sql, "n1", now + 61_000);
  assert.equal(expired, false);
});

test("غياب الاشتراك لا يُعاد حتى يظهر اشتراك جديد، وبحد ثلاث محاولات", async () => {
  const { sql } = await base();
  const firstPrint = subscriptionFingerprint(["https://push.example/a"]);
  const nextPrint = subscriptionFingerprint(["https://push.example/b"]);
  let sends = 0;
  const send = async () => {
    sends += 1;
    return { state: "no-subscription" as const, detail: "no-subscription" };
  };
  await syncOfferPush(sql, {
    id: "s1", offerId: "o9", orderId: "j9", captainId: "07000000003", now: 10, open: false, fingerprint: firstPrint,
  }, send);
  assert.equal(sends, 1);
  await syncOfferPush(sql, {
    id: "s2", offerId: "o9", orderId: "j9", captainId: "07000000003", now: 99_999, open: false, fingerprint: firstPrint,
  }, send);
  assert.equal(sends, 1);
  await syncOfferPush(sql, {
    id: "s3", offerId: "o9", orderId: "j9", captainId: "07000000003", now: 100_000, open: false, fingerprint: nextPrint,
  }, send);
  assert.equal(sends, 2);
  await syncOfferPush(sql, {
    id: "s4", offerId: "o9", orderId: "j9", captainId: "07000000003", now: 200_000, open: false, fingerprint: subscriptionFingerprint(["https://push.example/c"]),
  }, async () => {
    sends += 1;
    return { state: "failed", detail: "500" };
  });
  assert.equal(sends, 3);
  await syncOfferPush(sql, {
    id: "s5", offerId: "o9", orderId: "j9", captainId: "07000000003", now: 400_000, open: false, fingerprint: subscriptionFingerprint(["https://push.example/d"]),
  }, async () => {
    sends += 1;
    return { state: "accepted", detail: "" };
  });
  assert.equal(sends, 3);
});

test("القبول والثوابت وإدخال العروض خارج النطاق لم تتغير", () => {
  const server = readFileSync(new URL("./match-desk.server.ts", import.meta.url), "utf8");
  const guard = readFileSync(new URL("./offer-guard.ts", import.meta.url), "utf8");
  const match = readFileSync(new URL("./match.ts", import.meta.url), "utf8");
  const acceptStart = server.indexOf("export async function respondOffer");
  const acceptEnd = server.indexOf("export async function customerRespond");
  const accept = server.slice(acceptStart, acceptEnd);
  assert.match(accept, /for update/);
  assert.doesNotMatch(accept, /insertPendingOffer|ensurePendingOfferIndex|syncOfferPush/);
  assert.equal(server.includes("insert into match_offers"), false);
  assert.equal((guard.match(/insert into match_offers/g) ?? []).length, 1);
  assert.match(match, /MATCH_OFFER_MS = 30_000/);
  assert.match(match, /MATCH_OPEN_MS = 5 \* 60 \* 1000/);
  assert.match(match, /QUICK_KM = 30/);
  assert.match(match, /MATCH_KM = 50/);
  assert.match(match, /RADAR_KM = 50/);
});
