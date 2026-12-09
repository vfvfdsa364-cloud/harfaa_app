import assert from "node:assert/strict";
import test from "node:test";
import { acceptableOwnerPin, clearOwnerCookie, consumeRate, failureDelayMs, isAllowedPushPayload, isAttackUrl, isScanner, isSensitivePath, lockoutMs, maskIp, migrateLocalKeys, OWNER_ATTEMPT_GAP_MS, ownerSessionCookie, pageCsp, requestBudget, safeSameOriginPath, stampInlineScriptNonces } from "./security.ts";

test("owner cookie is httpOnly secure and strict", () => {
  const header = ownerSessionCookie("abc");
  assert.match(header, /harfaa_owner_session=abc/);
  assert.match(header, /HttpOnly/);
  assert.match(header, /Secure/);
  assert.match(header, /SameSite=Strict/);
  assert.doesNotMatch(header, /hirfa-owner-pin/);
});

test("logout cookie clears the session", () => {
  assert.match(clearOwnerCookie(), /Max-Age=0/);
});

test("lockout grows and ip is masked", () => {
  assert.equal(lockoutMs(1), 0);
  assert.equal(lockoutMs(3), 60_000);
  assert.equal(lockoutMs(5), 15 * 60_000);
  assert.equal(lockoutMs(8), 60 * 60_000);
  assert.equal(lockoutMs(12), 6 * 60 * 60_000);
  assert.equal(maskIp("203.0.113.44"), "203.0.113.0");
  assert.equal(acceptableOwnerPin("849261"), true);
  assert.equal(acceptableOwnerPin("8492"), false);
  assert.equal(acceptableOwnerPin("1".repeat(64)), false);
  assert.equal(acceptableOwnerPin("123"), false);
  assert.equal(acceptableOwnerPin("1".repeat(65)), false);
  assert.equal(OWNER_ATTEMPT_GAP_MS >= 1000, true);
  assert.equal(failureDelayMs() >= 500, true);
  assert.equal(isSensitivePath("/.env"), true);
  assert.equal(isSensitivePath("/.git/config"), true);
  assert.equal(isSensitivePath("/wp-admin"), true);
  assert.equal(isSensitivePath("/phpmyadmin"), true);
  assert.equal(isSensitivePath("/backup.sql"), true);
  assert.equal(isSensitivePath("/"), false);
  assert.equal(isSensitivePath("/owner"), false);
  assert.equal(isAttackUrl("/search", "q=union%20select"), true);
  assert.equal(isAttackUrl("/", "q=حلاقة"), false);
  assert.equal(isAttackUrl("/file", "x=../../etc/passwd"), true);
  assert.equal(isSensitivePath("/source-snapshot.server.json"), true);
  assert.equal(requestBudget("/_serverFn/ownerLogin").limit, 8);
  assert.equal(requestBudget("/review").limit, 12);
  assert.equal(isScanner("sqlmap/1.7"), true);
  assert.equal(isScanner("Mozilla/5.0"), false);
  assert.equal(requestBudget("/api/auth/sign-in").limit, 10);
  assert.equal(requestBudget("/_serverFn/abc").limit >= 120, true);
  const store = new Map();
  assert.equal(consumeRate(store, "ip", 2, 1000, 0).ok, true);
  assert.equal(consumeRate(store, "ip", 2, 1000, 10).ok, true);
  assert.equal(consumeRate(store, "ip", 2, 1000, 20).ok, false);
  const stamped = stampInlineScriptNonces('<script src="/boot.js"></script><script>start()</script>', "abc+/=12");
  assert.match(stamped, /src="\/boot.js"/);
  assert.match(stamped, /<script nonce="abc\+\/=12">start/);
  assert.match(pageCsp("abc"), /script-src 'self' 'nonce-abc'/);
  assert.doesNotMatch(pageCsp("abc"), /script-src 'self' 'unsafe-inline'/);
  assert.match(pageCsp(""), /script-src 'self' 'unsafe-inline'/);
  assert.doesNotMatch(pageCsp("abc", "pay"), /unsafe-inline/);
  assert.match(pageCsp("abc", "pay"), /style-src 'self' 'nonce-abc'/);
});

test("storage migration keeps user data and drops the pin", () => {
  const bag = new Map<string, string>([
    ["hirfa-install-hide", "1"],
    ["hirfa-owner-pin", "849261"],
  ]);
  migrateLocalKeys(
    (key) => bag.get(key) ?? null,
    (key, value) => bag.set(key, value),
    (key) => bag.delete(key),
  );
  assert.equal(bag.get("harfaa-install-hide"), "1");
  assert.equal(bag.has("hirfa-install-hide"), false);
  assert.equal(bag.has("hirfa-owner-pin"), false);
});

test("push payload rejects external urls and unknown types", () => {
  assert.equal(isAllowedPushPayload({ type: "request_update", title: "طلب", body: "وصل", url: "/captain/jobs" }), true);
  assert.equal(isAllowedPushPayload({ type: "evil", url: "https://evil.example" }), false);
  assert.equal(safeSameOriginPath("https://evil.example"), "/");
  assert.equal(safeSameOriginPath("/captain/jobs"), "/captain/jobs");
});

test("hardened shield blocks config/source-map probes, modern scanners, and rate-limits identity/support endpoints", () => {
  assert.equal(isSensitivePath("/package.json"), true);
  assert.equal(isSensitivePath("/vercel.json"), true);
  assert.equal(isSensitivePath("/.github/workflows/deploy.yml"), true);
  assert.equal(isSensitivePath("/assets/app.js.map"), true);
  assert.equal(isSensitivePath("/migrations/0001_init.sql"), true);
  assert.equal(isSensitivePath("/AGENTS.md"), true);
  assert.equal(isSensitivePath("/profile"), false);
  assert.equal(isScanner("Nuclei - Open-source project"), true);
  assert.equal(isScanner("ffuf/2.1.0"), true);
  assert.equal(requestBudget("/_serverFn/submitCaptainIdentityProfile").limit, 8);
  assert.equal(requestBudget("/_serverFn/sendMySupportMessage").limit, 8);
});
