import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { Sql } from "./db.ts";
import { maybePruneStorage, RETENTION_MS, runStoragePrune, storageHealthReport } from "./storage-prune.server.ts";

function wrapPg(pg: PGlite): Sql {
  const run = async <T>(text: string, params: unknown[]) => {
    const res = await pg.query<T>(text, params);
    return res.rows;
  };
  const sql = (async <T = Record<string, unknown>>(
    strings: TemplateStringsArray,
    ...values: unknown[]
  ): Promise<T[]> => {
    let text = strings[0];
    for (let i = 0; i < values.length; i += 1) text += `$${i + 1}${strings[i + 1]}`;
    return run<T>(text, values);
  }) as unknown as Sql;
  sql.query = <T = Record<string, unknown>>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

async function setupDb(): Promise<{ pg: PGlite; sql: Sql }> {
  const pg = new PGlite({ parsers: { 20: Number } });
  const migDir = resolve(process.cwd(), "migrations");
  const files = readdirSync(migDir)
    .filter((f) => f.endsWith(".sql"))
    .sort((a, b) => a.localeCompare(b));
  for (const file of files) {
    const body = readFileSync(resolve(migDir, file), "utf8");
    await pg.exec(body);
  }
  await pg.exec(`
    create table if not exists sms_codes (
      phone text not null,
      purpose text not null,
      code_hash text not null,
      expires_at bigint not null,
      used_at bigint,
      attempts int not null default 0,
      locked_until bigint not null default 0,
      sent_at bigint not null,
      primary key (phone, purpose)
    );
    create table if not exists account_sessions (
      token_hash text primary key,
      phone text not null,
      expires_at bigint not null
    );
    create table if not exists device_link_log (
      id text primary key,
      phone text not null,
      key_hash text not null,
      action text not null,
      created_at bigint not null
    );
    create table if not exists device_link_codes (
      code_hash text primary key,
      expires_at bigint not null,
      used_at bigint
    );
  `);
  return { pg, sql: wrapPg(pg) };
}

test("migrations 0001..0040 apply cleanly and runStoragePrune removes expired rows while keeping active data", async () => {
  const { sql } = await setupDb();
  const now = 2_000_000_000_000;

  // Match artifacts: expired vs active
  await sql`insert into match_offers (id, order_id, captain_id, status, created_at, expires_at) values
    ('off-old', 'j1', '07801', 'expired', ${now - RETENTION_MS.matchArtifacts - 1000}, ${now}),
    ('off-new', 'j2', '07801', 'expired', ${now - 1000}, ${now}),
    ('off-win', 'j3', '07801', 'accepted', ${now - RETENTION_MS.matchArtifacts - 1000}, ${now})`;

  await sql`insert into match_state (order_id, status, captain_id, skipped, missed, updated_at) values
    ('ms-old', 'closed', '', '[]', false, ${now - RETENTION_MS.matchState - 1000}),
    ('ms-new', 'searching', '', '[]', false, ${now - 1000})`;

  await sql`insert into match_notices (id, order_id, captain_id, attempt, created_at, ok) values
    ('mn-old', 'j1', '07801', 1, ${now - RETENTION_MS.matchArtifacts - 1000}, true),
    ('mn-new', 'j2', '07801', 1, ${now - 1000}, true)`;

  // Jobs: active, closed clean done, old cancelled without dispute, old cancelled WITH dispute
  await sql`insert into live_jobs (id, trade_id, city_id, phone, status, stage, rating, payload, updated_at) values
    ('job-active', 'elec', 'baghdad', '07801', 'accepted', 'work', null, '{"id":"job-active"}', ${now - RETENTION_MS.cancelledJobs - 5000}),
    ('job-done', 'elec', 'baghdad', '07801', 'done', 'done', 5, '{"id":"job-done"}', ${now - RETENTION_MS.cancelledJobs - 5000}),
    ('job-cancel-old', 'elec', 'baghdad', '07801', 'cancelled', 'confirm', 0, '{"id":"job-cancel-old"}', ${now - RETENTION_MS.cancelledJobs - 5000}),
    ('job-cancel-dispute', 'elec', 'baghdad', '07801', 'cancelled', 'confirm', 0, '{"disputeState":"open"}', ${now - RETENTION_MS.cancelledJobs - 5000})`;

  // Messages: old on closed job, old >14d on any job, recent on closed job
  await sql`insert into job_messages (id, job_id, sender, kind, body, duration_ms, created_at) values
    ('m-closed-old', 'job-done', 'customer', 'voice', 'data:audio/webm;base64,AAA', 1000, ${now - RETENTION_MS.chatClosed - 1000}),
    ('m-any-old', 'job-active', 'captain', 'text', 'old text', 0, ${now - RETENTION_MS.chatAny - 1000}),
    ('m-recent', 'job-done', 'customer', 'text', 'recent text', 0, ${now - 5000})`;

  // Revisions: pending with proof (must keep), old approved proof (must clear then keep under 30d), very old approved (delete)
  await sql`insert into captain_revisions (id, phone, kind, summary, proof, created_at, status, payload) values
    ('rev-pending', '07801', 'profile', 'p', 'data:image/jpeg;base64,KEEP', ${now - RETENTION_MS.decidedRevisions - 1000}, 'pending', '{}'),
    ('rev-mid', '07801', 'profile', 'p', 'data:image/jpeg;base64,CLEAR', ${now - RETENTION_MS.revisionProof - 1000}, 'approved', '{}'),
    ('rev-old', '07801', 'profile', 'p', '', ${now - RETENTION_MS.decidedRevisions - 1000}, 'rejected', '{}')`;

  // Ephemeral auth, logs, faults, notices, trash
  await sql`insert into admin_notices (id, phone, title, body, created_at) values
    ('n-old', '07801', 't', 'b', ${now - RETENTION_MS.adminNotices - 1000}),
    ('n-new', '07801', 't', 'b', ${now - 1000})`;
  await sql`insert into app_faults (id, message, path, created_at) values
    ('f-old', 'err', '/', ${now - RETENTION_MS.ephemeralAuth - 1000})`;
  await sql`insert into sms_codes (phone, purpose, code_hash, expires_at, sent_at) values
    ('07801', 'login', 'h', ${now - RETENTION_MS.ephemeralAuth - 1000}, ${now - RETENTION_MS.ephemeralAuth - 2000})`;
  await sql`insert into account_sessions (token_hash, phone, expires_at) values
    ('s-exp', '07801', ${now - 1000}),
    ('s-live', '07801', ${now + 60_000})`;
  await sql`insert into owner_sessions (token_hash, owner_id, expires_at, created_at) values
    ('o-exp', 'owner', ${now - 1000}, ${now - 10_000})`;
  await sql`insert into owner_login_attempts (id, at, ip_mask, ok) values
    ('la-old', ${now - RETENTION_MS.securityLogs - 1000}, '1.2.x', 0)`;
  await sql`insert into device_link_codes (code_hash, expires_at) values
    ('dlc-old', ${now - RETENTION_MS.ephemeralAuth - 1000})`;
  await sql`insert into device_link_log (id, phone, key_hash, action, created_at) values
    ('dll-old', '07801', 'kh', 'bind', ${now - RETENTION_MS.securityLogs - 1000})`;
  await sql`insert into owner_trash (id, phone, label, days, purge_at, created_at) values
    ('tr-exp', '07801', 'lbl', 7, ${now - 1000}, ${now - 10_000}),
    ('tr-keep', '07802', 'lbl', 7, ${now + 10_000}, ${now - 10_000})`;

  const summary = await runStoragePrune(sql, now);
  assert.equal(summary.matchOffers, 1);
  assert.equal(summary.matchState, 1);
  assert.equal(summary.matchNotices, 1);
  assert.equal(summary.jobMessages, 2);
  assert.equal(summary.cancelledJobs, 1);
  assert.equal(summary.revisionProofsCleared, 1);
  assert.equal(summary.oldRevisions, 1);
  assert.equal(summary.adminNotices, 1);
  assert.equal(summary.ephemeralRows, 7);
  assert.equal(summary.expiredTrash, 1);
  assert.equal(summary.totalRemoved, 17);

  // Verify preserved rows
  const jobsLeft = await sql<{ id: string }>`select id from live_jobs order by id`;
  assert.deepEqual(jobsLeft.map((r) => r.id), ["job-active", "job-cancel-dispute", "job-done"]);

  const revsLeft = await sql<{ id: string; proof: string }>`select id, proof from captain_revisions order by id`;
  assert.deepEqual(revsLeft, [
    { id: "rev-mid", proof: "" },
    { id: "rev-pending", proof: "data:image/jpeg;base64,KEEP" },
  ]);

  const throttled = await maybePruneStorage(sql, now + 60_000);
  assert.equal(throttled, null);
});

test("storageHealthReport computes counts, mediaBytes, and 1,000-user projection", async () => {
  const { sql } = await setupDb();
  const now = 2_000_000_000_000;

  await sql`insert into members (phone, name, role, trade_id, city_id, photo, created_at, updated_at) values
    ('07801', 'Cap', 'captain', 'elec', 'baghdad', 'data:image/jpeg;base64,PHOTO123', ${now}, ${now}),
    ('07802', 'Cust', 'customer', '', 'baghdad', '', ${now}, ${now})`;
  await sql`insert into captain_files (phone, trade_id, admin_phone, summary, portrait, pdf_data, updated_at) values
    ('07801', 'elec', '07800', 'sum', 'PORTRAIT_DATA', 'PDF_DATA', ${now})`;
  await sql`insert into vehicle_papers (phone, trade_id, kind, model, color, plate, holder, doc_name, doc_data, updated_at) values
    ('07801', 'elec', 'car', '2020', 'white', '123', 'Cap', 'doc.jpg', 'DOC_DATA', ${now})`;

  const health = await storageHealthReport(sql);
  assert.equal(health.membersTotal, 2);
  assert.equal(health.captainsCount, 1);
  assert.equal(health.customersCount, 1);
  assert.equal(health.filesCount, 1);
  assert.equal(health.papersCount, 1);
  assert.ok(health.mediaBytes > 0);
  assert.ok(health.dbBytes >= health.mediaBytes);
  assert.ok(health.projected1000Bytes >= 30 * 1024 * 1024);
});
