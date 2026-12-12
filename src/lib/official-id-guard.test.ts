import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { Sql } from "./db";
import {
  evaluateOfficialIdPolicy,
  formatGraceRemainingArabic,
  OFFICIAL_ID_GRACE_MS,
} from "./official-id-guard";
import {
  assertOfficialNationalIdAllowedServer,
  attachCaptainNationalIdDuringRegistrationServer,
  ensureOfficialNationalIdSchema,
  hasCaptainOfficialIdOrTeamBypassServer,
  readOfficialIdStatusServer,
} from "./official-id-guard.server";
import {
  backfillMissingHarfaaCodesServer,
  ensureHarfaaCodeSchema,
  ensureMemberHarfaaCodeServer,
  getHarfaaCodesMapServer,
} from "./harfaa-code.server";
import {
  encryptPassportNumber,
  ensureResidentVerificationSchema,
  passportBlindHash,
} from "./resident-verification.server";

function wrapPglite(pg: PGlite): Sql {
  const sql = (async <T = Record<string, unknown>>(
    strings: TemplateStringsArray,
    ...values: unknown[]
  ): Promise<T[]> => {
    let text = strings[0];
    for (let i = 0; i < values.length; i += 1) {
      text += `$${i + 1}${strings[i + 1]}`;
    }
    const res = await pg.query<T>(text, values);
    return res.rows;
  }) as unknown as Sql;
  sql.query = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => {
    const res = await pg.query<T>(text, params);
    return res.rows;
  };
  return sql;
}

async function setupOfficialIdDb() {
  const pg = new PGlite({
    parsers: {
      20: Number,
    },
  });
  await pg.waitReady;
  await pg.exec(`
    create table if not exists members (
      phone text primary key,
      name text not null default '',
      role text not null default 'customer',
      created_at bigint not null default 0,
      trashed_at bigint
    );
    create table if not exists desk_codes (
      id text primary key,
      phone text not null,
      purpose text not null default 'customer',
      created_at bigint not null default 0,
      rejected_at bigint
    );
    create table if not exists captain_identity_forms (
      phone text primary key,
      status text not null default 'NEEDS_REVIEW',
      national_id text not null default ''
    );
    create table if not exists app_security_keys (
      id text primary key,
      secret_value text not null,
      created_at bigint not null default 0
    );
  `);
  const sql = wrapPglite(pg);
  await ensureOfficialNationalIdSchema(sql);
  await ensureResidentVerificationSchema(sql);
  return { pg, sql };
}

test("evaluateOfficialIdPolicy exempts Customers completely and requires National ID strictly for Captains unless Harfaa team allows", () => {
  const regAt = Date.UTC(2026, 11, 1, 10, 0, 0);

  // 1. Customer day 1 & after 3 days -> CUSTOMER_EXEMPT (no warning, never blocked)
  const customerDay1 = evaluateOfficialIdPolicy({
    phone: "07701234567",
    role: "customer",
    registeredAt: regAt,
    nowMs: regAt + 24 * 60 * 60 * 1000,
    status: "pending",
  });
  assert.equal(customerDay1.phase, "CUSTOMER_EXEMPT");
  assert.equal(customerDay1.canUseOrders, true);
  assert.equal(customerDay1.blocked, false);
  assert.equal(customerDay1.showWarning, false);

  const customerExpired = evaluateOfficialIdPolicy({
    phone: "07701234567",
    role: "customer",
    registeredAt: regAt,
    nowMs: regAt + OFFICIAL_ID_GRACE_MS + 60_000,
    status: "pending",
  });
  assert.equal(customerExpired.phase, "CUSTOMER_EXEMPT");
  assert.equal(customerExpired.canUseOrders, true);
  assert.equal(customerExpired.blocked, false);
  assert.equal(customerExpired.showWarning, false);

  // 2. Owner -> COMPLETED (exempt)
  const ownerExempt = evaluateOfficialIdPolicy({
    phone: "07701234567",
    role: "owner",
    registeredAt: regAt,
    nowMs: regAt + OFFICIAL_ID_GRACE_MS + 60_000,
    status: "pending",
  });
  assert.equal(ownerExempt.phase, "COMPLETED");
  assert.equal(ownerExempt.canUseOrders, true);
  assert.equal(ownerExempt.blocked, false);
  assert.equal(ownerExempt.showWarning, false);

  // 3. Captain WITHOUT National ID -> blocked immediately even 1 minute after registration (NO grace pass)
  const capNoId = evaluateOfficialIdPolicy({
    phone: "07701234567",
    role: "captain",
    registeredAt: regAt,
    nowMs: regAt + 60_000,
    status: "pending",
  });
  assert.equal(capNoId.phase, "CAPTAIN_ID_REQUIRED");
  assert.equal(capNoId.canUseOrders, false);
  assert.equal(capNoId.blocked, true);
  assert.equal(capNoId.showWarning, true);
  assert.match(capNoId.warningTitle, /الرقم الوطني لفتح حساب الكابتن فوراً/);
  assert.match(capNoId.warningBody, /تجاهل الموافقة/);

  // 6. Captain WITH Harfaa team permission / ignored approval -> unlocked immediately
  const capBypass = evaluateOfficialIdPolicy({
    phone: "07701234567",
    role: "captain",
    registeredAt: regAt,
    nowMs: regAt + 60_000,
    status: "pending",
    teamAllowed: true,
    teamAllowedNote: "سماح وتجاهل الموافقة",
  });
  assert.equal(capBypass.phase, "TEAM_ALLOWED");
  assert.equal(capBypass.canUseOrders, true);
  assert.equal(capBypass.blocked, false);

  // 7. Captain WITH completed National ID + image -> unlocked immediately
  const capWithId = evaluateOfficialIdPolicy({
    phone: "07701234567",
    role: "captain",
    registeredAt: regAt,
    nowMs: regAt + 60_000,
    status: "submitted",
    hasNationalIdNumber: true,
    hasNationalIdImage: true,
    maskedNationalId: "199••••••678",
  });
  assert.equal(capWithId.phase, "COMPLETED");
  assert.equal(capWithId.canUseOrders, true);
  assert.equal(capWithId.blocked, false);

  // 8. Foreign resident approved & owner -> exempt
  const foreign = evaluateOfficialIdPolicy({
    phone: "07701234567",
    role: "captain",
    registeredAt: regAt,
    nowMs: regAt + OFFICIAL_ID_GRACE_MS + 60_000,
    isForeignResident: true,
  });
  assert.equal(foreign.phase, "FOREIGN_EXEMPT");
  assert.equal(foreign.blocked, false);
  assert.equal(foreign.canUseOrders, true);

  assert.equal(formatGraceRemainingArabic(0), "انتهت المهلة");
  assert.match(formatGraceRemainingArabic(2 * 24 * 60 * 60 * 1000), /2 أيام/);
});

