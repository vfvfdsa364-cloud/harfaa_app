import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateCaptainIdentityForm,
  maskNationalId,
  normalizeDigits,
  validateExplicitFullName,
  validateIraqiNationalId,
} from "./captain-identity.ts";

test("auto-approves complete and explicit captain identity form", () => {
  const res = evaluateCaptainIdentityForm({
    fullName: "علي حسن كريم",
    nationalId: "199205148723",
    tradeId: "electrician",
    cityId: "baghdad",
    address: "الكرادة الشرقية قرب ساحة كهرمانة",
    age: 34,
  });
  assert.equal(res.status, "AUTO_APPROVED");
  assert.deepEqual(res.issues, []);
  assert.equal(res.cleanFullName, "علي حسن كريم");
  assert.equal(res.cleanNationalId, "199205148723");
});

test("normalizes Arabic-Indic digits in National ID", () => {
  assert.equal(normalizeDigits("١٩٩٢٠٥١٤٨٧٢٣"), "199205148723");
  const check = validateIraqiNationalId("١٩٩٢٠٥١٤٨٧٢٣");
  assert.equal(check.ok, true);
  assert.equal(check.clean, "199205148723");
});

test("sends form to NEEDS_REVIEW when name is short, fake, or national ID is defective", () => {
  const shortName = evaluateCaptainIdentityForm({
    fullName: "علي حسن",
    nationalId: "199205148723",
    tradeId: "electrician",
    cityId: "baghdad",
    address: "المنصور",
    age: 28,
  });
  assert.equal(shortName.status, "NEEDS_REVIEW");
  assert.ok(shortName.issues.some((i) => i.includes("ثلاثياً")));

  const fakeId = evaluateCaptainIdentityForm({
    fullName: "علي حسن كريم",
    nationalId: "111111111111",
    tradeId: "electrician",
    cityId: "baghdad",
    address: "المنصور",
    age: 28,
  });
  assert.equal(fakeId.status, "NEEDS_REVIEW");
  assert.ok(fakeId.issues.some((i) => i.includes("تكرار")));

  const missingFields = evaluateCaptainIdentityForm({
    fullName: "كابتن حرفة تجريبي",
    nationalId: "12345",
    tradeId: "",
    cityId: "",
    address: "",
    age: 15,
  });
  assert.equal(missingFields.status, "NEEDS_REVIEW");
  assert.ok(missingFields.issues.length >= 5);
});

test("sends duplicate National ID to manual review", () => {
  const dup = evaluateCaptainIdentityForm({
    fullName: "علي حسن كريم",
    nationalId: "199205148723",
    tradeId: "plumber",
    cityId: "basra",
    address: "العشار",
    age: 30,
    duplicateNationalId: true,
  });
  assert.equal(dup.status, "NEEDS_REVIEW");
  assert.ok(dup.issues.some((i) => i.includes("مسجّل مسبقاً")));
});

test("masks National ID safely for display", () => {
  assert.equal(maskNationalId("199205148723"), "199••••••723");
  assert.equal(validateExplicitFullName("علي علي علي").ok, false);
});
