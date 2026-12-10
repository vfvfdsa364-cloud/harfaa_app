import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { foreignOrigin, isAttackUrl, isSensitivePath, safeSameOriginPath } from "./security";
import { isTrustedPushEndpoint } from "./push-server";

test("CSRF foreignOrigin rejects localhost and null origins against production harfaa.com", () => {
  assert.equal(foreignOrigin("https://harfaa.com", "www.harfaa.com"), false);
  assert.equal(foreignOrigin("https://www.harfaa.com", "harfaa.com"), false);
  assert.equal(foreignOrigin("http://localhost:3000", "127.0.0.1:3000"), false);
  assert.equal(foreignOrigin("http://localhost:3000", "harfaa.com"), true);
  assert.equal(foreignOrigin("http://127.0.0.1:8080", "www.harfaa.com"), true);
  assert.equal(foreignOrigin("null", "harfaa.com"), true);
  assert.equal(foreignOrigin("https://evil.example", "harfaa.com"), true);
});

test("sensitive paths, attack URLs, and redirect paths remain strictly guarded", () => {
  assert.equal(isSensitivePath("/.env"), true);
  assert.equal(isSensitivePath("/migrations/0039_owner_pin.sql"), true);
  assert.equal(isSensitivePath("/package.json"), true);
  assert.equal(isAttackUrl("/?q=%3Cscript%3Ealert(1)%3C/script%3E"), true);
  assert.equal(isAttackUrl("/?q=1%20UNION%20SELECT%201"), true);
  assert.equal(safeSameOriginPath("https://evil.example/phish"), "/");
  assert.equal(safeSameOriginPath("//evil.example/phish"), "/");
  assert.equal(safeSameOriginPath("/captain/jobs"), "/captain/jobs");
});

test("push endpoint allowlist blocks SSRF targets and accepts official push services", () => {
  assert.equal(isTrustedPushEndpoint("https://fcm.googleapis.com/fcm/send/abc123"), true);
  assert.equal(isTrustedPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/xyz"), true);
  assert.equal(isTrustedPushEndpoint("https://web.push.apple.com/token"), true);
  assert.equal(isTrustedPushEndpoint("https://169.254.169.254/latest/meta-data/"), false);
  assert.equal(isTrustedPushEndpoint("https://127.0.0.1:3000/owner"), false);
  assert.equal(isTrustedPushEndpoint("https://evil.example/steal"), false);
  assert.equal(isTrustedPushEndpoint("http://fcm.googleapis.com/fcm/send/abc123"), false);
  assert.equal(isTrustedPushEndpoint("https://user:pass@fcm.googleapis.com/fcm/send/abc"), false);
});

test("device-bind.server.ts never auto-seals unauthenticated devices in deviceLinkState", () => {
  const src = readFileSync("src/lib/device-bind.server.ts", "utf8");
  const fnMatch = src.match(/export async function deviceLinkState[\s\S]*?\n\}/);
  assert.ok(fnMatch, "deviceLinkState function should exist");
  assert.equal(fnMatch[0].includes("sealDevice("), false, "deviceLinkState must not call sealDevice");
  assert.equal(fnMatch[0].includes('state: "unbound"'), true, "deviceLinkState must return unbound for unknown devices");
});

test("access.server.ts blocks silent active-device takeover and foreign approval-code disclosure", () => {
  const src = readFileSync("src/lib/access.server.ts", "utf8");
  const reclaimMatch = src.match(/async function reclaimVerifiedDevice[\s\S]*?\n\}/);
  assert.ok(reclaimMatch, "reclaimVerifiedDevice should exist");
  assert.equal(
    reclaimMatch[0].includes("update signed_devices set revoked_at"),
    false,
    "reclaimVerifiedDevice must never silently revoke another active device",
  );
  assert.equal(
    reclaimMatch[0].includes("row.key_hash !== keyHash && !row.revoked_at"),
    true,
    "reclaimVerifiedDevice must abort when another active bound device exists",
  );

  const deskMatch = src.match(/export async function readDeskStatus[\s\S]*?\n\}/);
  assert.ok(deskMatch, "readDeskStatus should exist");
  assert.equal(
    deskMatch[0].includes("if (row.device_hash && row.device_hash !== deviceHash)"),
    true,
    "readDeskStatus must block foreign device_hash before disclosing code or updating binding",
  );
});

