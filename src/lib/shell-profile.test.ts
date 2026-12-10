import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("settings embeds UserProfilePanel directly and captain home has no standalone profile banner", () => {
  const settingsSrc = readFileSync("src/routes/settings.tsx", "utf8");
  assert.match(settingsSrc, /import\s+\{\s*UserProfilePanel\s*\}\s+from\s+"@\/components\/user-profile-panel"/);
  assert.match(settingsSrc, /<UserProfilePanel\s+embedded\s*\/>/);

  const profileRouteSrc = readFileSync("src/routes/profile.tsx", "utf8");
  assert.match(profileRouteSrc, /<UserProfilePanel\s*\/>/);
  assert.match(profileRouteSrc, /to="\/settings"/);

  const captainHomeSrc = readFileSync("src/captain/home.tsx", "utf8");
  assert.doesNotMatch(captainHomeSrc, /to="\/profile"/);
});

test("shell auto-hides all header icons including settings after 3 seconds and uses full-width layout", () => {
  const shellSrc = readFileSync("src/components/shell.tsx", "utf8");
  assert.match(shellSrc, /HEADER_TOOLS_HIDE_MS\s*=\s*3000/);
  assert.match(shellSrc, /toolModalOpen\s*=\s*cityOpen\s*\|\|\s*safetyOpen/);
  assert.match(shellSrc, /toolsVisible\s*=\s*tools\s*\|\|\s*toolModalOpen/);

  // Only one Settings icon link exists in header and lives inside the auto-hiding toolbar wrapper
  const settingsLinks = shellSrc.match(/to="\/settings"/g) ?? [];
  assert.equal(settingsLinks.length, 1);

  // Main container uses full unobstructed width on mobile/tablet
  assert.match(shellSrc, /<main className="[^"]*max-w-none[^"]*">/);

  // SafetyButton supports modal open tracking
  const safetySrc = readFileSync("src/components/safety.tsx", "utf8");
  assert.match(safetySrc, /onOpenChange\?:\s*\(open:\s*boolean\)\s*=>\s*void/);
});
