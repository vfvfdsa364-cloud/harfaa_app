import { createHash } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import { getSql } from "@/lib/db";
import { toIraqiPhone } from "@/lib/phone";
import { consumePersistentRate } from "@/lib/security-rate.server";
import {
  MAX_VERIFICATION_IMAGE_BYTES,
  storePrivateVerificationFile,
  type VerificationSlot,
} from "@/lib/resident-verification.server";

function validSlot(value: unknown): VerificationSlot | null {
  if (value === "passport" || value === "residency" || value === "selfie") return value;
  return null;
}

export const Route = createFileRoute("/api/verification-upload")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const contentType = request.headers.get("content-type") ?? "";
          if (!contentType.toLowerCase().includes("multipart/form-data")) {
            return Response.json({ error: "صيغة الطلب غير صالحة." }, { status: 400 });
          }
          const form = await request.formData();
          const phone = toIraqiPhone(form.get("phone"));
          if (!phone) {
            return Response.json({ error: "رقم الهاتف عراقي من 11 خانة ويبدأ بـ 07." }, { status: 400 });
          }
          const deviceKey = String(form.get("deviceKey") ?? "");
          if (!/^[A-Za-z0-9_-]{43,128}$/.test(deviceKey)) {
            return Response.json({ error: "تعذر تثبيت هذا الجهاز." }, { status: 400 });
          }
          const slot = validSlot(form.get("slot"));
          if (!slot) {
            return Response.json({ error: "نوع الوثيقة غير معروف." }, { status: 400 });
          }
          const file = form.get("file");
          if (!file || typeof file === "string") {
            return Response.json({ error: "اختر ملف الصورة أولاً." }, { status: 400 });
          }
          if (file.size <= 0 || file.size > MAX_VERIFICATION_IMAGE_BYTES) {
            return Response.json(
              { error: "حجم الصورة يتجاوز الحد المسموح (5MB كحد أقصى)." },
              { status: 400 },
            );
          }

          const sql = await getSql();
          const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "0";
          const ipHash = createHash("sha256").update(ip).digest("hex").slice(0, 16);
          const rate = await consumePersistentRate(sql, `res-upload:${phone}:${ipHash}`, 20, 10 * 60 * 1000);
          if (!rate.ok) {
            return Response.json(
              { error: "محاولات رفع كثيرة. انتظر ثم أعد المحاولة." },
              { status: 429, headers: { "retry-after": String(rate.retryAfter) } },
            );
          }

          const bytes = new Uint8Array(await file.arrayBuffer());
          const deviceHash = createHash("sha256").update(deviceKey).digest("hex");
          const stored = await storePrivateVerificationFile(sql, {
            phone,
            deviceHash,
            slot,
            bytes,
            declaredMime: file.type,
          });

          return Response.json(
            {
              ok: true,
              slot,
              storagePath: stored.storagePath,
              mimeType: stored.mimeType,
              byteSize: stored.byteSize,
            },
            { status: 200, headers: { "cache-control": "no-store" } },
          );
        } catch (reason) {
          const message = reason instanceof Error ? reason.message : "تعذر رفع الوثيقة.";
          return Response.json({ error: message }, { status: 400, headers: { "cache-control": "no-store" } });
        }
      },
    },
  },
});
