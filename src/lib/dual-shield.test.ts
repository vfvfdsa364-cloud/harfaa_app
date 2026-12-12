import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { Sql } from "./db";
import { mergeLive, type LiveJob } from "./live-jobs";
import {
  clearOfflineLiveQueue,
  enqueueOfflineLive,
  isSealedEnvelope,
  readOfflineLiveQueue,
  removeOfflineLive,
  sealLocalEnvelope,
  unsealLocalEnvelope,
  wipeClientSensitiveState,
} from "./local-vault";
import { computeOnlinePaymentSplit } from "./finance-ledger";
import {
  consumeRate,
  isAttackUrl,
  isCrossSitePost,
  isSafeDocumentDataUrl,
  isSafeImageDataUrl,
  lockoutMs,
} from "./security";
import { consumePersistentRate } from "./security-rate.server";
import {
  decryptShieldPayload,
  encryptShieldPayload,
  hashSecretArgon2,
  verifySecretHash,
} from "./shield-crypto.server";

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

function makeBaseJob(overrides: Partial<LiveJob> = {}): LiveJob {
  return {
    id: "rdualshield001",
    tradeId: "electrician",
    cityId: "baghdad",
    phone: "07701112233",
    ownerPhone: "07701112233",
    customerName: "علي كريم",
    area: "الكرادة",
    when: "today",
    note: "تصليح كهرباء",
    makerId: "07809998877",
    makerName: "الكابتن أحمد",
    urgent: false,
    lat: 33.3152,
    lng: 44.3661,
    status: "accepted",
    stage: "go",
    quote: 45000,
    failReason: "",
    rating: null,
    guestRating: null,
    prize: null,
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  };
}

// 1. Session theft, replay, UA binding, idle timeout, and PIN rotation invalidation
test("1. Dual Shield enforces session UA binding, idle timeout, and owner PIN rotation revocation", () => {
  const accessSrc = readFileSync(new URL("./access.server.ts", import.meta.url), "utf8");
  assert.match(accessSrc, /ACCOUNT_IDLE_MS\s*=\s*4\s*\*\s*60\s*\*\s*60\s*\*\s*1000/);
  assert.match(accessSrc, /uaMismatch\s*=\s*Boolean\(row\.ua_hash\s*&&\s*currentUa\s*&&\s*!sameHash\(row\.ua_hash,\s*hashValue\(currentUa\)\)\)/);
  assert.match(accessSrc, /if\s*\(uaMismatch\s*\|\|\s*idleExpired\)/);
  assert.match(accessSrc, /set revoked_at = \$\{now\} where token_hash = \$\{tokenHash\} and revoked_at is null/);

  const ownerSrc = readFileSync(new URL("./owner-guard.server.ts", import.meta.url), "utf8");
  assert.match(ownerSrc, /delete from owner_sessions where owner_id = \$\{OWNER_ID\} and token_hash <> \$\{sha256\(currentToken\)\}/);
  assert.match(ownerSrc, /owner_pin_changed/);
});

// 2. Horizontal IDOR protections across wallets, orders, disputes, and files
test("2. Dual Shield blocks horizontal IDOR on cash settlement, wallet holds, online payments, and disputes", () => {
  const walletSrc = readFileSync(new URL("./wallet.ts", import.meta.url), "utf8");
  assert.match(walletSrc, /if \(makerId && makerId !== data\.phone\) throw new Error\("لا تملك هذا الطلب\."\);/);
  assert.match(walletSrc, /if \(!makerId\) throw new Error\("لا تملك هذا الطلب\."\);/);
  assert.match(walletSrc, /if \(assigned && assigned !== actor\.phone && actor\.role !== "owner"\)/);

  const custWalletSrc = readFileSync(new URL("./customer-wallet.server.ts", import.meta.url), "utf8");
  assert.match(custWalletSrc, /if \(jobCustomerPhone !== actor\.phone\)/);
  assert.match(custWalletSrc, /throw new Error\("لا يمكنك الدفع إلا عن طلباتك فقط\."\);/);

  const disputeSrc = readFileSync(new URL("./harfaa-dispute-guard.server.ts", import.meta.url), "utf8");
  assert.match(disputeSrc, /assertOrderParticipant/);
});

