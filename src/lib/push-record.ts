import { createHash } from "node:crypto";

export type PushState = "attempted" | "accepted" | "no-subscription" | "failed";

export const PUSH_MAX_ATTEMPTS = 3;
export const CLAIM_LEASE_MS = 60_000;

export function pushRecord(state: Exclude<PushState, "attempted">, detail = "") {
  if (state === "accepted") return { ok: true, pushState: "accepted" as const, fail: "" };
  const fail = detail || state;
  return { ok: false, pushState: state, fail };
}

export function subscriptionFingerprint(endpoints: string[]) {
  const clean = [...new Set(endpoints.map((item) => item.trim()).filter(Boolean))].sort();
  if (!clean.length) return "";
  return createHash("sha256").update(clean.join("\n")).digest("hex").slice(0, 32);
}

export type PushAction =
  | { kind: "wait" }
  | { kind: "stop" }
  | { kind: "expire-claim" }
  | { kind: "claim"; attempt: number };

export function nextPushAction(input: {
  state: PushState | null;
  attempt: number;
  ageMs: number;
  storedFingerprint: string;
  currentFingerprint: string;
}): PushAction {
  if (!input.state) return { kind: "claim", attempt: 1 };
  if (input.state === "attempted") {
    if (input.ageMs < CLAIM_LEASE_MS) return { kind: "wait" };
    return { kind: "expire-claim" };
  }
  if (input.state === "accepted" || input.attempt >= PUSH_MAX_ATTEMPTS) return { kind: "stop" };
  if (input.state === "no-subscription") {
    if (!input.currentFingerprint || input.currentFingerprint === input.storedFingerprint) return { kind: "stop" };
    return { kind: "claim", attempt: input.attempt + 1 };
  }
  const wait = input.attempt <= 1 ? 30_000 : 120_000;
  if (input.ageMs < wait) return { kind: "wait" };
  return { kind: "claim", attempt: input.attempt + 1 };
}