test("Server PostgreSQL guard exempts Customers from National ID blocking even past 3 days", async () => {
  const { pg, sql } = await setupOfficialIdDb();
  try {
    const regAt = Date.UTC(2026, 11, 1, 8, 0, 0);
    const phone = "07719998877";
    await sql`
      insert into members (phone, name, role, created_at)
      values (${phone}, 'علي حسن', 'customer', ${regAt})
    `;

    const day1 = await readOfficialIdStatusServer(
      sql,
      phone,
      "customer",
      regAt + 36 * 60 * 60 * 1000,
    );
    assert.equal(day1.phase, "CUSTOMER_EXEMPT");
    assert.equal(day1.showWarning, false);
    assert.equal(day1.blocked, false);

    const after3Days = regAt + OFFICIAL_ID_GRACE_MS + 5 * 60 * 1000;
    const customerAllowed = await assertOfficialNationalIdAllowedServer(sql, phone, "customer", after3Days);
    assert.equal(customerAllowed.phase, "CUSTOMER_EXEMPT");
    assert.equal(customerAllowed.canUseOrders, true);
    assert.equal(customerAllowed.blocked, false);
  } finally {
    await pg.close();
  }
});

test("Captain DB guard stays locked immediately without National ID, unlocks on signup National ID attachment or Harfaa team bypass", async () => {
  const prevKey = process.env.PASSPORT_ENCRYPTION_KEY;
  process.env.PASSPORT_ENCRYPTION_KEY = "unit-test-official-id-secret-32chars!!";
  const { pg, sql } = await setupOfficialIdDb();
  try {
    const regAt = Date.UTC(2026, 11, 1, 9, 0, 0);
    const capPhone = "07721112233";
    const devHash = "a".repeat(64);
    await sql`
      insert into desk_codes (id, phone, purpose, created_at)
      values (${`cap:${capPhone}`}, ${capPhone}, 'captain', ${regAt})
    `;

    // Immediately at registration -> blocked without National ID or team bypass
    assert.equal(await hasCaptainOfficialIdOrTeamBypassServer(sql, capPhone, regAt + 1000), false);
    await assert.rejects(
      () => assertOfficialNationalIdAllowedServer(sql, capPhone, "captain", regAt + 1000),
      /إرفاق الرقم الوطني.*لفتح حساب الكابتن فوراً/,
    );

    // Harfaa team allows / ignores approval -> unlocks immediately
    await sql`
      update user_national_id_records
      set team_allowed = true, team_allowed_note = 'تجاهل الموافقة من الفريق'
      where phone = ${capPhone}
    `;
    assert.equal(await hasCaptainOfficialIdOrTeamBypassServer(sql, capPhone, regAt + 1000), true);
    const bypassView = await assertOfficialNationalIdAllowedServer(sql, capPhone, "captain", regAt + 1000);
    assert.equal(bypassView.phase, "TEAM_ALLOWED");

    // Without bypass -> stays blocked until National ID + vault image are attached during registration
    await sql`update user_national_id_records set team_allowed = false where phone = ${capPhone}`;
    assert.equal(await hasCaptainOfficialIdOrTeamBypassServer(sql, capPhone, regAt + 2000), false);

    const vaultPath = "vault://resident/0123456789abcdef01234567/national_id.jpg";
    await sql`
      insert into private_verification_files (
        storage_path, phone, slot, device_hash, mime_type, byte_size, cipher_payload, created_at
      ) values (
        ${vaultPath}, ${capPhone}, 'national_id', ${devHash}, 'image/jpeg', 1200, 'bin$v1$x$y$z', ${regAt + 2000}
      )
    `;

    await attachCaptainNationalIdDuringRegistrationServer(sql, {
      phone: capPhone,
      deviceHash: devHash,
      nationalId: "199305164321",
      nationalIdImagePath: vaultPath,
      nowMs: regAt + 3000,
    });

    assert.equal(await hasCaptainOfficialIdOrTeamBypassServer(sql, capPhone, regAt + 3000), true);
    const unlockedView = await assertOfficialNationalIdAllowedServer(sql, capPhone, "captain", regAt + 3000);
    assert.equal(unlockedView.phase, "COMPLETED");
    assert.equal(unlockedView.blocked, false);
    assert.equal(unlockedView.maskedNationalId, "199••••••321");
  } finally {
    await pg.close();
    if (prevKey === undefined) delete process.env.PASSPORT_ENCRYPTION_KEY;
    else process.env.PASSPORT_ENCRYPTION_KEY = prevKey;
  }
});

