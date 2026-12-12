import type { Sql } from "@/lib/db";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export const RETENTION_MS = {
  matchArtifacts: 48 * HOUR,
  matchState: 7 * DAY,
  chatClosed: 10 * DAY,
  chatAny: 14 * DAY,
  cancelledJobs: 30 * DAY,
  adminNotices: 30 * DAY,
  revisionProof: 7 * DAY,
  decidedRevisions: 30 * DAY,
  ephemeralAuth: DAY,
  securityLogs: 7 * DAY,
} as const;

export type PruneSummary = {
  matchOffers: number;
  matchState: number;
  matchNotices: number;
  jobMessages: number;
  cancelledJobs: number;
  revisionProofsCleared: number;
  oldRevisions: number;
  adminNotices: number;
  ephemeralRows: number;
  expiredTrash: number;
  foreignImagesPruned: number;
  totalRemoved: number;
};

export type StorageHealth = {
  membersTotal: number;
  captainsCount: number;
  customersCount: number;
  jobsCount: number;
  messagesCount: number;
  filesCount: number;
  papersCount: number;
  dbBytes: number;
  mediaBytes: number;
  avgPerCaptainBytes: number;
  projected1000Bytes: number;
};

let lastPruneAt = 0;
let activePrune: Promise<PruneSummary> | null = null;

async function countDelete(sql: Sql, query: Promise<{ n?: number }[]>): Promise<number> {
  try {
    const rows = await query;
    return rows.length;
  } catch {
    return 0;
  }
}

export async function runStoragePrune(sql: Sql, now = Date.now()): Promise<PruneSummary> {
  const offerCutoff = now - RETENTION_MS.matchArtifacts;
  const stateCutoff = now - RETENTION_MS.matchState;
  const chatClosedCutoff = now - RETENTION_MS.chatClosed;
  const chatAnyCutoff = now - RETENTION_MS.chatAny;
  const cancelledCutoff = now - RETENTION_MS.cancelledJobs;
  const noticeCutoff = now - RETENTION_MS.adminNotices;
  const proofCutoff = now - RETENTION_MS.revisionProof;
  const revCutoff = now - RETENTION_MS.decidedRevisions;
  const ephemeralCutoff = now - RETENTION_MS.ephemeralAuth;
  const securityCutoff = now - RETENTION_MS.securityLogs;

  const matchOffers = await countDelete(
    sql,
    sql<{ n: number }>`
      delete from match_offers
      where created_at < ${offerCutoff}
        and status in ('expired', 'declined', 'cancelled')
      returning 1 as n
    `,
  );

  const matchState = await countDelete(
    sql,
    sql<{ n: number }>`
      delete from match_state
      where updated_at < ${stateCutoff}
      returning 1 as n
    `,
  );

  const matchNotices = await countDelete(
    sql,
    sql<{ n: number }>`
      delete from match_notices
      where created_at < ${offerCutoff}
      returning 1 as n
    `,
  );

  const jobMessages = await countDelete(
    sql,
    sql<{ n: number }>`
      delete from job_messages m
      where m.created_at < ${chatAnyCutoff}
        or (
          m.created_at < ${chatClosedCutoff}
          and exists (
            select 1 from live_jobs j
            where j.id = m.job_id and j.status in ('done', 'cancelled', 'declined')
          )
        )
      returning 1 as n
    `,
  );

  const cancelledJobs = await countDelete(
    sql,
    sql<{ n: number }>`
      delete from live_jobs
      where status in ('cancelled', 'declined')
        and updated_at < ${cancelledCutoff}
        and coalesce(rating, 0) = 0
        and payload not like '%"disputeState"%'
      returning 1 as n
    `,
  );

  const revisionProofsCleared = await countDelete(
    sql,
    sql<{ n: number }>`
      update captain_revisions
      set proof = ''
      where status in ('approved', 'rejected')
        and proof <> ''
        and created_at < ${proofCutoff}
      returning 1 as n
    `,
  );

  const oldRevisions = await countDelete(
    sql,
    sql<{ n: number }>`
      delete from captain_revisions
      where status in ('approved', 'rejected')
        and created_at < ${revCutoff}
      returning 1 as n
    `,
  );

  const adminNotices = await countDelete(
    sql,
    sql<{ n: number }>`
      delete from admin_notices
      where created_at < ${noticeCutoff}
      returning 1 as n
    `,
  );

  let ephemeralRows = 0;
  ephemeralRows += await countDelete(
    sql,
    sql<{ n: number }>`delete from app_faults where created_at < ${ephemeralCutoff} returning 1 as n`,
  );
  ephemeralRows += await countDelete(
    sql,
    sql<{ n: number }>`delete from sms_codes where expires_at < ${ephemeralCutoff} returning 1 as n`,
  );
  ephemeralRows += await countDelete(
    sql,
    sql<{ n: number }>`delete from account_sessions where expires_at < ${now} returning 1 as n`,
  );
  ephemeralRows += await countDelete(
    sql,
    sql<{ n: number }>`delete from owner_sessions where expires_at < ${now} returning 1 as n`,
  );
  ephemeralRows += await countDelete(
    sql,
    sql<{ n: number }>`delete from owner_login_attempts where at < ${securityCutoff} returning 1 as n`,
  );
  ephemeralRows += await countDelete(
    sql,
    sql<{ n: number }>`delete from device_link_codes where expires_at < ${ephemeralCutoff} returning 1 as n`,
  );
  ephemeralRows += await countDelete(
    sql,
    sql<{ n: number }>`delete from device_link_log where created_at < ${securityCutoff} returning 1 as n`,
  );

  const expiredTrash = await countDelete(
    sql,
    sql<{ n: number }>`
      delete from owner_trash
      where purge_at > 0 and purge_at < ${now}
      returning 1 as n
    `,
  );
  await sql`
    delete from members
    where trashed_at is not null
      and trashed_at < ${now - RETENTION_MS.cancelledJobs}
      and coalesce(role, '') <> 'owner'
  `.catch(() => undefined);

  const { pruneExpiredForeignPassportImages } = await import("@/lib/resident-verification.server");
  const foreignRes = await pruneExpiredForeignPassportImages(sql, now).catch(() => ({ pruned: 0 }));
  const foreignImagesPruned = foreignRes.pruned;

  const totalRemoved =
    matchOffers +
    matchState +
    matchNotices +
    jobMessages +
    cancelledJobs +
    revisionProofsCleared +
    oldRevisions +
    adminNotices +
    ephemeralRows +
    expiredTrash +
    foreignImagesPruned;

  lastPruneAt = now;
  return {
    matchOffers,
    matchState,
    matchNotices,
    jobMessages,
    cancelledJobs,
    revisionProofsCleared,
    oldRevisions,
    adminNotices,
    ephemeralRows,
    expiredTrash,
    foreignImagesPruned,
    totalRemoved,
  };
}

