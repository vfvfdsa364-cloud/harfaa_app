import { createServerFn } from "@tanstack/react-start";
import { isSafeDocumentDataUrl, isSafeImageDataUrl, isSafePdfDataUrl } from "@/lib/security";

export const saveVehiclePaper = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as {
      phone?: string;
      tradeId?: string;
      kind?: string;
      model?: string;
      color?: string;
      plate?: string;
      chassis?: string;
      holder?: string;
      docName?: string;
      docData?: string;
      portrait?: string;
      pdf?: string;
      summary?: string;
    };
    const phone = String(row.phone ?? "").replace(/\s/g, "");
    if (!/^07\d{9}$/.test(phone)) throw new Error("رقم الكابتن غير صالح.");
    const kind = String(row.kind ?? "").trim().slice(0, 40);
    const model = String(row.model ?? "").trim().slice(0, 40);
    const color = String(row.color ?? "").trim().slice(0, 24);
    const plate = String(row.plate ?? "").trim().slice(0, 20);
    const chassis = String(row.chassis ?? "").replace(/\s/g, "").toUpperCase().slice(0, 20);
    const holder = row.holder === "driver" ? "driver" : row.holder === "owner" ? "owner" : "";
    const docName = String(row.docName ?? "").trim().slice(0, 80);
    const docData = String(row.docData ?? "");
    const portrait = String(row.portrait ?? "");
    const pdf = String(row.pdf ?? "");
    const summary = String(row.summary ?? "").trim().slice(0, 800);
    const vehicle = Boolean(kind || model || plate || chassis);
    if (vehicle && (!kind || !model || !color || !plate || !holder)) throw new Error("أكمل بيانات المركبة.");
    if (vehicle && !/^[A-Z0-9]{6,20}$/.test(chassis)) throw new Error("رقم الشاصي من 6 إلى 20 حرفاً أو رقماً.");
    if (vehicle && (!docName || !isSafeDocumentDataUrl(docData))) throw new Error("ارفع المستند أو العقد بصيغة صورة أو PDF.");
    if (!isSafeImageDataUrl(portrait)) throw new Error("أرفق صورة شخصية واضحة.");
    if (!isSafePdfDataUrl(pdf)) throw new Error("تعذر إنشاء ملف PDF.");
    if (docData.length > 450_000 || portrait.length > 180_000 || pdf.length > 550_000) {
      throw new Error("الملف كبير. استخدم صورة أوضح وأصغر.");
    }
    const deviceKey = String((row as { deviceKey?: string }).deviceKey ?? "");
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(deviceKey)) throw new Error("تعذر تثبيت هذا الجهاز.");
    return { phone, tradeId: String(row.tradeId ?? "").slice(0, 40), kind, model, color, plate, chassis, holder, docName, docData, portrait, pdf, summary, deviceKey };
  })
  .handler(async ({ data }) => {
    const { requireActor } = await import("@/lib/access.server");
    const actor = await requireActor(data.deviceKey, data.phone);
    if (actor.role !== "captain" && actor.role !== "owner") throw new Error("هذه العملية للكابتن فقط.");
    const { getSql } = await import("@/lib/db");
    const { ADMIN_PHONE } = await import("@/lib/admin-phone.server");
    const sql = await getSql();
    const updatedAt = Date.now();
    await sql`alter table captain_files add column if not exists approved_at bigint`.catch(() => undefined);
    await sql`alter table captain_files add column if not exists rejected_at bigint`.catch(() => undefined);
    if (data.kind) {
      await sql`
        insert into vehicle_papers (phone, trade_id, kind, model, color, plate, holder, doc_name, doc_data, chassis, updated_at)
        values (
          ${data.phone}, ${data.tradeId}, ${data.kind}, ${data.model}, ${data.color}, ${data.plate},
          ${data.holder}, ${data.docName}, ${data.docData}, ${data.chassis}, ${updatedAt}
        )
        on conflict (phone) do update set
          trade_id = excluded.trade_id,
          kind = excluded.kind,
          model = excluded.model,
          color = excluded.color,
          plate = excluded.plate,
          holder = excluded.holder,
          doc_name = excluded.doc_name,
          doc_data = excluded.doc_data,
          chassis = excluded.chassis,
          updated_at = excluded.updated_at
      `;
    }
    await sql`
      insert into captain_files (phone, trade_id, admin_phone, summary, portrait, pdf_data, chassis, updated_at, approved_at)
      values (
        ${data.phone}, ${data.tradeId}, ${ADMIN_PHONE}, ${data.summary}, ${data.portrait}, ${data.pdf}, ${data.chassis}, ${updatedAt}, ${null}
      )
      on conflict (phone) do update set
        trade_id = excluded.trade_id,
        admin_phone = excluded.admin_phone,
        summary = excluded.summary,
        portrait = excluded.portrait,
        pdf_data = excluded.pdf_data,
        chassis = excluded.chassis,
        updated_at = excluded.updated_at,
        approved_at = null,
        rejected_at = null
    `;
    return { ok: true as const };
  });
