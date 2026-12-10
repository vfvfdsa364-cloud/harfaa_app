import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildNewOrderFx,
  buildStatusUpdateFx,
  emitOrderFx,
  onOrderFx,
  resetOrderFxDedupe,
  resolveOrderPhase,
  SUB_ORDER_STEPS,
  subOrderStepIndex,
  type OrderFxEvent,
} from "./order-fx.ts";

test("resolveOrderPhase and subOrderStepIndex map every sub-order lifecycle state accurately", () => {
  assert.equal(resolveOrderPhase("sent", undefined), "sent");
  assert.equal(resolveOrderPhase("accepted", "offer"), "offer");
  assert.equal(resolveOrderPhase("accepted", "go"), "go");
  assert.equal(resolveOrderPhase("accepted", "arrived"), "arrived");
  assert.equal(resolveOrderPhase("working", "work", Date.now()), "working");
  assert.equal(resolveOrderPhase("done", "work"), "done");
  assert.equal(resolveOrderPhase("cancelled"), "cancelled");

  assert.equal(SUB_ORDER_STEPS.length, 6);
  assert.equal(subOrderStepIndex("sent"), 0);
  assert.equal(subOrderStepIndex("accepted"), 1);
  assert.equal(subOrderStepIndex("go"), 2);
  assert.equal(subOrderStepIndex("arrived"), 3);
  assert.equal(subOrderStepIndex("working"), 4);
  assert.equal(subOrderStepIndex("done"), 5);
  assert.equal(subOrderStepIndex("cancelled"), -1);
});

test("buildNewOrderFx and buildStatusUpdateFx create distinct visual/audio descriptors for new orders and sub-order updates", () => {
  const newCaptain = buildNewOrderFx({
    orderId: "ord-1",
    tradeName: "كهرباء",
    customerName: "علي",
    isSubOrder: false,
    role: "captain",
  });
  assert.equal(newCaptain.kind, "new_order");
  assert.equal(newCaptain.tone, "gold");
  assert.equal(newCaptain.phase, "new");
  assert.equal(newCaptain.targetRoute, "/captain/jobs");

  const newSubCaptain = buildNewOrderFx({
    orderId: "ord-2",
    tradeName: "سباكة",
    customerName: "نور",
    isSubOrder: true,
    role: "captain",
  });
  assert.equal(newSubCaptain.kind, "new_sub_order");
  assert.equal(newSubCaptain.tone, "teal");
  assert.equal(newSubCaptain.isSubOrder, true);

  const subGo = buildStatusUpdateFx({
    orderId: "ord-2",
    status: "accepted",
    stage: "go",
    tradeName: "سباكة",
    actorName: "أبو حيدر",
    isSubOrder: true,
    role: "customer",
  });
  assert.ok(subGo);
  assert.equal(subGo.kind, "sub_status");
  assert.equal(subGo.phase, "go");
  assert.equal(subGo.tone, "teal");
  assert.equal(subGo.kicker, "تحديث حالة الطلب الفرعي");

  const subDone = buildStatusUpdateFx({
    orderId: "ord-2",
    status: "done",
    stage: "work",
    tradeName: "سباكة",
    isSubOrder: true,
    role: "customer",
  });
  assert.ok(subDone);
  assert.equal(subDone.phase, "done");
  assert.equal(subDone.tone, "emerald");

  const subCancelled = buildStatusUpdateFx({
    orderId: "ord-2",
    status: "cancelled",
    tradeName: "سباكة",
    isSubOrder: true,
    role: "customer",
  });
  assert.ok(subCancelled);
  assert.equal(subCancelled.tone, "crimson");
});

test("emitOrderFx notifies listeners once and deduplicates rapid duplicate updates", () => {
  resetOrderFxDedupe();
  const received: OrderFxEvent[] = [];
  const off = onOrderFx((event) => received.push(event));
  try {
    const fx = buildNewOrderFx({ orderId: "dup-1", tradeName: "حلاقة", role: "captain" });
    assert.equal(emitOrderFx(fx), true);
    assert.equal(emitOrderFx(fx), false);
    assert.equal(received.length, 1);
  } finally {
    off();
  }
});

test("distinctive audio and visual FX are wired across root, chime, styles, captain alarm, sub page, requests, and settings", () => {
  const chime = readFileSync("src/lib/chime.ts", "utf8");
  const css = readFileSync("src/styles.css", "utf8");
  const root = readFileSync("src/routes/__root.tsx", "utf8");
  const overlay = readFileSync("src/components/order-fx-overlay.tsx", "utf8");
  const alarm = readFileSync("src/components/captain-alarm.tsx", "utf8");
  const sub = readFileSync("src/routes/sub.tsx", "utf8");
  const requests = readFileSync("src/routes/requests.tsx", "utf8");
  const settings = readFileSync("src/routes/settings.tsx", "utf8");

  assert.match(chime, /export function playNewOrderFanfare/);
  assert.match(chime, /export function playSubOrderStatusSound/);
  assert.match(chime, /export function playPinLockTick/);

  assert.match(css, /@keyframes harfaa-fx-slide-in/);
  assert.match(css, /@keyframes harfaa-fx-edge-glow/);
  assert.match(css, /@keyframes harfaa-fx-ripple/);
  assert.match(css, /@keyframes harfaa-fx-eq/);
  assert.match(css, /@keyframes harfaa-fx-card-pop/);

  assert.match(root, /<OrderFxOverlay \/>/);
  assert.match(overlay, /playNewOrderFanfare/);
  assert.match(overlay, /playSubOrderStatusSound/);
  assert.match(overlay, /harfaa-fx-edge-glow/);
  assert.match(overlay, /FxWaveBars/);

  assert.match(alarm, /playNewOrderFanfare/);
  assert.match(alarm, /emitOrderFx/);
  assert.match(sub, /playPinLockTick/);
  assert.match(sub, /متابعة الطلبات الفرعية الحية/);
  assert.match(sub, /SUB_ORDER_STEPS/);
  assert.match(requests, /useHighlightedOrders/);
  assert.match(settings, /تجربة تنبيه طلب جديد/);
  assert.match(settings, /تجربة تحديث طلب فرعي/);
});
