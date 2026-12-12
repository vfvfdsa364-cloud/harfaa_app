import { createFileRoute } from "@tanstack/react-router";
import { requireOwner } from "@/lib/owner-guard.server";
import {
  readDecryptedPrivateFile,
  verifySignedVerificationToken,
} from "@/lib/resident-verification.server";

export const Route = createFileRoute("/api/owner/verification-file")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        let sql: Awaited<ReturnType<typeof requireOwner>>;
        try {
          sql = await requireOwner("resident-file");
        } catch {
          return Response.json({ error: "غير مصرح بالوصول." }, { status: 401, headers: { "cache-control": "no-store" } });
        }

        const url = new URL(request.url);
        const token = url.searchParams.get("token") ?? "";
        if (!token) {
          return Response.json({ error: "رمز الرابط المؤقت مفقود." }, { status: 400, headers: { "cache-control": "no-store" } });
        }

        try {
          const storagePath = await verifySignedVerificationToken(sql, token);
          const file = await readDecryptedPrivateFile(sql, storagePath);
          return new Response(new Uint8Array(file.bytes), {
            status: 200,
            headers: {
              "content-type": file.mimeType,
              "content-length": String(file.bytes.byteLength),
              "content-disposition": "inline",
              "cache-control": "no-store, no-cache, must-revalidate, private",
              pragma: "no-cache",
              "x-content-type-options": "nosniff",
              "cross-origin-resource-policy": "same-origin",
              "referrer-policy": "no-referrer",
              "x-robots-tag": "noindex, nofollow, noarchive",
            },
          });
        } catch (reason) {
          const message = reason instanceof Error ? reason.message : "تعذر فتح الوثيقة.";
          const expired = /انتهت صلاحية|غير صالح|توقيع/.test(message);
          return Response.json(
            { error: message },
            { status: expired ? 403 : 404, headers: { "cache-control": "no-store" } },
          );
        }
      },
    },
  },
});