export function maybePruneStorage(sql: Sql, now = Date.now()): Promise<PruneSummary | null> {
  if (now - lastPruneAt < 30 * 60 * 1000) return Promise.resolve(null);
  if (activePrune) return activePrune;
  activePrune = runStoragePrune(sql, now).finally(() => {
    activePrune = null;
  });
  return activePrune;
}

export async function storageHealthReport(sql: Sql): Promise<StorageHealth> {
  const membersRow = await sql<{ total: number; captains: number; customers: number; photo_bytes: number }>`
    select
      count(*)::int as total,
      count(*) filter (where role = 'captain')::int as captains,
      count(*) filter (where role <> 'captain')::int as customers,
      coalesce(sum(octet_length(photo)), 0)::bigint as photo_bytes
    from members
    where trashed_at is null
  `.catch(() => [{ total: 0, captains: 0, customers: 0, photo_bytes: 0 }]);

  const filesRow = await sql<{ n: number; bytes: number }>`
    select
      count(*)::int as n,
      coalesce(sum(octet_length(portrait) + octet_length(pdf_data) + octet_length(summary)), 0)::bigint as bytes
    from captain_files
  `.catch(() => [{ n: 0, bytes: 0 }]);

  const papersRow = await sql<{ n: number; bytes: number }>`
    select
      count(*)::int as n,
      coalesce(sum(octet_length(doc_data)), 0)::bigint as bytes
    from vehicle_papers
  `.catch(() => [{ n: 0, bytes: 0 }]);

  const revRow = await sql<{ bytes: number }>`
    select coalesce(sum(octet_length(proof) + coalesce(octet_length(payload), 0)), 0)::bigint as bytes
    from captain_revisions
  `.catch(() => [{ bytes: 0 }]);

  const jobsRow = await sql<{ n: number; bytes: number }>`
    select
      count(*)::int as n,
      coalesce(sum(octet_length(payload)), 0)::bigint as bytes
    from live_jobs
  `.catch(() => [{ n: 0, bytes: 0 }]);

  const msgRow = await sql<{ n: number; bytes: number }>`
    select
      count(*)::int as n,
      coalesce(sum(octet_length(body)), 0)::bigint as bytes
    from job_messages
  `.catch(() => [{ n: 0, bytes: 0 }]);

  const dbRow = await sql<{ size: number }>`
    select pg_database_size(current_database())::bigint as size
  `.catch(() => [{ size: 0 }]);

  const m = membersRow[0] ?? { total: 0, captains: 0, customers: 0, photo_bytes: 0 };
  const f = filesRow[0] ?? { n: 0, bytes: 0 };
  const p = papersRow[0] ?? { n: 0, bytes: 0 };
  const r = revRow[0] ?? { bytes: 0 };
  const j = jobsRow[0] ?? { n: 0, bytes: 0 };
  const msg = msgRow[0] ?? { n: 0, bytes: 0 };

  const mediaBytes =
    Number(m.photo_bytes || 0) +
    Number(f.bytes || 0) +
    Number(p.bytes || 0) +
    Number(r.bytes || 0) +
    Number(msg.bytes || 0);

  const logicalBytes = mediaBytes + Number(j.bytes || 0) + Number(m.total || 0) * 1500;
  const dbBytes = Math.max(Number(dbRow[0]?.size || 0), logicalBytes);
  const captainDivisor = Math.max(1, Number(f.n || 0), Number(m.captains || 0));
  const avgPerCaptainBytes =
    f.n > 0 || p.n > 0
      ? Math.round((Number(f.bytes || 0) + Number(p.bytes || 0) + Number(m.photo_bytes || 0)) / captainDivisor)
      : 220_000;
  // Estimate 35% captains + 65% customers + active job overhead for 1,000 active users
  const projected1000Bytes = Math.round(350 * Math.max(120_000, avgPerCaptainBytes) + 650 * 2_048 + 30 * 1024 * 1024);

  return {
    membersTotal: Number(m.total || 0),
    captainsCount: Number(m.captains || 0),
    customersCount: Number(m.customers || 0),
    jobsCount: Number(j.n || 0),
    messagesCount: Number(msg.n || 0),
    filesCount: Number(f.n || 0),
    papersCount: Number(p.n || 0),
    dbBytes,
    mediaBytes,
    avgPerCaptainBytes,
    projected1000Bytes,
  };
}
