import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import type { IncomingMessage, Server } from "node:http";
import { PassThrough } from "node:stream";
import test from "node:test";
import shield from "../../server/middleware/shield";
import { attachMatchSocket } from "../server/match-ws";
import {
  isCrossSitePost,
  isSafeDocumentDataUrl,
  isSafeImageDataUrl,
  isSafePdfDataUrl,
} from "./security";

const VALID_JPEG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/";
const VALID_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB";
const VALID_WEBP = "data:image/webp;base64,UklGRh4AAABXRUJQVlA4";
const VALID_PDF = "data:application/pdf;base64,JVBERi0xLjQK";
const SVG_XSS = "data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+";
const HTML_XSS = "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==";
const JS_XSS = "data:application/javascript;base64,YWxlcnQoMSk=";

test("strict data URL validators allow raster images and PDFs only, blocking SVG/HTML/JS", () => {
  assert.equal(isSafeImageDataUrl(VALID_JPEG), true);
  assert.equal(isSafeImageDataUrl(VALID_PNG), true);
  assert.equal(isSafeImageDataUrl(VALID_WEBP), true);
  assert.equal(isSafeImageDataUrl(SVG_XSS), false);
  assert.equal(isSafeImageDataUrl(HTML_XSS), false);
  assert.equal(isSafeImageDataUrl(VALID_PDF), false);

  assert.equal(isSafePdfDataUrl(VALID_PDF), true);
  assert.equal(isSafePdfDataUrl(HTML_XSS), false);
  assert.equal(isSafePdfDataUrl(VALID_PNG), false);

  assert.equal(isSafeDocumentDataUrl(VALID_JPEG), true);
  assert.equal(isSafeDocumentDataUrl(VALID_PDF), true);
  assert.equal(isSafeDocumentDataUrl(SVG_XSS), false);
  assert.equal(isSafeDocumentDataUrl(HTML_XSS), false);
  assert.equal(isSafeDocumentDataUrl(JS_XSS), false);
});

test("isCrossSitePost blocks foreign Origin, foreign Referer, and Sec-Fetch-Site cross-site while allowing same-origin and ZainCash webhook", () => {
  assert.equal(
    isCrossSitePost({ origin: "https://harfaa.com", host: "harfaa.com", path: "/_serverFn/test" }),
    false,
  );
  assert.equal(
    isCrossSitePost({ origin: "https://www.harfaa.com", host: "harfaa.com", path: "/_serverFn/test" }),
    false,
  );
  assert.equal(
    isCrossSitePost({ origin: "https://evil.example", host: "harfaa.com", path: "/_serverFn/test" }),
    true,
  );
  assert.equal(
    isCrossSitePost({ origin: "", referer: "https://evil.example/phish", host: "harfaa.com", path: "/_serverFn/test" }),
    true,
  );
  assert.equal(
    isCrossSitePost({ origin: "", secFetchSite: "cross-site", host: "harfaa.com", path: "/_serverFn/test" }),
    true,
  );
  assert.equal(
    isCrossSitePost({ origin: "", secFetchSite: "same-origin", host: "harfaa.com", path: "/_serverFn/test" }),
    false,
  );
  assert.equal(
    isCrossSitePost({ origin: "", referer: "https://pg-api.zaincash.iq/cb", secFetchSite: "cross-site", host: "harfaa.com", path: "/pay/zaincash/notify" }),
    false,
  );
});

test("shield middleware sets hardened security headers, CSP nonce, and strips fingerprints", async () => {
  const passNext = async () => new Response("<html><head></head><body><script>window.__ok=1</script></body></html>", {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "x-powered-by": "Express",
      server: "test-server",
    },
  });

  const validPage = await shield(
    {
      url: new URL("https://harfaa.com/owner"),
      req: {
        method: "GET",
        headers: new Headers({ host: "harfaa.com", "x-forwarded-proto": "https" }),
      },
    },
    passNext,
  );
  assert.ok(validPage instanceof Response);
  assert.equal(validPage.status, 200);
  assert.equal(validPage.headers.get("x-powered-by"), null);
  assert.equal(validPage.headers.get("server"), null);
  assert.equal(validPage.headers.get("x-frame-options"), "DENY");
  assert.equal(validPage.headers.get("x-content-type-options"), "nosniff");
  assert.equal(validPage.headers.get("cross-origin-resource-policy"), "same-origin");
  assert.match(validPage.headers.get("content-security-policy") ?? "", /nonce-/);
  assert.match(validPage.headers.get("strict-transport-security") ?? "", /max-age=63072000/);
  assert.equal(validPage.headers.get("x-robots-tag"), "noindex, nofollow, noarchive");

  const shieldSrc = readFileSync(new URL("../../server/middleware/shield.ts", import.meta.url), "utf8");
  assert.match(shieldSrc, /if \(isCrossSitePost\(\{ origin, referer, secFetchSite, host: requestHost\(event\), path \}\)\)/);
  assert.match(shieldSrc, /return blocked\(403, "مرفوض\."\);/);
});

