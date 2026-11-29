import { createServerFn } from "@tanstack/react-start";

export const cardGatewayGate = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    if (input && typeof input === "object" && Object.keys(input as object).length > 0) throw new Error("طلب غير صالح");
    return {};
  })
  .handler(async () => {
    const { cardGatewayGate: gate } = await import("./cardpay.server");
    return gate();
  });
