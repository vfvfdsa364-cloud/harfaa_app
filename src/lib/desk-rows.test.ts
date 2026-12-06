import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { Sql } from "./db.ts";
import { OPEN_DESK_SQL, OPEN_DESK_SQL_NO_REJECTED, readOpenDeskRows } from "./desk-rows.ts";

function asSql(db: PGlite): Sql {
  const run = async <T>(text: string, params: unknown[] = []): Promise<T[]> => {
    const result = await db.query(text, params);
    return result.rows as T[];
  };
  const sql = (async () => {
    throw new Error("tagged template is not used by readOpenDeskRows");
  }) as unknown as Sql;
  sql.query = <T = Record<string, unknown>>(text: string, params?: unknown[]) => run<T>(text, params);
  return sql;
}

function phones(rows: { purpose: string; phone: string }[]) {
  return rows.map((row) => `${row.purpose}:${row.phone}`).sort();
}

test("both queries filter pending rows before the 80 cap", () => {
  for (const text of [OPEN_DESK_SQL, OPEN_DESK_SQL_NO_REJECTED]) {
    assert.ok(text.indexOf("where") < text.indexOf("limit 80"));
    assert.match(text, /coalesce\(approved_at, 0\) <= 0/);
  }
  assert.match(OPEN_DESK_SQL, /coalesce\(rejected_at, 0\) <= 0/);
});

test("an old pending form stays visible behind more than 80 closed forms", async () => {
  const db = new PGlite();
  await db.exec(`
    create table desk_codes (
      phone text not null,
      purpose text not null,
      name text not null default '',
      code text not null,
      created_at bigint not null,
      approved_at bigint,
      rejected_at bigint,
      primary key (phone, purpose)
    )
  `);
  const now = 1_700_000_000_000;
  for (let i = 0; i < 85; i += 1) {
    await db.query(
      `insert into desk_codes (phone, purpose, name, code, created_at, approved_at, rejected_at)
       values ($1, 'customer', 'closed', '111111', $2, $3, null)`,
      [`0773000${String(i).padStart(4, "0")}`, now + i, now],
    );
  }
  await db.query(
    `insert into desk_codes (phone, purpose, name, code, created_at, approved_at, rejected_at)
     values ('07719991111', 'customer', 'old customer', '222222', $1, null, null)`,
    [now - 100_000],
  );
  await db.query(
    `insert into desk_codes (phone, purpose, name, code, created_at, approved_at, rejected_at)
     values ('07719992222', 'captain', 'old captain', '333333', $1, 0, 0)`,
    [now - 90_000],
  );
  await db.query(
    `insert into desk_codes (phone, purpose, name, code, created_at, approved_at, rejected_at)
     values ('07719993333', 'captain', 'rejected', '444444', $1, null, $2)`,
    [now + 100, now],
  );
  const rows = await readOpenDeskRows(asSql(db));
  assert.deepEqual(phones(rows), ["captain:07719992222", "customer:07719991111"]);
});

test("a failed primary query retries the same pending filter", async () => {
  const db = new PGlite();
  await db.exec(`
    create table desk_codes (
      phone text not null,
      purpose text not null,
      name text not null,
      code text not null,
      created_at bigint not null,
      approved_at bigint,
      rejected_at bigint
    )
  `);
  const now = 1_700_000_000_000;
  for (let i = 0; i < 85; i += 1) {
    await db.query(
      `insert into desk_codes (phone, purpose, name, code, created_at, approved_at)
       values ($1, 'customer', 'closed', '111111', $2, $3)`,
      [`0774000${String(i).padStart(4, "0")}`, now + i, now],
    );
  }
  await db.query(
    `insert into desk_codes (phone, purpose, name, code, created_at, approved_at, rejected_at)
     values ('07718881111', 'customer', 'pending', '222222', $1, null, null)`,
    [now - 50_000],
  );
  const real = asSql(db);
  let failed = false;
  const sql = (async () => []) as unknown as Sql;
  sql.query = async <T = Record<string, unknown>>(text: string, params?: unknown[]) => {
    if (!failed && text.includes("coalesce(rejected_at, 0)")) {
      failed = true;
      throw new Error("primary failed");
    }
    return real.query(text, params);
  };
  const rows = await readOpenDeskRows(sql);
  assert.equal(failed, true);
  assert.deepEqual(phones(rows), ["customer:07718881111"]);
});

