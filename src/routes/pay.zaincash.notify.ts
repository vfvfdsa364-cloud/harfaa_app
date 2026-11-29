import { createFileRoute } from "@tanstack/react-router";
import { acceptPaymentNotice } from "@/lib/zaincash.server";

export const Route = createFileRoute("/pay/zaincash/notify")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let token = "";
        try {
          const body = (await request.json()) as { webhook_token?: unknown };
          token = typeof body.webhook_token === "string" ? body.webhook_token.slice(0, 8000) : "";
        } catch {
          token = "";
        }
        if (!token) return Response.json({ success: false }, { status: 400 });
        const result = await acceptPaymentNotice(token);
        return Response.json({ success: result.ok }, { status: result.http });
      },
    },
  },
});
