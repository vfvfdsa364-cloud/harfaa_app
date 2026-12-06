/** نفس مهلة match.ts: 30 ثانية ثم 5 دقائق. */
const SEARCH_STALE_MS = 30_000 + 5 * 60 * 1000;

function searchEnded(status: string | undefined, createdAt: number, now: number) {
  return (!status || status === "sent" || status === "new") && now - createdAt > SEARCH_STALE_MS;
}

type BoardRow = { status?: string; createdAt: number };

export function splitRequestBoards<T extends BoardRow>(rows: T[], now = Date.now()) {
  const open: T[] = [];
  const done: T[] = [];
  const cancelled: T[] = [];
  for (const row of rows) {
    if (row.status === "cancelled" || row.status === "declined") {
      cancelled.push(row);
      continue;
    }
    const closed = row.status === "done" || searchEnded(row.status, row.createdAt, now);
    if (closed) done.push(row);
    else open.push(row);
  }
  return { open, done, cancelled };
}
