import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { getCookie, getRequest, setCookie, setResponseStatus } from "@tanstack/react-start/server";
import { consumeRate, type RateBucket } from "@/lib/security";

const REVIEW_COOKIE = "harfaa-review";
const SESSION_MS = 2 * 60 * 60 * 1000;
const attempts = new Map<string, RateBucket>();

function reviewSecret() {
  return (process.env.REVIEW_PASSWORD ?? "").trim();
}

function sameSecret(given: string, expected: string) {
  if (!expected || !given) return false;
  const left = createHash("sha256").update(given).digest();
  const right = createHash("sha256").update(expected).digest();
  return timingSafeEqual(left, right);
}

function cookieOptions() {
  let secure = false;
  try {
    const request = getRequest();
    const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const proto = forwarded || new URL(request.url).protocol.replace(":", "");
    secure = proto === "https";
  } catch {
    secure = false;
  }
  const production = process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
  return { httpOnly: true, secure: production || secure, sameSite: "strict" as const, path: "/", maxAge: SESSION_MS / 1000 };
}

function signed(expires: number) {
  const body = `review.${expires}`;
  const mac = createHmac("sha256", reviewSecret()).update(body).digest("base64url");
  return `${expires}.${mac}`;
}

export function reviewSessionOpen() {
  const secret = reviewSecret();
  const token = getCookie(REVIEW_COOKIE) ?? "";
  if (!secret || !token.includes(".")) return false;
  const [expires, mac] = token.split(".");
  const stamp = Number(expires);
  if (!mac || !Number.isFinite(stamp) || stamp < Date.now()) return false;
  const expected = createHmac("sha256", secret).update(`review.${stamp}`).digest("base64url");
  const left = Buffer.from(mac);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function unlockReviewSession(password: string) {
  const request = getRequest();
  const ip = request?.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "0";
  if (!consumeRate(attempts, `review:${ip}`, 8, 10 * 60 * 1000, Date.now()).ok) {
    setResponseStatus(429);
    return { ok: false as const };
  }
  if (!consumeRate(attempts, "review:all", 30, 10 * 60 * 1000, Date.now()).ok) {
    setResponseStatus(429);
    return { ok: false as const };
  }
  const secret = reviewSecret();
  if (!sameSecret(password.trim(), secret)) {
    setResponseStatus(401);
    return { ok: false as const };
  }
  const expires = Date.now() + SESSION_MS;
  setCookie(REVIEW_COOKIE, signed(expires), cookieOptions());
  return { ok: true as const };
}

export function openReviewAccount(role: "customer" | "captain") {
  if (!reviewSessionOpen()) {
    setResponseStatus(401);
    return { ok: false as const };
  }
  const name = process.env.PLAY_REVIEW_NAME?.trim() ?? "";
  const phone = process.env.PLAY_REVIEW_PHONE?.trim() ?? "";
  if (!name || !/^07\d{9}$/.test(phone)) return { ok: false as const };
  return { ok: true as const, name, phone, role };
}
