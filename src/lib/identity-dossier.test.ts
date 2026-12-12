import assert from "node:assert/strict";
import test from "node:test";
import { codeShape, fileState, fingerprintsMatch, hideLooseNationalNumbers, hideNationalIds, nationalFingerprint, publicCode, publicIdentity, FILE_MS, WARN_MS } from "./identity-dossier.ts";

test("الرموز تتولد مرة وتبقى بنفس البذرة", () => {
  const captain = publicCode("CAP", "07801112233");
  const customer = publicCode("CUS", "07802223344");
  const order = publicCode("ORD", "job-1");
  assert.equal(captain, publicCode("CAP", "07801112233"));
  assert.equal(codeShape("CAP", captain), true);
  assert.equal(codeShape("CUS", customer), true);
  assert.equal(codeShape("ORD", order), true);
  assert.notEqual(captain, publicCode("CAP", "07801112233", 1));
  assert.equal(publicCode("CAP", "07801112233").startsWith("CAP-"), true);
});

test("صلاحية الملف ستة أشهر والتنبيه قبل أسبوعين", () => {
  const now = 1_000_000;
  assert.equal(fileState(0, now), "none");
  assert.equal(fileState(now + FILE_MS, now), "active");
  assert.equal(fileState(now + WARN_MS, now), "soon");
  assert.equal(fileState(now - 1, now), "expired");
});

test("الرد العام لا يحتوي الرقم الوطني", () => {
  const row = publicIdentity({ phone: "07801112233", role: "captain", publicCode: "CAP-ABCDEF", nationalId: "199205148723" });
  assert.equal("nationalId" in row, false);
  assert.equal(JSON.stringify(row).includes("199205148723"), false);
});

test("البصمة ترفض التعارض", () => {
  const id = "199205148723";
  const hash = nationalFingerprint(id);
  assert.equal(fingerprintsMatch(id, hash), true);
  assert.equal(fingerprintsMatch(id, nationalFingerprint("199205148724")), false);
});

test("النص العام لا يُظهر الرقم الوطني المخزّن", () => {
  const hidden = hideNationalIds("وصل الكابتن ورقمه 199205148723 للطلب", ["199205148723"]);
  assert.equal(hidden.includes("199205148723"), false);
  assert.equal(hideNationalIds("هاتف 07801112233", ["199205148723"]), "هاتف 07801112233");
  assert.equal(hideLooseNationalNumbers("الطلب 199205148723 والهاتف 07801112233").includes("199205148723"), false);
  assert.equal(hideLooseNationalNumbers("هاتف 07801112233").includes("07801112233"), true);
});