test("match WebSocket rejects foreign Origin upgrades with 403 and accepts same-origin upgrades", async () => {
  const fakeServer = new EventEmitter() as unknown as Server;
  attachMatchSocket(fakeServer);

  const evilSocket = new PassThrough();
  const evilChunks: Buffer[] = [];
  evilSocket.on("data", (chunk: Buffer) => evilChunks.push(chunk));
  const evilReq = {
    url: "/match-live",
    headers: {
      host: "harfaa.com",
      origin: "https://evil.example",
      "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
    },
  } as unknown as IncomingMessage;

  fakeServer.emit("upgrade", evilReq, evilSocket, Buffer.alloc(0));
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.match(Buffer.concat(evilChunks).toString("utf8"), /^HTTP\/1\.1 403 Forbidden/);
  assert.equal(evilSocket.destroyed, true);

  const okSocket = new PassThrough();
  const okChunks: Buffer[] = [];
  okSocket.on("data", (chunk: Buffer) => okChunks.push(chunk));
  const okReq = {
    url: "/match-live",
    headers: {
      host: "harfaa.com",
      origin: "https://harfaa.com",
      "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
    },
  } as unknown as IncomingMessage;

  fakeServer.emit("upgrade", okReq, okSocket, Buffer.alloc(0));
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.match(Buffer.concat(okChunks).toString("utf8"), /^HTTP\/1\.1 101 Switching Protocols/);
  okSocket.destroy();
});

test("access.server.ts prevents foreign device overwrite, unauthenticated revise, and cross-device auto-takeover", () => {
  const src = readFileSync(new URL("./access.server.ts", import.meta.url), "utf8");
  assert.match(src, /const accessSendHits = new Map<string, RateBucket>\(\);/);
  assert.match(src, /select key_hash from signed_devices where phone = \$\{data\.phone\} and revoked_at is null/);
  assert.match(src, /if \(!ownsSession && !ownedByCallerDevice && !ownsDesk\)/);
  assert.match(src, /if \(!data\.revise && \(boundToOtherDevice \|\| deskForeign\)\)/);
  assert.doesNotMatch(src, /if \(deviceHash && desk\.device_hash !== deviceHash\)/);
});

test("live-jobs.ts strips client-supplied paidOnline fields and preserves only server payment state", () => {
  const src = readFileSync(new URL("./live-jobs.ts", import.meta.url), "utf8");
  assert.match(src, /paidOnline:\s*undefined,/);
  assert.match(src, /paidOnline:\s*prev\.paidOnline === true \? true : undefined,/);
  assert.doesNotMatch(src, /Boolean\(prev\.paidOnline \|\| next\.paidOnline\)/);
});

test("wallet.ts enforces captain ownership in settleHold and job ownership + done status in settleCash", () => {
  const src = readFileSync(new URL("./wallet.ts", import.meta.url), "utf8");
  assert.match(src, /if \(\/\^07\\d\{9\}\$\/\.test\(phone\) && holdPhone && phone !== holdPhone\)/);
  assert.match(src, /if \(makerId && makerId !== data\.phone\) throw new Error\("لا تملك هذا الطلب\."\);/);
  assert.match(src, /if \(row\.status !== "done"\) throw new Error\("الطلب لم يكتمل بعد\."\);/);
});

