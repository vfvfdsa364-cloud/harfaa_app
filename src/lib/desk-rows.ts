import type { Sql } from "./db.ts";

export type OpenDeskRow = {
  phone: string;
  purpose: string;
  name: string;
  code: string;
  created_at: number;
  approved_at: number | null;
  rejected_at: number | null;
};

/** Pending only: not approved and not rejected. Filter before the 80 cap. */
export const OPEN_DESK_SQL = `select phone, purpose, name, code, created_at, approved_at, rejected_at
from desk_codes
where coalesce(approved_at, 0) <= 0 and coalesce(rejected_at, 0) <= 0
order by created_at desc
limit 80`;

/**
 * Same pending rule when rejected_at is confirmed absent.
 * Approved rows still must not consume the 80 slots.
 * This query is not used while the column exists.
 */
export const OPEN_DESK_SQL_NO_REJECTED = `select phone, purpose, name, code, created_at, approved_at, null as rejected_at
from desk_codes
where coalesce(approved_at, 0) <= 0
order by created_at desc
limit 80`;

const REJECTED_COLUMN_SQL = `select 1 as present
from information_schema.columns
where table_name = 'desk_codes' and column_name = 'rejected_at'
limit 1`;

async function rejectedColumnExists(sql: Sql): Promise<boolean> {
  const rows = await sql.query<{ present: number }>(REJECTED_COLUMN_SQL);
  return rows.length > 0;
}

export async function readOpenDeskRows(sql: Sql): Promise<OpenDeskRow[]> {
  try {
    return await sql.query<OpenDeskRow>(OPEN_DESK_SQL);
  } catch (first) {
    try {
      return await sql.query<OpenDeskRow>(OPEN_DESK_SQL);
    } catch (second) {
      let missingRejected = false;
      try {
        missingRejected = !(await rejectedColumnExists(sql));
      } catch {
        throw second ?? first;
      }
      if (!missingRejected) throw second ?? first;
      return await sql.query<OpenDeskRow>(OPEN_DESK_SQL_NO_REJECTED);
    }
  }
}
