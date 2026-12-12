import { createServerFn } from "@tanstack/react-start";
import { toIraqiPhone } from "@/lib/phone";
import type { HarfaaMemberRole } from "@/lib/harfaa-code.server";

export type { HarfaaMemberRole };

export function harfaaCodeRoleLabel(role: HarfaaMemberRole): string {
  return role === "captain"
    ? "رمز التعريف الخاص بالكابتن"
    : "رمز التعريف الخاص بالزبون";
}

export const readMyHarfaaCode = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; role?: string; deviceKey?: string };
    return {
      phone: toIraqiPhone(row.phone),
      role: (row.role === "captain" ? "captain" : "customer") as HarfaaMemberRole,
      deviceKey: String(row.deviceKey ?? "").slice(0, 128),
    };
  })
  .handler(async ({ data }) => {
    const { readMyHarfaaCodeServer } = await import("@/lib/harfaa-code.server");
    return readMyHarfaaCodeServer(data);
  });
