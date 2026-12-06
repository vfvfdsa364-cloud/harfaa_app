import assert from "node:assert/strict";
import test from "node:test";
import { profileFromPersist } from "./form-keep.ts";

test("persist payload keeps captain and customer without touching orders", () => {
  const raw = JSON.stringify({
    state: {
      phone: "07824283286",
      customerName: "زبون",
      cityId: "baghdad",
      registeredAt: 10,
      homeLabel: "",
      homePin: null,
      requests: [{ id: "job-1" }],
      captain: {
        name: "صفاء العطية التميمي",
        phone: "07811111111",
        tradeId: "diag",
        cityId: "baghdad",
        area: "",
        price: 25000,
        years: 5,
        bio: "",
        available: true,
        offer: 0,
        rating: 0,
        ratingCount: 0,
        photo: "x".repeat(90_000),
      },
    },
  });
  const packed = profileFromPersist(raw);
  assert.equal(packed.customer?.phone, "07824283286");
  assert.equal(packed.customer?.name, "زبون");
  assert.equal(packed.captain?.name, "صفاء العطية التميمي");
  assert.equal(packed.captain?.tradeId, "diag");
  assert.equal(packed.captain?.photo, "");
  assert.equal("requests" in (packed.captain ?? {}), false);
});

test("empty phone does not erase a saved profile", () => {
  const packed = profileFromPersist(JSON.stringify({ state: { phone: "", captain: null, requests: [{ id: "keep" }] } }));
  assert.equal(packed.captain, null);
  assert.equal(packed.customer, null);
});