// 3. Order, price, commission, earned, status, and rating tampering prevention
test("3. Server mergeLive and online wallet payment prevent quote/earned/status/rating/prize tampering", () => {
  // 3a. Locked quote cannot be altered after stage reaches 'go'
  const prevGo = makeBaseJob({ stage: "go", quote: 45000, status: "accepted" });
  const tamperedQuote = mergeLive(prevGo, { ...prevGo, quote: 1000, touch: "customer" });
  assert.equal(tamperedQuote.quote, 45000);

  // 3b. Client cannot forge `earned` prior to completion
  const prevWork = makeBaseJob({ stage: "work", quote: 45000, status: "accepted", workAt: 1700000100000 });
  const tamperedEarned = mergeLive(prevWork, { ...prevWork, earned: 9999999, touch: "captain" });
  assert.equal(tamperedEarned.earned, null);

  // 3c. Captain cannot unilaterally mark non-ride craft order as 'done' via pushLiveJob
  const forgedDoneByCaptain = mergeLive(prevWork, { ...prevWork, status: "done", customerEnd: true, touch: "captain" });
  assert.equal(forgedDoneByCaptain.status, "accepted");

  // 3d. Ride/distance-fare order (car-taxi / kia-cargo) CAN be ended by captain from accepted/work stage
  const prevRide = makeBaseJob({ tradeId: "car-taxi", stage: "work", quote: 15000, status: "accepted", workAt: 1700000100000 });
  const rideDone = mergeLive(prevRide, { ...prevRide, status: "done", touch: "captain" });
  assert.equal(rideDone.status, "done");
  assert.equal(rideDone.earned, 15000);

  // 3e. Client cannot jump straight from 'confirm' to 'done'
  const unstarted = makeBaseJob({ stage: "confirm", status: "new", quote: 25000 });
  const jumpedDone = mergeLive(unstarted, { ...unstarted, status: "done", touch: "customer" });
  assert.equal(jumpedDone.status, "new");

  // 3f. Captain cannot self-rate `rating`; Customer cannot set `guestRating`; client cannot inject `prize`
  const doneJob = makeBaseJob({ status: "done", stage: "work", quote: 45000, earned: 45000, rating: null, guestRating: null, prize: null });
  const selfRated = mergeLive(doneJob, { ...doneJob, rating: 5, prize: 20000, touch: "captain" });
  assert.equal(selfRated.rating, null);
  assert.equal(selfRated.prize, null);

  const validCustRating = mergeLive(doneJob, { ...doneJob, rating: 5, guestRating: 1, touch: "customer" });
  assert.equal(validCustRating.rating, 5);
  assert.equal(validCustRating.guestRating, null);

  // 3g. Rating is write-once (cannot overwrite existing rating)
  const ratedJob = makeBaseJob({ status: "done", stage: "work", rating: 4 });
  const overwriteRating = mergeLive(ratedJob, { ...ratedJob, rating: 1, touch: "customer" });
  assert.equal(overwriteRating.rating, 4);

  // 3h. Server online wallet validates requested payment against agreed quote & enforces commission split
  const custWalletSrc = readFileSync(new URL("./customer-wallet.server.ts", import.meta.url), "utf8");
  assert.match(custWalletSrc, /if \(agreedAmount >= 1000 && requestedAmount !== agreedAmount\)/);
  const split = computeOnlinePaymentSplit({ amount: 50000, feeRate: 10, existingHeldFee: 0, trialFree: false });
  assert.equal(split.grossAmount, 50000);
  assert.equal(split.commission, 5000);
  assert.equal(split.captainNet, 45000);
});

// 4. Secret, API key, PII log, and production error leakage prevention
test("4. No secrets/private keys exposed to client, match logs mask phones/GPS, and errors sanitize DSNs", () => {
  const srcRoot = resolve(process.cwd(), "src");
  const checkFiles: string[] = [];
  function walk(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === "source-snapshot.server.json") continue;
      const full = resolve(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) checkFiles.push(full);
    }
  }
  walk(srcRoot);
  for (const file of checkFiles) {
    const content = readFileSync(file, "utf8");
    assert.doesNotMatch(content, /VITE_(?:DATABASE_URL|SESSION_SECRET|ZAINCASH|ASIAPAY|FCM_PRIVATE|APNS_PRIVATE|SHIELD_)/);
    assert.doesNotMatch(content, /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----[A-Za-z0-9+/=\r\n]{40,}/);
    assert.doesNotMatch(content, /postgres(?:ql)?:\/\/[^/\s:@]+:[^@\s]+@/);
  }

  const matchSrc = readFileSync(new URL("./match-desk.server.ts", import.meta.url), "utf8");
  assert.match(matchSrc, /function maskPhone\(phone: string\)/);
  assert.doesNotMatch(matchSrc, /customerLat:|customerLng:|captainLat:|captainLng:/);

  const errSrc = readFileSync(new URL("./error-component.tsx", import.meta.url), "utf8");
  assert.match(errSrc, /DATABASE_URL\|SESSION_SECRET\|ECONNREFUSED/);
});