test("owner-guard, device-bind, upload handlers, and asiapay enforce hardened controls", () => {
  const ownerSrc = readFileSync(new URL("./owner-guard.server.ts", import.meta.url), "utf8");
  assert.match(ownerSrc, /function sameSecret\(left: string, right: string\)/);
  assert.doesNotMatch(ownerSrc, /initial === pin/);
  assert.match(ownerSrc, /audit\("owner_password_gap", false\)/);

  const deviceSrc = readFileSync(new URL("./device-bind.server.ts", import.meta.url), "utf8");
  assert.match(deviceSrc, /consumeRate\(hits, `code-ip:\$\{hashValue\(clientIp\(\)\)\}`/);
  assert.match(deviceSrc, /failureDelayMs\(\)/);

  const vehicleSrc = readFileSync(new URL("./vehicle.ts", import.meta.url), "utf8");
  assert.match(vehicleSrc, /isSafeDocumentDataUrl\(docData\)/);
  assert.match(vehicleSrc, /isSafeImageDataUrl\(portrait\)/);
  assert.match(vehicleSrc, /isSafePdfDataUrl\(pdf\)/);

  const controlSrc = readFileSync(new URL("./control.ts", import.meta.url), "utf8");
  assert.match(controlSrc, /isSafeImageDataUrl\(row\?\.portrait\)/);
  assert.match(controlSrc, /isSafeDocumentDataUrl\(paper\?\.doc_data\)/);

  const revisionSrc = readFileSync(new URL("./revision.ts", import.meta.url), "utf8");
  assert.match(revisionSrc, /isSafeImageDataUrl\(row\.proof\)/);

  const asiaSrc = readFileSync(new URL("./asiapay.server.ts", import.meta.url), "utf8");
  assert.match(asiaSrc, /AbortSignal\.timeout\(GATEWAY_TIMEOUT_MS\)/);
  assert.match(asiaSrc, /host === "asiapay\.iq" \|\| host\.endsWith\("\.asiapay\.iq"\)/);
});

test("confirmAccessCode verifies 6-digit code in constant time, tracks failures, and blocks foreign empty-device takeover", () => {
  const src = readFileSync(new URL("./access.server.ts", import.meta.url), "utf8");
  assert.match(src, /if \(!\/\^\\d\{6\}\$\/\.test\(expectedCode\) \|\| !sameHash\(hashValue\(givenCode\), hashValue\(expectedCode\)\)\) \{/);
  assert.match(src, /await noteFail\(sql, data\.phone\);/);
  assert.match(src, /select key_hash from signed_devices where phone = \$\{data\.phone\} and key_hash <> \$\{keyHash\} and revoked_at is null limit 1/);
  assert.match(src, /export function clearSessionCookie\(\)/);
  assert.match(src, /export async function signOutAccountSession\(/);
  assert.match(src, /export async function checkAccountSessionStatus\(/);
});

test("session readers enforce active signed_devices binding, non-trashed members, signed cookies, and clean cookie clearing", () => {
  const accessServerSrc = readFileSync(new URL("./access.server.ts", import.meta.url), "utf8");
  assert.match(accessServerSrc, /select key_hash from signed_devices[\s\S]*where phone = \$\{row\.phone\} and key_hash = \$\{row\.device_hash\} and revoked_at is null/);
  assert.match(accessServerSrc, /if \(members\[0\]\?\.trashed_at\) return null;/);
  assert.match(accessServerSrc, /clearSessionCookie\(\);/);

  const sessionFallbackSrc = readFileSync(new URL("./account-session.server.ts", import.meta.url), "utf8");
  assert.match(sessionFallbackSrc, /select key_hash from signed_devices/);
  assert.match(sessionFallbackSrc, /select trashed_at from members where phone = \$\{row\.phone\} limit 1/);
  assert.match(sessionFallbackSrc, /if \(members\[0\]\?\.trashed_at\) return "";/);

  const accountSrc = readFileSync(new URL("./account.ts", import.meta.url), "utf8");
  assert.match(accountSrc, /await resumeDeviceSession\(\{ phone: data\.phone, deviceKey: data\.deviceKey \}\);/);
  assert.match(accountSrc, /clearSessionCookie\(\);/);
  assert.doesNotMatch(accountSrc, /setCookie\(SESSION_COOKIE/);
});

test("settings and privacy UI enforce server sign-out, unified customer/captain security card, role-matched device keys, and no window.confirm", () => {
  const settingsSrc = readFileSync(new URL("../routes/settings.tsx", import.meta.url), "utf8");
  assert.match(settingsSrc, /<AccountSecurityCard/);
  assert.match(settingsSrc, /checkSessionStatus\(\{ data: \{ phone, deviceKey: key \} \}\)/);
  assert.match(settingsSrc, /signOutAccount\(\{ data: \{ phone: clean, deviceKey: deviceKey\("customer"\), release: true \} \}\)/);
  assert.match(settingsSrc, /signOutAccount\(\{ data: \{ phone: clean, deviceKey: key, release: true \} \}\)/);
  assert.doesNotMatch(settingsSrc, /window\.confirm/);

  const privacySrc = readFileSync(new URL("../routes/privacy.tsx", import.meta.url), "utf8");
  assert.match(privacySrc, /role === "captain" \? captainDeviceKey\(clean\)\.catch\(\(\) => deviceKey\("captain"\)\) : deviceKey\("customer"\)/);
  assert.match(privacySrc, /forgetEdition\(role === "captain" \? "captain" : "customer"\);/);
});

test("direct exit and automatic entry update are wired across Android, PWA, and Web shell", () => {
  const mainActivity = readFileSync(new URL("../../android/app/src/main/java/com/harfaa/app/MainActivity.kt", import.meta.url), "utf8");
  assert.match(mainActivity, /exitAppDirectly\(\)/);
  assert.match(mainActivity, /finishAndRemoveTask\(\)/);
  assert.match(mainActivity, /WebSettings\.LOAD_NO_CACHE/);
  assert.match(mainActivity, /override fun onRestart\(\)/);
  assert.match(mainActivity, /view\?\.clearHistory\(\)/);
  assert.doesNotMatch(mainActivity, /web\.canGoBack\(\)/);

  const alertBridge = readFileSync(new URL("../../android/app/src/main/java/com/harfaa/app/HarfaaAlert.kt", import.meta.url), "utf8");
  assert.match(alertBridge, /fun exitApp\(\)/);
  assert.match(alertBridge, /activity\.isTrustedPage\(\)/);

  const swReg = readFileSync(new URL("../../public/sw-register.js", import.meta.url), "utf8");
  assert.match(swReg, /controllerchange/);
  assert.match(swReg, /harfaa:app-resume/);
  assert.match(swReg, /location\.replace\(location\.href\)/);

  const shellSrc = readFileSync(new URL("../components/shell.tsx", import.meta.url), "utf8");
  assert.match(shellSrc, /applySeamlessUpdate/);
  assert.match(shellSrc, /harfaa:app-resume/);
  assert.match(shellSrc, /<Link\s+replace\s+to="\/settings"/);
});

test("multi-channel jump push (FCM + APNs + Web Push), Android full-screen jump, and iOS App Store files are hardened and secret-free", () => {
  const nativePush = readFileSync(new URL("./native-push.server.ts", import.meta.url), "utf8");
  assert.match(nativePush, /create table if not exists native_push_tokens/);
  assert.match(nativePush, /priority:\s*"HIGH"/);
  assert.match(nativePush, /direct_boot_ok:\s*true/);
  assert.match(nativePush, /"interruption-level":\s*"time-sensitive"/);
  assert.match(nativePush, /process\.env\.FCM_PRIVATE_KEY/);
  assert.match(nativePush, /process\.env\.APNS_PRIVATE_KEY/);
  assert.doesNotMatch(nativePush, /-----BEGIN PRIVATE KEY-----[A-Za-z0-9+/=]{40,}/);

  const pushServer = readFileSync(new URL("./push-server.ts", import.meta.url), "utf8");
  assert.match(pushServer, /export const saveNativePushToken = createServerFn/);
  assert.doesNotMatch(pushServer, /web-push/);

  const pushDispatch = readFileSync(new URL("./push-dispatch.server.ts", import.meta.url), "utf8");
  assert.match(pushDispatch, /dispatchNativeTokens\(/);
  assert.match(pushDispatch, /requireActor\(data\.deviceKey,\s*data\.phone\)/);

  const incomingActivity = readFileSync(
    new URL("../../android/app/src/main/java/com/harfaa/app/IncomingOrderActivity.kt", import.meta.url),
    "utf8",
  );
  assert.match(incomingActivity, /setShowWhenLocked\(true\)/);
  assert.match(incomingActivity, /setTurnScreenOn\(true\)/);
  assert.match(incomingActivity, /requestDismissKeyguard/);
  assert.match(incomingActivity, /JumpNotifier\.safeRelativePath/);

  const fcmService = readFileSync(
    new URL("../../android/app/src/main/java/com/harfaa/app/HarfaaMessagingService.kt", import.meta.url),
    "utf8",
  );
  assert.match(fcmService, /class HarfaaMessagingService : FirebaseMessagingService\(\)/);
  assert.match(fcmService, /setFullScreenIntent\(incomingPending,\s*true\)/);
  assert.match(fcmService, /NotificationCompat\.CATEGORY_CALL/);

  const manifest = readFileSync(new URL("../../android/app/src/main/AndroidManifest.xml", import.meta.url), "utf8");
  assert.match(manifest, /android:name="\.IncomingOrderActivity"/);
  assert.match(manifest, /android:exported="false"/);
  assert.match(manifest, /android:name="\.HarfaaMessagingService"/);
  assert.match(manifest, /REQUEST_IGNORE_BATTERY_OPTIMIZATIONS/);

  const iosAppDelegate = readFileSync(new URL("../../ios/HarfaaApp/AppDelegate.swift", import.meta.url), "utf8");
  assert.match(iosAppDelegate, /HARFAA_ORDER_JUMP/);
  assert.match(iosAppDelegate, /OPEN_ORDER/);
  assert.match(iosAppDelegate, /didRegisterForRemoteNotificationsWithDeviceToken/);

  const iosWebView = readFileSync(new URL("../../ios/HarfaaApp/WebViewController.swift", import.meta.url), "utf8");
  assert.match(iosWebView, /isTrustedAppUrl/);
  assert.match(iosWebView, /interruptionLevel = \.timeSensitive/);
  assert.match(iosWebView, /harfaa:app-resume/);

  const iosEntitlements = readFileSync(new URL("../../ios/HarfaaApp/Harfaa.entitlements", import.meta.url), "utf8");
  assert.match(iosEntitlements, /com\.apple\.developer\.usernotifications\.time-sensitive/);
  assert.match(iosEntitlements, /applinks:www\.harfaa\.com/);

  const iosPrivacy = readFileSync(new URL("../../ios/HarfaaApp/PrivacyInfo.xcprivacy", import.meta.url), "utf8");
  assert.match(iosPrivacy, /NSPrivacyTracking/);
  assert.match(iosPrivacy, /CA92\.1/);

  const aasa = JSON.parse(readFileSync(new URL("../../public/.well-known/apple-app-site-association", import.meta.url), "utf8"));
  assert.equal(Array.isArray(aasa.applinks?.details), true);

  const jumpCard = readFileSync(new URL("../components/captain-jump-card.tsx", import.meta.url), "utf8");
  assert.match(jumpCard, /اختبار قفزة الطلب الآن/);
  assert.match(jumpCard, /triggerJumpTest/);
});

test("HARFAA Security Shield enforces single-owner PIN + single-use proposal tokens, honest external status, 13 dashboard sections, and hardened CI/DB", () => {
  const migSql = readFileSync(new URL("../../migrations/0043_harfaa_security_shield.sql", import.meta.url), "utf8");
  for (const table of [
    "shield_rate_limits",
    "shield_checks",
    "shield_alerts",
    "shield_incidents",
    "shield_repair_proposals",
    "shield_owner_approvals",
    "shield_audit_log",
    "shield_backup_snapshots",
    "shield_chain_verifications",
  ]) {
    assert.match(migSql, new RegExp(`create table if not exists ${table}`, "i"));
  }
  assert.doesNotMatch(migSql, /\bdrop\s+table\b|\btruncate\b/i);

  const shieldServer = readFileSync(new URL("./shield.server.ts", import.meta.url), "utf8");
  assert.match(shieldServer, /requireOwner\("shield"\)/);
  assert.match(shieldServer, /requireOwner\("shield-approve"\)/);
  assert.match(shieldServer, /sameToken\(proposal\.approval_token,\s*input\.approvalToken\)/);
  assert.match(shieldServer, /if \(proposal\.risk_level !== "low"\)[\s\S]*assertOwnerPassword\(input\.pin\)/);
  assert.match(shieldServer, /set status = 'executing', approval_token = ''/);
  assert.match(shieldServer, /"غير متصلة أو غير مفحوصة"/);
  assert.doesNotMatch(shieldServer, /process\.env\.SESSION_SECRET|process\.env\.DATABASE_URL|process\.env\.FCM_PRIVATE_KEY/);

  const fortressUi = readFileSync(new URL("../components/owner-security-fortress.tsx", import.meta.url), "utf8");
  assert.match(fortressUi, /درع حرفة – مركز الأمن والحماية/);
  assert.match(fortressUi, /harfaa-shield-outage-v1/);
  assert.match(fortressUi, /١٣\. النسخ والاستعادة/);
  assert.doesNotMatch(fortressUi, /window\.confirm|window\.alert|window\.prompt/);

  const ownerRoute = readFileSync(new URL("../routes/owner.tsx", import.meta.url), "utf8");
  assert.match(ownerRoute, /\["shield",\s*"درع حرفة",\s*ShieldCheck\]/);
  assert.match(ownerRoute, /tab === "shield" && <OwnerSecurityFortress \/>/);
  assert.doesNotMatch(ownerRoute, /window\.confirm|window\.alert/);

  const dbSrc = readFileSync(new URL("./db.ts", import.meta.url), "utf8");
  assert.match(dbSrc, /statement_timeout:\s*12_000/);
  assert.match(dbSrc, /query_timeout:\s*12_000/);
  assert.match(dbSrc, /rejectUnauthorized:\s*true/);

  const deployWorkflow = readFileSync(new URL("../../.github/workflows/deploy.yml", import.meta.url), "utf8");
  assert.match(deployWorkflow, /persist-credentials:\s*false/);
  assert.match(deployWorkflow, /bun audit --audit-level=high/);
  assert.match(deployWorkflow, /npx tsc --noEmit/);
  assert.match(deployWorkflow, /npm run check:auth/);
  assert.match(deployWorkflow, /npm run test:security/);

  const androidWorkflow = readFileSync(new URL("../../.github/workflows/android-release.yml", import.meta.url), "utf8");
  assert.match(androidWorkflow, /persist-credentials:\s*false/);
  assert.match(androidWorkflow, /rm -f android\/app\/google-services\.json/);

  const codeowners = readFileSync(new URL("../../.github/CODEOWNERS", import.meta.url), "utf8");
  assert.match(codeowners, /\/\.github\//);
  assert.match(codeowners, /\/src\/lib\/owner-guard\.server\.ts/);
  assert.match(codeowners, /\/src\/lib\/shield\*/);
});

test("Foreign resident verification enforces encryption, magic-byte image inspection, 5-min signed URLs, pending locks, and 30-day pruning", async () => {
  const {
    SIGNED_URL_TTL_MS,
    createSignedVerificationFileUrl,
    decryptPassportNumber,
    encryptPassportNumber,
    inspectImageUpload,
    isSafeVaultPath,
    normalizePassportNumber,
    passportBlindHash,
    validateResidencyExpiryDate,
    verifySignedVerificationToken,
  } = await import("./resident-verification.server");

  const prevKey = process.env.PASSPORT_ENCRYPTION_KEY;
  process.env.PASSPORT_ENCRYPTION_KEY = "unit-test-resident-master-secret-32chars";
  const fakeSql = (async () => []) as unknown as Parameters<typeof encryptPassportNumber>[0];

  try {
    // 1. Passport normalization, AES-256-GCM encryption & blind hash
    const normalized = normalizePassportNumber(" a-1234 5678 ");
    assert.equal(normalized, "A12345678");
    const encrypted = await encryptPassportNumber(fakeSql, normalized);
    assert.match(encrypted, /^enc\$v1\$/);
    assert.equal(encrypted.includes("A12345678"), false);
    const decrypted = await decryptPassportNumber(fakeSql, encrypted);
    assert.equal(decrypted, "A12345678");
    const hashA = await passportBlindHash(fakeSql, "A12345678");
    const hashB = await passportBlindHash(fakeSql, "A12345678");
    assert.equal(hashA, hashB);
    assert.match(hashA, /^[a-f0-9]{64}$/);

    // 2. Non-expired residency/visa date check (UTC+3 Baghdad time)
    const fixedNow = Date.UTC(2026, 5, 10, 12, 0, 0); // 2026-06-10
    assert.throws(() => validateResidencyExpiryDate("2026-06-09", fixedNow), /منتهٍ/);
    assert.throws(() => validateResidencyExpiryDate("2026-06-10", fixedNow), /منتهٍ/);
    assert.equal(validateResidencyExpiryDate("2026-06-11", fixedNow), "2026-06-11");

    // 3. Magic-byte & 5MB image restriction (JPG/PNG/WEBP only)
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const webpBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x10, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    const svgBytes = new TextEncoder().encode("<svg onload=alert(1)></svg>");

    assert.equal(inspectImageUpload(jpegBytes, "image/jpeg").ext, "jpg");
    assert.equal(inspectImageUpload(pngBytes, "image/png").ext, "png");
    assert.equal(inspectImageUpload(webpBytes, "image/webp").ext, "webp");
    assert.throws(() => inspectImageUpload(svgBytes, "image/svg+xml"), /JPG أو PNG أو WEBP/);
    assert.throws(() => inspectImageUpload(jpegBytes, "image/png"), /لا يطابق/);
    assert.throws(() => inspectImageUpload(new Uint8Array(5 * 1024 * 1024 + 1), "image/jpeg"), /5MB/);

    // 4. Private vault paths & 5-minute HMAC signed URLs
    const vaultPath = "vault://resident/0123456789abcdef01234567/passport.jpg";
    assert.equal(isSafeVaultPath(vaultPath), true);
    assert.equal(isSafeVaultPath("vault://resident/../secret/passport.jpg"), false);
    assert.equal(isSafeVaultPath("https://public.example/passport.jpg"), false);

    const signed = await createSignedVerificationFileUrl(fakeSql, vaultPath, fixedNow);
    assert.match(signed.url, /^\/api\/owner\/verification-file\?token=/);
    const token = decodeURIComponent(signed.url.split("token=")[1] ?? "");
    assert.equal(await verifySignedVerificationToken(fakeSql, token, fixedNow + 60_000), vaultPath);
    await assert.rejects(
      () => verifySignedVerificationToken(fakeSql, token, fixedNow + SIGNED_URL_TTL_MS + 1000),
      /انتهت صلاحية الرابط المؤقت/,
    );
    await assert.rejects(
      () => verifySignedVerificationToken(fakeSql, `${token}tampered`, fixedNow + 1000),
      /توقيع الرابط المؤقت غير صالح/,
    );
  } finally {
    if (prevKey === undefined) delete process.env.PASSPORT_ENCRYPTION_KEY;
    else process.env.PASSPORT_ENCRYPTION_KEY = prevKey;
  }

  // 5. Structural checks across schema, storage routes, access gates, matching, pruning, and UI
  const migSql = readFileSync(new URL("../../migrations/0044_resident_verifications.sql", import.meta.url), "utf8");
  assert.match(migSql, /create table if not exists user_verifications/i);
  assert.match(migSql, /nationality_type text not null default 'iraqi'/i);
  assert.match(migSql, /passport_number_hash text unique/i);
  assert.match(migSql, /verification_status text not null default 'pending'/i);
  assert.match(migSql, /create table if not exists private_verification_files/i);
  assert.match(migSql, /auto_prune_foreign_passport_images boolean not null default false/i);

  const fileApi = readFileSync(new URL("../routes/api.owner.verification-file.ts", import.meta.url), "utf8");
  assert.match(fileApi, /requireOwner\("resident-file"\)/);
  assert.match(fileApi, /verifySignedVerificationToken\(sql,\s*token\)/);
  assert.match(fileApi, /no-store, no-cache, must-revalidate, private/);

  const uploadApi = readFileSync(new URL("../routes/api.verification-upload.ts", import.meta.url), "utf8");
  assert.match(uploadApi, /MAX_VERIFICATION_IMAGE_BYTES/);
  assert.match(uploadApi, /storePrivateVerificationFile/);

  const accessSrc = readFileSync(new URL("./access.server.ts", import.meta.url), "utf8");
  assert.match(accessSrc, /getForeignVerificationBlock/);
  assert.match(accessSrc, /submitForeignVerification/);
  assert.match(accessSrc, /from user_verifications[\s\S]*nationality_type = 'foreign' and verification_status <> 'approved'/);

  const dutySrc = readFileSync(new URL("./captain-duty.server.ts", import.meta.url), "utf8");
  assert.match(dutySrc, /from user_verifications[\s\S]*PENDING_APPROVAL/);

  const matchSrc = readFileSync(new URL("./match-desk.server.ts", import.meta.url), "utf8");
  assert.match(matchSrc, /left join user_verifications uv on/);
  assert.match(matchSrc, /uv\.verification_status = 'approved'/);
  assert.match(matchSrc, /accountHold\(sql,\s*who\.phone,\s*"customer"\)/);

  const pruneSrc = readFileSync(new URL("./storage-prune.server.ts", import.meta.url), "utf8");
  assert.match(pruneSrc, /pruneExpiredForeignPassportImages/);

  const residentUi = readFileSync(new URL("../components/nationality-verification-fields.tsx", import.meta.url), "utf8");
  assert.match(residentUi, /مقيم أو أجنبي/);
  assert.match(residentUi, /\/api\/verification-upload/);
  assert.match(residentUi, /accept="\.jpg,\.jpeg,\.png,\.webp,image\/jpeg,image\/png,image\/webp"/);

  const ownerUi = readFileSync(new URL("../components/owner-resident-verifications.tsx", import.meta.url), "utf8");
  assert.match(ownerUi, /طلبات توثيق الأجانب/);
  assert.match(ownerUi, /موافقة وتفعيل الحساب/);
  assert.match(ownerUi, /رفض/);
  assert.match(ownerUi, /30 يوماً/);
  assert.doesNotMatch(ownerUi, /window\.confirm|window\.alert|window\.prompt|window\.open/);
});

test("Tiered Harfaa Shield enforces Argon2id secrets, RFC 6238 2FA, AES-256-GCM backups, 24h Safe Mode, 10-min shutdown grace, and Watchdog gating", async () => {
  const {
    computeTotpToken,
    decryptShieldPayload,
    encryptShieldPayload,
    generateTotpSecret,
    hashSecretArgon2,
    verifySecretHash,
    verifyTotpCode,
  } = await import("./shield-crypto.server");

  // 1. Argon2id hash & verify without storing plaintext
  const secret = "Harfaa-Tiered-Test-Secret-2026!";
  const argonHash = await hashSecretArgon2(secret);
  assert.match(argonHash, /^argon2id\$v=19\$m=8192,t=3,p=1\$/);
  assert.equal(argonHash.includes(secret), false);
  assert.equal(await verifySecretHash(secret, argonHash), true);
  assert.equal(await verifySecretHash("wrong-secret-value", argonHash), false);
  await assert.rejects(() => hashSecretArgon2("123"), /6/);

  // 2. AES-256-GCM backup snapshot encryption & tamper detection
  const sampleManifest = JSON.stringify({ ok: true, count: 42 });
  const enc = encryptShieldPayload(sampleManifest, "backup-test-key-harfaa-2026");
  assert.match(enc, /^enc\$aes256gcm\$v1\$/);
  assert.equal(enc.includes("42"), false);
  assert.equal(decryptShieldPayload(enc, "backup-test-key-harfaa-2026"), sampleManifest);
  assert.throws(() => decryptShieldPayload(`${enc}x`, "backup-test-key-harfaa-2026"));

  // 3. RFC 6238 TOTP 2FA verification
  const totpSecret = generateTotpSecret();
  assert.match(totpSecret, /^[A-Z2-7]{32}$/);
  const nowMs = Date.UTC(2026, 11, 12, 10, 0, 0);
  const code = computeTotpToken(totpSecret, nowMs);
  assert.match(code, /^\d{6}$/);
  assert.equal(verifyTotpCode(totpSecret, code, nowMs), true);
  assert.equal(verifyTotpCode(totpSecret, "000000", nowMs) && code !== "000000", false);

  // 4. Schema, engine, routes, scripts & runbook checks
  const tieredMig = readFileSync(new URL("../../migrations/0045_harfaa_shield_tiered.sql", import.meta.url), "utf8");
  assert.match(tieredMig, /create table if not exists shield_runtime_state/i);
  assert.match(tieredMig, /create table if not exists shield_secrets/i);
  assert.match(tieredMig, /create table if not exists shield_lifecycle_probes/i);
  assert.doesNotMatch(tieredMig, /\bdrop\s+table\b|\btruncate\b/i);

  const tieredSrv = readFileSync(new URL("./shield-tiered.server.ts", import.meta.url), "utf8");
  assert.match(tieredSrv, /TEN_MINUTES_MS = 10 \* 60 \* 1000/);
  assert.match(tieredSrv, /TWENTY_FOUR_HOURS_MS = 24 \* 60 \* 60 \* 1000/);
  assert.match(tieredSrv, /safe_mode_enabled = true/);
  assert.match(tieredSrv, /createEncryptedSnapshot\(sql,\s*"pre-permanent-shutdown"\)/);
  assert.match(tieredSrv, /resolveTrustedCanonicalUrl\(\)/);

  const watchdogRoute = readFileSync(new URL("../routes/api.shield.watchdog.ts", import.meta.url), "utf8");
  assert.match(watchdogRoute, /SHIELD_WATCHDOG_SECRET/);
  assert.match(watchdogRoute, /requireOwner\("shield"\)/);
  assert.match(watchdogRoute, /consumePersistentRate/);

  const fortressUi = readFileSync(new URL("../components/owner-security-fortress.tsx", import.meta.url), "utf8");
  assert.match(fortressUi, /١٤\. الرموز والتحكم الخاص/);
  assert.match(fortressUi, /الوضع الآمن مفعّل تلقائياً/);
  assert.match(fortressUi, /إطفاء نهائي \(مهلة ١٠ دقائق\)/);
  assert.doesNotMatch(fortressUi, /window\.confirm|window\.alert|window\.prompt|window\.open/);

  for (const scriptFile of [
    "../../scripts/shield-backup.mjs",
    "../../scripts/shield-restore.mjs",
    "../../scripts/shield-watchdog.mjs",
    "../../docs/HARFAA_SHIELD_RUNBOOK.md",
  ]) {
    const content = readFileSync(new URL(scriptFile, import.meta.url), "utf8");
    assert.equal(content.length > 100, true);
  }
});

test("Owner panel long-press delete enforces requireOwner('ownerDelete'), allowlists, escrow protection, and موافق/رجوع confirmation", () => {
  const guardSrc = readFileSync(new URL("./owner-guard.server.ts", import.meta.url), "utf8");
  assert.match(guardSrc, /"ownerDelete"/);
  assert.match(guardSrc, /\["banUser",[\s\S]*"ownerDelete"\]\.includes\(action\)/);

  const controlSrc = readFileSync(new URL("./control.ts", import.meta.url), "utf8");
  assert.match(controlSrc, /export const deleteOwnerMail = createServerFn/);
  assert.match(controlSrc, /export const deleteOwnerNonEssential = createServerFn/);
  assert.match(controlSrc, /openOwner\("ownerDelete"\)/);
  assert.match(controlSrc, /row\.kind === "trash" \|\| row\.kind === "intrusion" \|\| row\.kind === "job"/);
  assert.match(controlSrc, /wallet_holds where job_id = \$\{data\.id\} and status = 'HOLD'/);
  assert.match(controlSrc, /status in \('cancelled', 'declined', 'done'\)/);

  const supportSrv = readFileSync(new URL("./profile-support.server.ts", import.meta.url), "utf8");
  assert.match(supportSrv, /export async function deleteOwnerSupportEntryServer/);
  assert.match(supportSrv, /requireOwner\("ownerDelete"\)/);

  const supportUi = readFileSync(new URL("../components/owner-support-inbox.tsx", import.meta.url), "utf8");
  assert.match(supportUi, /useLongPressHold/);
  assert.match(supportUi, /LongPressDeleteBar/);
  assert.match(supportUi, /deleteOwnerSupportEntry/);
  assert.doesNotMatch(supportUi, /window\.confirm|window\.alert|window\.prompt/);

  const longPressUi = readFileSync(new URL("../components/owner-long-press.tsx", import.meta.url), "utf8");
  assert.match(longPressUi, /onPointerDown/);
  assert.match(longPressUi, /<span>حذف<\/span>/);
  assert.match(longPressUi, /<span>\{busy \? "جارٍ الحذف…" : "موافق"\}<\/span>/);
  assert.match(longPressUi, /<span>رجوع<\/span>/);
  assert.doesNotMatch(longPressUi, /window\.confirm|window\.alert|window\.prompt/);

  const ownerRoute = readFileSync(new URL("../routes/owner.tsx", import.meta.url), "utf8");
  assert.match(ownerRoute, /deleteOwnerMail/);
  assert.match(ownerRoute, /deleteOwnerNonEssential/);
  assert.match(ownerRoute, /LongPressDeleteBar/);
});