test("wallet.ts authenticates all captain wallet, receipt, and card order endpoints", () => {
  const src = readFileSync("src/lib/wallet.ts", "utf8");
  const ownWalletMatch = src.match(/async function ownWallet[\s\S]*?\n\}/);
  assert.ok(ownWalletMatch, "ownWallet helper should exist");
  assert.equal(ownWalletMatch[0].includes("openCaptain("), true, "ownWallet must verify device/session via openCaptain");

  for (const fnName of ["listOwnReceipts", "holdCredit", "orderCard", "myCardOrders"]) {
    const start = src.indexOf(`export const ${fnName} =`);
    assert.ok(start > -1, `${fnName} must exist`);
    const slice = src.slice(start, start + 1400);
    assert.equal(slice.includes("await ownWallet("), true, `${fnName} must call ownWallet`);
  }
});

test("members.ts and revision.ts block self-privilege escalation and unauthenticated revisions", () => {
  const membersSrc = readFileSync("src/lib/members.ts", "utf8");
  assert.equal(membersSrc.includes("when members.role = 'owner' then 'owner'"), true);
  assert.equal(membersSrc.includes("const actor = await requireActor"), true);

  const revisionSrc = readFileSync("src/lib/revision.ts", "utf8");
  const saveRevStart = revisionSrc.indexOf("export const saveRevision =");
  const saveRevSlice = revisionSrc.slice(saveRevStart, saveRevStart + 1800);
  assert.equal(saveRevSlice.includes("requireActor("), true, "saveRevision must enforce authentication");
  assert.equal(saveRevSlice.includes("consumeRate("), true, "saveRevision must enforce rate limiting");
  assert.equal(revisionSrc.includes("when members.role = 'owner' then 'owner'"), true);
  assert.equal(revisionSrc.includes("هذه العملية للكابتن المعتمد فقط."), true);
});

test("owner-guard allowlist includes all active owner financial and maintenance actions", () => {
  const src = readFileSync("src/lib/owner-guard.server.ts", "utf8");
  for (const action of ["zaincash-treasury", "customer-receipt", "zaincash-withdraw", "storage_prune"]) {
    assert.equal(src.includes(`"${action}"`), true, `requireOwner allowlist must include ${action}`);
  }
});

test("zaincash.server.ts removes unverified decodeJwt fallback and authenticates owner-handset confirmation", () => {
  const src = readFileSync("src/lib/zaincash.server.ts", "utf8");
  assert.equal(src.includes("decodeJwt("), false, "unverified decodeJwt fallback must not exist");
  const confirmStart = src.indexOf("export async function confirmPayment");
  const confirmSlice = src.slice(confirmStart, confirmStart + 2200);
  assert.equal(confirmSlice.includes("const isOwner = await ownerSql()"), true);
});

test("live-jobs.ts pulseLive verifies actor ownership and role", () => {
  const src = readFileSync("src/lib/live-jobs.ts", "utf8");
  const pulseStart = src.indexOf("export const pulseLive =");
  const pulseSlice = src.slice(pulseStart, pulseStart + 2500);
  assert.equal(pulseSlice.includes("const actor = await requireActor"), true);
  assert.equal(pulseSlice.includes('actor.role !== "captain" && actor.role !== "owner"'), true);
  assert.equal(pulseSlice.includes("prevMaker !== actor.phone"), true);
});

test("db.ts and migrate.mjs enforce TLS verification by default for remote PostgreSQL hosts", () => {
  for (const file of ["src/lib/db.ts", "scripts/migrate.mjs"]) {
    const src = readFileSync(file, "utf8");
    assert.equal(src.includes("rejectUnauthorized: true"), true, `${file} must enforce TLS verification for remote DB`);
  }
});

test("Android WebView enforces HTTPS host check and trusted-origin JS bridge guard", () => {
  const mainActivity = readFileSync("android/app/src/main/java/com/harfaa/app/MainActivity.kt", "utf8");
  const alertBridge = readFileSync("android/app/src/main/java/com/harfaa/app/HarfaaAlert.kt", "utf8");
  assert.equal(mainActivity.includes("url.userInfo.isNullOrEmpty()"), true);
  assert.equal(mainActivity.includes("internal fun isTrustedPage()"), true);
  assert.equal(alertBridge.includes("activity.isTrustedPage()"), true);
});