// 5. SQLi, XSS, and CSRF checks
test("5. SQLi path filters, XSS upload filters, and CSRF origin checks remain active", () => {
  assert.equal(isAttackUrl("/jobs", "q=' OR 1=1--"), true);
  assert.equal(isAttackUrl("/jobs", "q=union%20select%20password"), true);
  assert.equal(isAttackUrl("/jobs", "q=<script>alert(1)</script>"), true);
  assert.equal(isAttackUrl("/", "q=كهربائي"), false);

  assert.equal(isSafeImageDataUrl("data:image/svg+xml;base64,PHN2Zz4="), false);
  assert.equal(isSafeDocumentDataUrl("data:text/html;base64,PGh0bWw+"), false);
  assert.equal(isSafeImageDataUrl("data:image/jpeg;base64,/9j/4AAQ"), true);

  assert.equal(isCrossSitePost({ origin: "https://attacker.tld", host: "harfaa.com", path: "/_serverFn/x" }), true);
  assert.equal(isCrossSitePost({ origin: "https://harfaa.com", host: "harfaa.com", path: "/_serverFn/x" }), false);
});

// 6. Privilege escalation protections (owner vs normal user, captain vs customer)
test("6. Owner endpoints and captain actions strictly enforce role authorization", () => {
  const controlSrc = readFileSync(new URL("./control.ts", import.meta.url), "utf8");
  assert.match(controlSrc, /return requireOwner\(action\)/);
  assert.match(controlSrc, /openOwner\("brief"\)/);
  assert.match(controlSrc, /openOwner\("fee"\)/);
  assert.match(controlSrc, /openOwner\("banUser"\)/);

  const liveJobsSrc = readFileSync(new URL("./live-jobs.ts", import.meta.url), "utf8");
  assert.match(liveJobsSrc, /if \(actor\.role !== "captain" && actor\.role !== "owner"\) throw new Error\("هذه العملية للكابتن فقط\."\);/);
});

// 7. Client local vault encryption, tamper rejection, complete logout wipe, and offline order queue recovery
test("7. Client local vault seals PII, wipes cleanly on logout, and preserves offline orders across disconnects", () => {
  const bag = new Map<string, string>();
  const prevStorage = globalThis.localStorage;
  const prevSession = globalThis.sessionStorage;
  (globalThis as { localStorage: Storage }).localStorage = {
    get length() { return bag.size; },
    clear: () => bag.clear(),
    getItem: (k: string) => bag.get(k) ?? null,
    key: (i: number) => Array.from(bag.keys())[i] ?? null,
    removeItem: (k: string) => { bag.delete(k); },
    setItem: (k: string, v: string) => { bag.set(k, v); },
  };
  (globalThis as { sessionStorage: Storage }).sessionStorage = {
    get length() { return 0; },
    clear: () => undefined,
    getItem: () => null,
    key: () => null,
    removeItem: () => undefined,
    setItem: () => undefined,
  };

  try {
    const secretJson = JSON.stringify({ state: { phone: "07701234567", customerName: "سعد" } });
    const sealed = sealLocalEnvelope(secretJson);
    assert.equal(isSealedEnvelope(sealed), true);
    assert.equal(sealed.includes("07701234567"), false);
    assert.equal(unsealLocalEnvelope(sealed), secretJson);

    // Tampered envelope must be rejected
    assert.equal(unsealLocalEnvelope(`${sealed}tamper`), null);

    // Offline order preservation
    clearOfflineLiveQueue();
    const offlineJob = makeBaseJob({ id: "roffline123", status: "new", stage: "confirm" });
    enqueueOfflineLive(offlineJob, { startSearchAfterSync: true });
    const queued = readOfflineLiveQueue<LiveJob>();
    assert.equal(queued.length, 1);
    assert.equal(queued[0]?.id, "roffline123");
    assert.equal(queued[0]?.startSearchAfterSync, true);
    removeOfflineLive("roffline123");
    assert.equal(readOfflineLiveQueue().length, 0);

    // Full synchronous logout wipe removes all keys & makes previously sealed strings unreadable
    bag.set("harfaa-customer-v1", sealed);
    bag.set("harfaa-captain-number", sealLocalEnvelope("07801112233"));
    bag.set("harfaa-device-key", "A".repeat(44));
    wipeClientSensitiveState();
    assert.equal(bag.has("harfaa-customer-v1"), false);
    assert.equal(bag.has("harfaa-captain-number"), false);
    assert.equal(bag.has("harfaa-device-key"), false);
    assert.equal(bag.has("harfaa-local-vault-key"), false);
    assert.equal(unsealLocalEnvelope(sealed), null);
  } finally {
    (globalThis as { localStorage: Storage }).localStorage = prevStorage;
    (globalThis as { sessionStorage: Storage }).sessionStorage = prevSession;
  }
});