test("Harfaa identification codes issue unique HRF-K / HRF-U codes per role, are idempotent, and backfill missing members/desks", async () => {
  const { pg, sql } = await setupOfficialIdDb();
  try {
    await ensureHarfaaCodeSchema(sql);
    const capPhone = "07730001122";
    const custPhone = "07830004455";
    const dualPhone = "07509998877";

    const capCode1 = await ensureMemberHarfaaCodeServer(sql, capPhone, "captain", 1000);
    const capCode2 = await ensureMemberHarfaaCodeServer(sql, capPhone, "captain", 2000);
    assert.match(capCode1, /^HRF-K-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/);
    assert.equal(capCode1, capCode2);

    const custCode1 = await ensureMemberHarfaaCodeServer(sql, custPhone, "customer", 1000);
    const custCode2 = await ensureMemberHarfaaCodeServer(sql, custPhone, "customer", 2000);
    assert.match(custCode1, /^HRF-U-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/);
    assert.equal(custCode1, custCode2);
    assert.notEqual(capCode1, custCode1);

    // Same phone with both captain and customer roles receives two distinct role-prefixed codes
    const dualCap = await ensureMemberHarfaaCodeServer(sql, dualPhone, "captain", 3000);
    const dualCust = await ensureMemberHarfaaCodeServer(sql, dualPhone, "customer", 3000);
    assert.match(dualCap, /^HRF-K-/);
    assert.match(dualCust, /^HRF-U-/);
    assert.notEqual(dualCap, dualCust);

    // Backfill members + desk_codes lacking codes
    await sql`
      insert into members (phone, name, role, created_at)
      values ('07741112233', 'كابتن بدون رمز', 'captain', 4000)
    `;
    await sql`
      insert into desk_codes (id, phone, purpose, created_at)
      values ('cust:07841112233', '07841112233', 'customer', 4000)
    `;
    await backfillMissingHarfaaCodesServer(sql, 5000);
    const map = await getHarfaaCodesMapServer(sql);
    assert.match(map.get("07741112233:captain") ?? "", /^HRF-K-/);
    assert.match(map.get("07841112233:customer") ?? "", /^HRF-U-/);
    assert.equal(map.get(`${capPhone}:captain`), capCode1);
    assert.equal(map.get(`${custPhone}:customer`), custCode1);
  } finally {
    await pg.close();
  }
});

