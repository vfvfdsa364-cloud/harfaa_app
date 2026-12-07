import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { Sql } from "./db.ts";
import { oncePerDb } from "./db-once.ts";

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

test("oncePerDb runs DDL initialization exactly once per Sql instance and retries on failure", async () => {
  const store = new WeakMap<object, Promise<void>>();
  const pgA = wrapPg(new PGlite());
  const pgB = wrapPg(new PGlite());

  let countA = 0;
  await Promise.all([
    oncePerDb(store, pgA, async () => {
      countA += 1;
    }),
    oncePerDb(store, pgA, async () => {
      countA += 1;
    }),
  ]);
  await oncePerDb(store, pgA, async () => {
    countA += 1;
  });
  assert.equal(countA, 1);

  let countB = 0;
  await assert.rejects(
    oncePerDb(store, pgB, async () => {
      countB += 1;
      throw new Error("transient");
    }),
    /transient/,
  );
  await oncePerDb(store, pgB, async () => {
    countB += 1;
  });
  assert.equal(countB, 2);
});