// 8. Replay & duplicate payment / idempotency protection
test("8. Replay & duplicate payments are blocked by server unique constraints and idempotency keys", async () => {
  const pg = new PGlite({ parsers: { 20: Number } });
  await pg.waitReady;
  const sql = wrapPglite(pg);
  const mig0049 = readFileSync(new URL("../../migrations/0049_dual_security_shield.sql", import.meta.url), "utf8");
  await pg.exec(mig0049);

  // Verify security_idempotency_keys blocks duplicate replays
  await sql`
    insert into security_idempotency_keys (id_key, scope, actor, created_at, expires_at)
    values ('pay:r123', 'online_pay', '07701234567', ${Date.now()}, ${Date.now() + 60_000})
  `;
  await assert.rejects(
    () =>
      sql`
        insert into security_idempotency_keys (id_key, scope, actor, created_at, expires_at)
        values ('pay:r123', 'online_pay', '07701234567', ${Date.now()}, ${Date.now() + 60_000})
      `,
    /unique|duplicate/i,
  );

  // Verify user-payout clientKey idempotency exists
  const payoutSrc = readFileSync(new URL("./user-payout.server.ts", import.meta.url), "utf8");
  assert.match(payoutSrc, /clientKey|duplicate:\s*true/);
  await pg.close();
});

// 9. API flooding, brute-force lockouts, and persistent PostgreSQL rate limiting
test("9. Rate limiting and lockout exponential backoff resist flooding", async () => {
  const mem = new Map();
  const t0 = 1_700_000_000_000;
  assert.equal(consumeRate(mem, "flood", 2, 1000, t0).ok, true);
  assert.equal(consumeRate(mem, "flood", 2, 1000, t0 + 10).ok, true);
  assert.equal(consumeRate(mem, "flood", 2, 1000, t0 + 20).ok, false);
  assert.equal(lockoutMs(3) >= 60_000, true);
  assert.equal(lockoutMs(12) >= 6 * 60 * 60_000, true);

  const pg = new PGlite({ parsers: { 20: Number } });
  await pg.waitReady;
  const sql = wrapPglite(pg);
  assert.equal((await consumePersistentRate(sql, "api:test", 2, 60_000, t0)).ok, true);
  assert.equal((await consumePersistentRate(sql, "api:test", 2, 60_000, t0 + 100)).ok, true);
  assert.equal((await consumePersistentRate(sql, "api:test", 2, 60_000, t0 + 200)).ok, false);
  await pg.close();
});

// 10. AES-256-GCM encrypted backup & restore integrity + Neon RLS migration check
test("10. Encrypted backup/restore verifies AES-256-GCM integrity and Neon RLS migration applies cleanly", async () => {
  const keyA = "harfaa-backup-key-alpha-32chars-minimum";
  const keyB = "harfaa-backup-key-wrong-32chars-minimum";
  const payload = JSON.stringify({ tables: { live_jobs: [{ id: "r1", quote: 50000 }] }, exportedAt: 1700000000000 });

  const encrypted = encryptShieldPayload(payload, keyA);
  assert.match(encrypted, /^enc\$aes256gcm\$v1\$/);
  assert.equal(encrypted.includes("50000"), false);
  assert.equal(decryptShieldPayload(encrypted, keyA), payload);
  assert.throws(() => decryptShieldPayload(encrypted, keyB));
  assert.throws(() => decryptShieldPayload(`${encrypted.slice(0, -4)}zzzz`, keyA));

  // Verify Argon2id secret hashing for Shield auth
  const argonHash = await hashSecretArgon2("HarfaaShield#2026");
  assert.match(argonHash, /^(?:argon2id|scrypt)\$/);
  assert.equal(await verifySecretHash("HarfaaShield#2026", argonHash), true);
  assert.equal(await verifySecretHash("WrongSecret#2026", argonHash), false);

  // Verify 0049 migration applies RLS onto existing tables cleanly in PGLite
  const pg = new PGlite({ parsers: { 20: Number } });
  await pg.waitReady;
  await pg.exec(`
    create table if not exists owner_sessions (token_hash text primary key, owner_id text not null, expires_at bigint not null, created_at bigint not null);
    create table if not exists customer_wallet (phone text primary key, balance integer not null default 0, updated_at bigint not null default 0);
  `);
  const mig0049 = readFileSync(new URL("../../migrations/0049_dual_security_shield.sql", import.meta.url), "utf8");
  await pg.exec(mig0049);
  const rlsRows = await pg.query<{ relname: string; relrowsecurity: boolean }>(
    "select relname, relrowsecurity from pg_class where relname in ('account_sessions', 'owner_sessions', 'customer_wallet', 'security_idempotency_keys')",
  );
  assert.equal(rlsRows.rows.length, 4);
  for (const row of rlsRows.rows) {
    assert.equal(row.relrowsecurity, true);
  }
  await pg.close();
});
