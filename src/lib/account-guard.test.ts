import assert from "node:assert/strict";
import test from "node:test";
import { deskAllowsDevice } from "./account-guard.ts";

const approved = { approved_at: 10, rejected_at: null, device_hash: "abc" };

test("جهاز بلا بصمة مسجّلة لا يستعيد الحساب", () => {
  assert.equal(deskAllowsDevice([{ ...approved, device_hash: "" }], "abc"), false);
  assert.equal(deskAllowsDevice([approved], ""), false);
});

test("الاستعادة للجهاز الموافق عليه فقط", () => {
  assert.equal(deskAllowsDevice([approved], "abc"), true);
  assert.equal(deskAllowsDevice([approved], "other"), false);
  assert.equal(deskAllowsDevice([{ ...approved, rejected_at: 20 }], "abc"), false);
});
