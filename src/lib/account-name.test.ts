import assert from "node:assert/strict";
import test from "node:test";
import { accountNameClash } from "./account-name.ts";

test("a live phone keeps one name", () => {
  assert.equal(accountNameClash({ given: "صفاء التميمي", prior: "صفاء التميمي", live: true, revise: false }), "same");
  assert.equal(accountNameClash({ given: "اسم آخر", prior: "صفاء التميمي", live: true, revise: false }), "clash");
  assert.equal(accountNameClash({ given: "اسم آخر", prior: "صفاء التميمي", live: true, revise: true }), "ok");
  assert.equal(accountNameClash({ given: "زبون جديد", prior: "", live: false, revise: false }), "ok");
});
