import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

async function table() {
  const db = new PGlite();
  await db.exec(`
    create table captain_settings (
      captain_id text primary key,
      radar_enabled boolean not null,
      smart_alerts_enabled boolean not null,
      craft_id text not null default '',
      is_visible boolean not null
    )
  `);
  return db;
}

test("the captain upsert names captain_settings.craft_id", () => {
  const source = readFileSync(new URL("./match-desk.server.ts", import.meta.url), "utf8");
  assert.equal(source.includes("else craft_id end"), false);
  assert.equal(source.split("else captain_settings.craft_id end").length - 1, 3);
});

test("an unqualified conflict update is the ambiguous craft_id error", async () => {
  const db = await table();
  await db.query(
    `insert into captain_settings (captain_id, radar_enabled, smart_alerts_enabled, craft_id, is_visible)
     values ($1, true, true, 'mechanic', true)`,
    ["07801718055"],
  );
  await assert.rejects(
    db.query(
      `insert into captain_settings (captain_id, radar_enabled, smart_alerts_enabled, craft_id, is_visible)
       values ($1, true, true, $2, true)
       on conflict (captain_id) do update set
         craft_id = case when $2 <> '' then $2 else craft_id end`,
      ["07801718055", ""],
    ),
    /column reference "craft_id" is ambiguous/,
  );
});

test("settings and captain updates keep the saved craft", async () => {
  const db = await table();
  await db.query(
    `insert into captain_settings (captain_id, radar_enabled, smart_alerts_enabled, craft_id, is_visible)
     values ($1, true, true, 'mechanic', true)
     on conflict (captain_id) do update set
       radar_enabled = excluded.radar_enabled,
       craft_id = case when $2 <> '' then $2 else captain_settings.craft_id end`,
    ["07801718055", "mechanic"],
  );
  await db.query(
    `insert into captain_settings (captain_id, radar_enabled, smart_alerts_enabled, craft_id, is_visible)
     values ($1, false, true, $2, false)
     on conflict (captain_id) do update set
       radar_enabled = false,
       craft_id = case when $2 <> '' then $2 else captain_settings.craft_id end`,
    ["07801718055", ""],
  );
  await db.query(
    `update captain_settings set
       craft_id = case when $2 <> '' then $2 else captain_settings.craft_id end
     where captain_id = $1`,
    ["07801718055", ""],
  );
  const rows = await db.query<{ craft_id: string; radar_enabled: boolean }>(
    "select craft_id, radar_enabled from captain_settings where captain_id = $1",
    ["07801718055"],
  );
  assert.equal(rows.rows[0]?.craft_id, "mechanic");
  assert.equal(rows.rows[0]?.radar_enabled, false);
});
