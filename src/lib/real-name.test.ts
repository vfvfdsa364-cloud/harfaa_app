import assert from "node:assert/strict";
import test from "node:test";
import { isRealPersonName } from "./real-name.ts";

test("a two-part Arabic name is real", () => {
  assert.equal(isRealPersonName("عاصم علي"), true);
  assert.equal(isRealPersonName("ضياء تميم"), true);
});

test("a test label on the same phone is not a real name", () => {
  assert.equal(isRealPersonName("صفاء التميمي اساسيات 2"), false);
  assert.equal(isRealPersonName("صفاء التميمي اساسيات"), false);
  assert.equal(isRealPersonName("كابتن"), false);
});
