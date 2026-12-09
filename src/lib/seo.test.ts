import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  PUBLIC_INDEXABLE_PATHS,
  SITE_ORIGIN,
  canonicalRedirectTarget,
  canonicalUrl,
  isPublicIndexablePath,
  normalizeSeoPath,
  robotsDirectiveForPath,
  seoMetaForPath,
} from "./seo.ts";

test("normalizeSeoPath and canonicalUrl produce clean self-referencing URLs without trailing slash conflicts", () => {
  assert.equal(normalizeSeoPath("/"), "/");
  assert.equal(normalizeSeoPath("/captain/"), "/captain");
  assert.equal(normalizeSeoPath("/captain?edition=captain"), "/captain");
  assert.equal(normalizeSeoPath("/privacy///"), "/privacy");
  assert.equal(normalizeSeoPath("/terms#section"), "/terms");

  assert.equal(canonicalUrl("/"), "https://harfaa.com/");
  assert.equal(canonicalUrl("/captain/"), "https://harfaa.com/captain");
  assert.equal(canonicalUrl("/privacy"), "https://harfaa.com/privacy");
  assert.equal(canonicalUrl("/terms"), "https://harfaa.com/terms");
  assert.equal(canonicalUrl("/refund"), "https://harfaa.com/refund");

  // Every public page must have its own distinct canonical URL (never one shared canonical).
  const canonicals = PUBLIC_INDEXABLE_PATHS.map((path) => seoMetaForPath(path).canonical);
  assert.equal(new Set(canonicals).size, PUBLIC_INDEXABLE_PATHS.length);
  for (const path of PUBLIC_INDEXABLE_PATHS) {
    const meta = seoMetaForPath(path);
    assert.equal(meta.indexable, true);
    assert.equal(meta.robots, "index, follow");
    assert.equal(meta.canonical, `${SITE_ORIGIN}${path}`);
    assert.equal(meta.ogUrl, meta.canonical);
  }
});

test("private user, captain workspace, owner, and auth-gated routes are excluded from indexing", () => {
  const privatePaths = [
    "/owner",
    "/owner/settings",
    "/review",
    "/profile",
    "/wallet",
    "/requests",
    "/chats",
    "/saved",
    "/settings",
    "/sub",
    "/captain/jobs",
    "/captain/earn",
    "/captain/j/r12345",
    "/receipt/DJIQ-1",
    "/pay/zaincash/success",
    "/pay/zaincash/failure",
    "/pay/asia/success",
    "/c/blacksmith",
    "/m/07801234567",
  ];
  for (const path of privatePaths) {
    assert.equal(isPublicIndexablePath(path), false, `${path} should not be indexable`);
    const meta = seoMetaForPath(path);
    assert.equal(meta.indexable, false);
    assert.equal(meta.canonical, null, `${path} should not emit a conflicting canonical tag`);
    assert.match(meta.robots, /^noindex, nofollow/);
  }
  assert.equal(robotsDirectiveForPath("/owner"), "noindex, nofollow, noarchive");
});

test("canonicalRedirectTarget unifies www, http, and trailing slashes with 301 while preserving assetlinks and avoiding loops", () => {
  // www -> apex (both http and https)
  assert.equal(
    canonicalRedirectTarget({ host: "www.harfaa.com", proto: "https", pathname: "/", search: "" }),
    "https://harfaa.com/",
  );
  assert.equal(
    canonicalRedirectTarget({ host: "www.harfaa.com", proto: "http", pathname: "/privacy", search: "" }),
    "https://harfaa.com/privacy",
  );
  assert.equal(
    canonicalRedirectTarget({ host: "www.harfaa.com", proto: "https", pathname: "/captain/", search: "?edition=captain" }),
    "https://harfaa.com/captain?edition=captain",
  );

  // http apex -> https apex
  assert.equal(
    canonicalRedirectTarget({ host: "harfaa.com", proto: "http", pathname: "/terms", search: "" }),
    "https://harfaa.com/terms",
  );

  // trailing slash on apex document paths -> 301 to clean path
  assert.equal(
    canonicalRedirectTarget({ host: "harfaa.com", proto: "https", pathname: "/captain/", search: "" }),
    "https://harfaa.com/captain",
  );
  assert.equal(
    canonicalRedirectTarget({ host: "harfaa.com", proto: "https", pathname: "/privacy/", search: "" }),
    "https://harfaa.com/privacy",
  );

  // already canonical -> null (no redirect loop!)
  for (const path of PUBLIC_INDEXABLE_PATHS) {
    assert.equal(
      canonicalRedirectTarget({ host: "harfaa.com", proto: "https", pathname: path, search: "" }),
      null,
      `canonical path ${path} must not redirect`,
    );
  }

  // Android App Links on www.harfaa.com over HTTPS must NOT redirect
  assert.equal(
    canonicalRedirectTarget({
      host: "www.harfaa.com",
      proto: "https",
      pathname: "/.well-known/assetlinks.json",
      search: "",
    }),
    null,
  );

  // Preview / localhost hosts must never be redirected
  assert.equal(
    canonicalRedirectTarget({ host: "localhost", proto: "http", pathname: "/captain/", search: "" }),
    null,
  );
});

test("public/sitemap.xml and public/robots.txt match the exact canonical public URLs with zero conflicts", () => {
  const sitemap = readFileSync(new URL("../../public/sitemap.xml", import.meta.url), "utf8");
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const expected = PUBLIC_INDEXABLE_PATHS.map((path) => `${SITE_ORIGIN}${path}`);
  assert.deepEqual(locs, expected);
  assert.doesNotMatch(sitemap, /www\.harfaa\.com/);
  assert.doesNotMatch(sitemap, /\/(owner|profile|wallet|requests|chats|saved|settings|pay|review)\b/);

  const robots = readFileSync(new URL("../../public/robots.txt", import.meta.url), "utf8");
  assert.match(robots, /^User-agent: \*/m);
  assert.match(robots, /^Allow: \//m);
  assert.match(robots, /^Disallow: \/owner$/m);
  assert.match(robots, /^Disallow: \/review$/m);
  assert.match(robots, /^Disallow: \/pay\/$/m);
  assert.match(robots, /^Sitemap: https:\/\/harfaa\.com\/sitemap\.xml$/m);
  // Public pages must never be disallowed
  assert.doesNotMatch(robots, /^Disallow: \/(captain|privacy|terms|refund)\b/m);
});

test("server/middleware/shield.ts and src/routes/__root.tsx wire 301 canonical redirects and per-page robots/canonical cleanly", () => {
  const shieldSource = readFileSync(new URL("../../server/middleware/shield.ts", import.meta.url), "utf8");
  assert.match(shieldSource, /canonicalRedirectTarget/);
  assert.match(shieldSource, /canonicalUrl/);
  assert.match(shieldSource, /isPublicIndexablePath/);
  assert.match(shieldSource, /robotsDirectiveForPath/);
  assert.match(shieldSource, /status:\s*301/);
  assert.match(shieldSource, /x-robots-tag/i);
  // Must not hardcode the homepage canonical inside settleShare for every route
  assert.doesNotMatch(shieldSource, /og:url" content="https:\/\/harfaa\.com\/"/);

  const rootSource = readFileSync(new URL("../routes/__root.tsx", import.meta.url), "utf8");
  assert.match(rootSource, /seoMetaForPath/);
  assert.match(rootSource, /seo\.canonical\s*\?\s*\[\{\s*rel:\s*"canonical"/);
  assert.match(rootSource, /name:\s*"robots",\s*content:\s*seo\.robots/);
});