test("National ID policy is Captain-only and Captain/Customer identification codes are wired end-to-end", () => {
  const liveJobsSrc = readFileSync(new URL("./live-jobs.ts", import.meta.url), "utf8");
  assert.match(liveJobsSrc, /assertOfficialNationalIdAllowedServer\(sql,\s*actor\.phone,\s*actor\.role\)/);

  const matchDeskSrc = readFileSync(new URL("./match-desk.server.ts", import.meta.url), "utf8");
  assert.match(matchDeskSrc, /assertOfficialNationalIdAllowedServer\(sql,\s*who\.phone,\s*who\.role\)/);

  const dutySrc = readFileSync(new URL("./captain-duty.server.ts", import.meta.url), "utf8");
  assert.match(dutySrc, /assertOfficialNationalIdAllowedServer\(sql,\s*phone,\s*"captain"\)/);

  const accessServerSrc = readFileSync(new URL("./access.server.ts", import.meta.url), "utf8");
  assert.match(accessServerSrc, /attachCaptainNationalIdDuringRegistrationServer/);
  assert.match(accessServerSrc, /hasCaptainOfficialIdOrTeamBypassServer/);
  assert.match(accessServerSrc, /ensureMemberHarfaaCodeServer/);

  const guardSrc = readFileSync(new URL("./owner-guard.server.ts", import.meta.url), "utf8");
  assert.match(guardSrc, /"official-ids"/);

  const uploadApiSrc = readFileSync(new URL("../routes/api.verification-upload.ts", import.meta.url), "utf8");
  assert.match(uploadApiSrc, /value === "national_id"/);
  assert.match(uploadApiSrc, /if \(slot === "national_id"\)/);

  const captainRegUi = readFileSync(new URL("../captain/register.tsx", import.meta.url), "utf8");
  assert.match(captainRegUi, /captainNationalId/);
  assert.match(captainRegUi, /skipNationalId/);
  assert.match(captainRegUi, /captainHarfaaCode/);

  const regDialogUi = readFileSync(new URL("../components/register-dialog.tsx", import.meta.url), "utf8");
  assert.match(regDialogUi, /customerHarfaaCode/);

  const captainHomeUi = readFileSync(new URL("../captain/home.tsx", import.meta.url), "utf8");
  assert.match(captainHomeUi, /<OfficialIdWarningBanner/);
  assert.match(captainHomeUi, /readMyHarfaaCode/);
  assert.doesNotMatch(captainHomeUi, /to="\/profile"/);

  const profileUi = readFileSync(new URL("../components/user-profile-panel.tsx", import.meta.url), "utf8");
  assert.match(profileUi, /<OfficialNationalIdSection[\s\S]*?role="captain"/);
  assert.doesNotMatch(profileUi, /<OfficialNationalIdSection[^>]*role="customer"/);
  assert.match(profileUi, /رمز التعريف الخاص بالكابتن/);
  assert.match(profileUi, /رمز التعريف الخاص بالزبون/);

  const requestsUi = readFileSync(new URL("../routes/requests.tsx", import.meta.url), "utf8");
  assert.match(requestsUi, /activeRole === "captain"/);

  const dialogUi = readFileSync(new URL("../components/request-dialog.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(dialogUi, /<OfficialIdWarningBanner/);
  assert.doesNotMatch(dialogUi, /officialIdBlocked/);

  const noticeUi = readFileSync(new URL("../components/official-id-notice.tsx", import.meta.url), "utf8");
  assert.match(noticeUi, /const registered = role === "captain" && isIraqiPhone\(cleanPhone\);/);
  assert.match(noticeUi, /if \(!registered\) return null;/);
  assert.doesNotMatch(noticeUi, /window\.confirm|window\.alert|window\.prompt|window\.open/);

  const ownerQueueUi = readFileSync(new URL("../components/owner-official-id-queue.tsx", import.meta.url), "utf8");
  assert.match(ownerQueueUi, /allow_team/);
  assert.match(ownerQueueUi, /CAPTAIN_ID_REQUIRED/);
  assert.match(ownerQueueUi, /harfaaCode/);
  assert.doesNotMatch(ownerQueueUi, /window\.confirm|window\.alert|window\.prompt|window\.open/);

  const deskCodesUi = readFileSync(new URL("../components/desk-codes.tsx", import.meta.url), "utf8");
  assert.match(deskCodesUi, /row\.harfaaCode/);

  const controlSrc = readFileSync(new URL("./control.ts", import.meta.url), "utf8");
  assert.match(controlSrc, /harfaa_member_codes/);
  assert.match(controlSrc, /harfaaCodesMap/);

  const ownerRouteSrc = readFileSync(new URL("../routes/owner.tsx", import.meta.url), "utf8");
  assert.match(ownerRouteSrc, /<OwnerOfficialIdQueue/);
  assert.doesNotMatch(ownerRouteSrc, /<OwnerOfficialIdQueue\s+roleFilter="customer"\s*\/>/);
  assert.match(ownerRouteSrc, /id:\s*"harfaaCode"/);
});
