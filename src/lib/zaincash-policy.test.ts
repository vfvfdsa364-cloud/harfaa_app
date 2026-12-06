import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  decideSettlement,
  gatewayLanguage,
  isGatewayRedirect,
  officialGatewayHost,
  parseConfirm,
  parseOrderId,
  publicMessage,
  readInquiry,
  rejectClientMoney,
  shouldReuse,
  tokenFresh,
  webhookClaims,
} from "./zaincash-policy.ts";

const pendingFixture = {
  status: "PENDING",
  transactionDetails: {
    transactionId: "2fc149dd-51e8-45a4-9596-09182b6b4250",
    externalReferenceId: "39fd771f-ab91-4200-9a4e-1bac0cde42ce",
    orderId: "pay-fixture",
    amount: { currency: "IQD", value: 1000 },
  },
};

test("client amount and identity fields are refused", () => {
  assert.throws(() => parseOrderId({ orderId: "pay-fixture", amount: 1 }), /السيرفر/);
  assert.throws(() => rejectClientMoney({ currency: "IQD" }), /السيرفر/);
  assert.throws(() => parseConfirm({ token: "a", client_secret: "x" }), /السيرفر/);
  assert.throws(() => parseOrderId({}), /طلب غير صالح/);
});

test("UAT language codes are lowercase even when the doc table says Ar", () => {
  assert.equal(gatewayLanguage("Ar"), "ar");
  assert.equal(gatewayLanguage("En"), "en");
  assert.equal(gatewayLanguage("Ku"), "ku");
  assert.equal(gatewayLanguage("nope"), "ar");
});

test("inquiry and settlement stay on the stored amount and owner", () => {
  const inquiry = readInquiry(pendingFixture);
  assert.equal(inquiry.amount, 1000);
  assert.equal(inquiry.orderId, "pay-fixture");
  assert.equal(shouldReuse("PENDING"), true);
  assert.equal(shouldReuse("FAILED"), false);
  assert.equal(
    decideSettlement({
      inquiryStatus: "SUCCESS",
      inquiryAmount: 1000,
      storedAmount: 1000,
      storedUserId: "07800000000",
      actorUserId: "07800000000",
    }),
    "SUCCESS",
  );
  assert.equal(
    decideSettlement({
      inquiryStatus: "SUCCESS",
      inquiryAmount: 1000,
      storedAmount: 5000,
      storedUserId: "07800000000",
      actorUserId: "07800000000",
    }),
    "REVIEW",
  );
  assert.equal(publicMessage("SUCCESS"), "تم الدفع بنجاح");
  assert.equal(isGatewayRedirect("https://pg.zaincash.iq/pay"), true);
  assert.equal(isGatewayRedirect("https://example.com/pay"), false);
  assert.equal(tokenFresh(Date.now() + 120_000, Date.now()), true);
});

test("webhook reads the nested production payload", () => {
  const claims = webhookClaims({
    eventId: "812691e6-b433-4ffc-888c-d11e21c14994",
    eventType: "STATUS_CHANGED",
    data: {
      transactionId: "6fc49988-c618-4ee4-880b-d5a169693296",
      orderId: "wltabc",
      currentStatus: "SUCCESS",
      amount: { currency: "IQD", value: 10000, feeValue: 0 },
    },
  });
  assert.equal(claims.eventId, "812691e6-b433-4ffc-888c-d11e21c14994");
  assert.equal(claims.transactionId, "6fc49988-c618-4ee4-880b-d5a169693296");
  assert.equal(claims.orderId, "wltabc");
  assert.equal(claims.status, "SUCCESS");
  assert.equal(claims.amount, 10000);
});

test("gateway stays on the official ZainCash host", () => {
  assert.equal(officialGatewayHost("https://pg-api.zaincash.iq"), true);
  assert.equal(officialGatewayHost("https://evil.example/pg-api.zaincash.iq"), false);
  assert.equal(officialGatewayHost("http://pg-api.zaincash.iq"), false);
  assert.equal(officialGatewayHost("https://merchant.example"), false);
});
test("secrets stay in the server config", () => {
  const server = readFileSync(new URL("./zaincash.server.ts", import.meta.url), "utf8");
  assert.match(server, /envValue\("ZAINCASH_CLIENT_ID"\)/);
  assert.match(server, /envValue\("ZAINCASH_CLIENT_SECRET"\)/);
  assert.match(server, /asked && asked !== phone/);
});
