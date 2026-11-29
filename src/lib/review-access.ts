import { createServerFn } from "@tanstack/react-start";

export const reviewReady = createServerFn({ method: "GET" }).handler(async () => {
  const { reviewSessionOpen } = await import("@/lib/review-access.server");
  return { open: reviewSessionOpen() };
});

export const unlockReview = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const password = String((input as { password?: string } | null)?.password ?? "");
    if (password.length < 1 || password.length > 128) throw new Error("رمز المراجعة غير صحيح.");
    return { password };
  })
  .handler(async ({ data }) => {
    const { unlockReviewSession } = await import("@/lib/review-access.server");
    return unlockReviewSession(data.password);
  });

export const openReview = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const role = (input as { role?: string } | null)?.role === "captain" ? ("captain" as const) : ("customer" as const);
    return { role };
  })
  .handler(async ({ data }) => {
    const { openReviewAccount } = await import("@/lib/review-access.server");
    return openReviewAccount(data.role);
  });