test("missing rejected_at still keeps an old pending form and hides approved ones", async () => {
  const db = new PGlite();
  await db.exec(`
    create table desk_codes (
      phone text not null,
      purpose text not null,
      name text not null,
      code text not null,
      created_at bigint not null,
      approved_at bigint
    )
  `);
  const now = 1_700_000_000_000;
  for (let i = 0; i < 85; i += 1) {
    await db.query(
      `insert into desk_codes (phone, purpose, name, code, created_at, approved_at)
       values ($1, 'captain', 'closed', '111111', $2, $3)`,
      [`0775000${String(i).padStart(4, "0")}`, now + i, now],
    );
  }
  await db.query(
    `insert into desk_codes (phone, purpose, name, code, created_at, approved_at)
     values ('07717771111', 'captain', 'old', '222222', $1, null)`,
    [now - 80_000],
  );
  const rows = await readOpenDeskRows(asSql(db));
  assert.deepEqual(phones(rows), ["captain:07717771111"]);
  assert.equal(rows[0]?.rejected_at ?? null, null);
});

test("a failed full query does not show rejected forms when rejected_at exists", async () => {
  const db = new PGlite();
  await db.exec(`
    create table desk_codes (
      phone text not null,
      purpose text not null,
      name text not null,
      code text not null,
      created_at bigint not null,
      approved_at bigint,
      rejected_at bigint
    )
  `);
  const now = 1_700_000_000_000;
  await db.query(
    `insert into desk_codes (phone, purpose, name, code, created_at, approved_at, rejected_at)
     values ('07716662222', 'customer', 'pending', '222222', $1, null, null)`,
    [now - 10_000],
  );
  await db.query(
    `insert into desk_codes (phone, purpose, name, code, created_at, approved_at, rejected_at)
     values ('07716661111', 'captain', 'rejected', '333333', $1, null, $2)`,
    [now, now],
  );
  const real = asSql(db);
  let fails = 0;
  const sql = (async () => []) as unknown as Sql;
  sql.query = async <T = Record<string, unknown>>(text: string, params?: unknown[]) => {
    if (text.includes("coalesce(rejected_at, 0)")) {
      fails += 1;
      throw new Error("primary failed");
    }
    return real.query<T>(text, params);
  };
  await assert.rejects(() => readOpenDeskRows(sql), /primary failed/);
  assert.equal(fails, 2);
  const stored = await db.query<{ phone: string }>(`select phone from desk_codes order by phone`);
  assert.deepEqual(stored.rows.map((row) => row.phone), ["07716661111", "07716662222"]);
});

test("migration keeps an old form and registration does not duplicate or show rejected", async () => {
  const db = new PGlite();
  const now = 1_700_000_000_000;
  await db.exec(`
    create table desk_codes (
      phone text not null,
      purpose text not null,
      name text not null default '',
      code text not null,
      device_hash text not null default '',
      created_at bigint not null,
      approved_at bigint,
      primary key (phone, purpose)
    )
  `);
  await db.query(
    `insert into desk_codes (phone, purpose, name, code, device_hash, created_at, approved_at)
     values ('07710000001', 'customer', 'زبون قديم', '111111', '', $1, null)`,
    [now - 5_000],
  );
  const migration = readFileSync(new URL("../../migrations/0032_desk_codes.sql", import.meta.url), "utf8");
  await db.exec(migration);
  await db.exec(migration);
  const kept = await db.query<{ name: string; email: string; rejected_at: number | null }>(
    `select name, email, rejected_at from desk_codes where phone = '07710000001'`,
  );
  assert.equal(kept.rows[0]?.name, "زبون قديم");
  assert.equal(kept.rows[0]?.email, "");
  assert.equal(kept.rows[0]?.rejected_at ?? null, null);
  await db.query(
    `insert into desk_codes (phone, purpose, name, code, device_hash, created_at, approved_at, email, address)
     values ('07710000002', 'captain', 'كابتن جديد', '222222', 'device', $1, null, '', 'بغداد')
     on conflict (phone, purpose) do update set name = excluded.name, approved_at = null, rejected_at = null`,
    [now],
  );
  await db.query(
    `insert into desk_codes (phone, purpose, name, code, device_hash, created_at, approved_at, email, address)
     values ('07710000002', 'captain', 'كابتن معاد', '222222', 'device', $1, null, '', 'بغداد')
     on conflict (phone, purpose) do update set name = excluded.name, approved_at = null, rejected_at = null`,
    [now + 1],
  );
  const captains = await db.query(`select phone from desk_codes where phone = '07710000002' and purpose = 'captain'`);
  assert.equal(captains.rows.length, 1);
  await db.query(`update desk_codes set rejected_at = $1 where phone = '07710000002'`, [now + 2]);
  const pending = await readOpenDeskRows(asSql(db));
  assert.deepEqual(phones(pending), ["customer:07710000001"]);
  await db.query(`update desk_codes set approved_at = $1, rejected_at = null where phone = '07710000001'`, [now + 3]);
  const afterApproval = await readOpenDeskRows(asSql(db));
  assert.deepEqual(afterApproval, []);
  const stillThere = await db.query<{ phone: string }>(`select phone from desk_codes order by phone`);
  assert.deepEqual(stillThere.rows.map((row) => row.phone), ["07710000001", "07710000002"]);
});
