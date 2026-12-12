import { DISPUTE_STATUS_META, type DisputeCaseView } from "@/lib/harfaa-dispute-guard";
import { iqd } from "@/lib/format";
import { cityName, num, tradeName, when } from "@/components/owner-desk";

export type DisputeExportPayload = {
  stats: {
    total: number;
    newCount: number;
    underReviewCount: number;
    awaitingCustomerCount: number;
    awaitingCaptainCount: number;
    awaitingSettlementCount: number;
    resolvedCount: number;
    appealedCount: number;
    totalCaptainComp: number;
    totalCustomerRefunds: number;
  };
  cases: DisputeCaseView[];
  decisionsHistory: {
    id: string;
    disputeId: string;
    caseNumber: string;
    decisionType: string;
    decidedBy: string;
    reasoning: string;
    captainDue: number;
    customerRefund: number;
    harfaaCommission: number;
    executionMode: string;
    createdAt: number;
  }[];
  auditTrail: {
    id: string;
    disputeId: string;
    caseNumber: string;
    actorRole: string;
    action: string;
    details: string;
    createdAt: number;
  }[];
  policy: {
    blockOrderClosureOnOpenDispute: boolean;
    allowDuplicateOnlyAfterClosed: boolean;
    requireEvidenceForCompensation: boolean;
    autoEscalateHours: number;
    requireOwnerApprovalForPayout: boolean;
    updatedAt: number;
  };
};

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR) and wraps
 * cells safely in RFC-4180 quotes for Excel / CSV UTF-8 compatibility.
 */
export function sanitizeSpreadsheetCell(raw: unknown): string {
  const str = String(raw ?? "").replace(/\r?\n/g, " ").trim();
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function statusArabicLabel(status: string): string {
  return DISPUTE_STATUS_META[status as keyof typeof DISPUTE_STATUS_META]?.label ?? status;
}

export function formatReportStamp(ts = Date.now()): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function buildDisputeExcelCsv(
  data: DisputeExportPayload,
  generatedAt = Date.now(),
): string {
  const lines: string[] = [];
  const row = (cells: unknown[]) => lines.push(cells.map(sanitizeSpreadsheetCell).join(","));

  row(["تقرير مركز حماية الحقوق والنزاعات — منصة حرفة (HARFAA_DISPUTE_GUARD)"]);
  row(["تاريخ التصدير", when(generatedAt), "عدد القضايا", data.cases.length]);
  lines.push("");

  // Section 1: Statistics Summary
  row(["١. ملخص إحصائيات النزاعات"]);
  row(["المؤشر", "القيمة"]);
  row(["إجمالي النزاعات", data.stats.total]);
  row(["النزاعات الجديدة", data.stats.newCount]);
  row(["قيد المراجعة والاعتراض", data.stats.underReviewCount]);
  row(["بانتظار رد الزبون", data.stats.awaitingCustomerCount]);
  row(["بانتظار رد الكابتن", data.stats.awaitingCaptainCount]);
  row(["بانتظار التسوية الودية", data.stats.awaitingSettlementCount]);
  row(["النزاعات المحسومة", data.stats.resolvedCount]);
  row(["القضايا المستأنفة", data.stats.appealedCount]);
  row(["إجمالي تعويضات الكباتن المعتمدة (د.ع)", data.stats.totalCaptainComp]);
  row(["إجمالي استردادات الزبائن المعتمدة (د.ع)", data.stats.totalCustomerRefunds]);
  lines.push("");

  // Section 2: All Dispute Cases
  row(["٢. سجل النزاعات الشامل"]);
  row([
    "رقم القضية",
    "معرّف الطلب",
    "الحالة",
    "مقدم النزاع",
    "السبب",
    "ملخص القضية",
    "هاتف الزبون",
    "هاتف الكابتن",
    "الحرفة",
    "المحافظة",
    "الدفع الإلكتروني",
    "المبلغ المتفق عليه",
    "رسوم الحضور",
    "المواد المصرح بها",
    "العمل المنجز",
    "خصم العيب",
    "مستحق الكابتن النهائي",
    "استرداد الزبون النهائي",
    "عمولة حرفة النهائية",
    "عدد الأدلة",
    "عدد الاعتراضات",
    "تاريخ الفتح",
    "آخر تحديث",
    "ملاحظة الإدارة",
  ]);

  for (const c of data.cases) {
    row([
      c.caseNumber,
      c.orderId,
      statusArabicLabel(c.status),
      c.openedBy === "captain" ? "الكابتن" : "الزبون",
      c.reasonLabel,
      c.summary,
      c.customerPhone,
      c.captainPhone || "غير معين",
      tradeName(c.tradeId) || c.tradeId,
      cityName(c.cityId) || c.cityId,
      c.paidOnline ? "نعم" : "لا (نقدي)",
      c.agreedQuote,
      c.attendanceFee,
      c.approvedMaterialsCost,
      c.completedWorkValue,
      c.provenDefectValue,
      c.finalCaptainAmount,
      c.finalCustomerRefund,
      c.finalCommissionAmount,
      c.evidence.length,
      c.appeals.length,
      when(c.createdAt),
      when(c.updatedAt),
      c.adminNote,
    ]);
  }
  lines.push("");

  // Section 3: Decisions History
  row(["٣. سجل القرارات الإدارية والتسويات"]);
  row([
    "رقم القضية",
    "نوع القرار",
    "صادر عن",
    "التسبيب",
    "مستحق الكابتن",
    "رد للزبون",
    "عمولة حرفة",
    "آلية التنفيذ",
    "التاريخ",
  ]);
  for (const d of data.decisionsHistory) {
    row([
      d.caseNumber,
      d.decisionType,
      d.decidedBy,
      d.reasoning,
      d.captainDue,
      d.customerRefund,
      d.harfaaCommission,
      d.executionMode,
      when(d.createdAt),
    ]);
  }
  lines.push("");

  // Section 4: Policy Settings
  row(["٤. إعدادات سياسة حماية الحقوق"]);
  row(["منع إغلاق الطلب عند وجود نزاع مفتوح", data.policy.blockOrderClosureOnOpenDispute ? "مفعّل" : "معطّل"]);
  row(["منع تكرار النزاع إلا بعد الإغلاق", data.policy.allowDuplicateOnlyAfterClosed ? "مفعّل" : "معطّل"]);
  row(["اشتراط دليل للتعويض/الخصم", data.policy.requireEvidenceForCompensation ? "مفعّل" : "معطّل"]);
  row(["منع الصرف التلقائي دون موافقة المالك", data.policy.requireOwnerApprovalForPayout ? "مفعّل" : "معطّل"]);
  row(["مهلة التصعيد التلقائي (ساعات)", data.policy.autoEscalateHours]);

  // Prepend UTF-8 BOM so Microsoft Excel parses Arabic script cleanly
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadDisputeExcel(
  data: DisputeExportPayload,
  generatedAt = Date.now(),
): string {
  const csv = buildDisputeExcelCsv(data, generatedAt);
  const fileName = `harfaa-disputes-report-${formatReportStamp(generatedAt)}.csv`;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return fileName;
}

export type PdfJpegPage = {
  jpegBytes: Uint8Array;
  width: number;
  height: number;
};

/**
 * Pure multi-page PDF-1.3 builder wrapping high-DPI JPEG-rendered A4 pages.
 * Ensures RTL Arabic typography rendered by Canvas shapes cleanly on every PDF reader.
 */
export function imagesToMultiPagePdf(pages: PdfJpegPage[]): Uint8Array {
  if (pages.length === 0) {
    throw new Error("لا توجد صفحات لتوليد ملف PDF.");
  }
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let cursor = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    cursor += bytes.length;
  };
  const pushText = (text: string) => pushBytes(encoder.encode(text));

  pushText("%PDF-1.3\n");

  // Object 1: Catalog, Object 2: Pages
  // Each page uses 3 objects: Page (3 + i*3), Contents (4 + i*3), Image XObject (5 + i*3)
  const pageCount = pages.length;
  const pageObjIds = pages.map((_, idx) => 3 + idx * 3);
  const totalObjects = 2 + pageCount * 3;

  // Obj 1: Catalog
  offsets.push(cursor);
  pushText("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  // Obj 2: Pages
  offsets.push(cursor);
  pushText(`2 0 obj\n<< /Type /Pages /Count ${pageCount} /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] >>\nendobj\n`);

  const a4WidthPt = 595;
  const a4HeightPt = 842;

  pages.forEach((page, idx) => {
    const pageId = 3 + idx * 3;
    const contentId = pageId + 1;
    const imageId = pageId + 2;
    const imgName = `/Im${idx}`;
    const drawHeight = Math.min(a4HeightPt, Math.round((page.height / Math.max(1, page.width)) * a4WidthPt));
    const yOffset = a4HeightPt - drawHeight;
    const stream = `q\n${a4WidthPt} 0 0 ${drawHeight} 0 ${yOffset} cm\n${imgName} Do\nQ\n`;

    // Page object
    offsets.push(cursor);
    pushText(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${a4WidthPt} ${a4HeightPt}] /Contents ${contentId} 0 R /Resources << /XObject << ${imgName} ${imageId} 0 R >> >> >>\nendobj\n`,
    );

    // Content stream object
    offsets.push(cursor);
    pushText(
      `${contentId} 0 obj\n<< /Length ${encoder.encode(stream).length} >>\nstream\n${stream}endstream\nendobj\n`,
    );

    // Image XObject
    offsets.push(cursor);
    pushText(
      `${imageId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpegBytes.length} >>\nstream\n`,
    );
    pushBytes(page.jpegBytes);
    pushText("\nendstream\nendobj\n");
  });

  const xrefStart = cursor;
  pushText(`xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`);
  for (const offset of offsets) {
    pushText(`${String(offset).padStart(10, "0")} 00000 n \n`);
  }
  pushText(`trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`);

  const out = new Uint8Array(cursor);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2,
): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [""];
  const words = clean.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (lines.length < maxLines && current) lines.push(current);
  if (lines.length === maxLines && words.length > 0) {
    const last = lines[maxLines - 1] ?? "";
    if (ctx.measureText(last).width > maxWidth) {
      lines[maxLines - 1] = `${last.slice(0, Math.max(4, last.length - 3))}…`;
    }
  }
  return lines;
}

function canvasToJpegBytes(canvas: HTMLCanvasElement): PdfJpegPage {
  const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
  const raw = dataUrl.split(",")[1] ?? "";
  const binary = atob(raw);
  const jpegBytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    jpegBytes[i] = binary.charCodeAt(i);
  }
  return { jpegBytes, width: canvas.width, height: canvas.height };
}

function createA4Canvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = 1240;
  canvas.height = 1754;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("تعذر تهيئة محرك رسم التقرير.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.direction = "rtl";
  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  return { canvas, ctx };
}

export function renderDisputePdfBytes(
  data: DisputeExportPayload,
  generatedAt = Date.now(),
): Uint8Array {
  const pages: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }[] = [];
  const margin = 56;
  const contentW = 1240 - margin * 2;
  const pageBottom = 1660;
  const fontFamily = '"IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif';

  let cur = createA4Canvas();
  pages.push(cur);
  let y = 48;

  const drawHeader = (ctx: CanvasRenderingContext2D, isFirst: boolean) => {
    ctx.fillStyle = "#10233d";
    ctx.fillRect(margin, 40, contentW, isFirst ? 106 : 64);
    ctx.fillStyle = "#f0c014";
    ctx.fillRect(margin, isFirst ? 142 : 100, contentW, 4);

    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${isFirst ? 28 : 20}px ${fontFamily}`;
    ctx.textAlign = "right";
    ctx.fillText("حرفة — مركز حماية الحقوق والنزاعات (تقرير شامل)", 1240 - margin - 24, 56);

    if (isFirst) {
      ctx.fillStyle = "#dbe4f0";
      ctx.font = `500 17px ${fontFamily}`;
      ctx.fillText(
        `HARFAA_DISPUTE_GUARD · تاريخ الإصدار: ${when(generatedAt)} · إجمالي القضايا: ${num(data.cases.length)}`,
        1240 - margin - 24,
        102,
      );
    }
  };

  const nextPage = () => {
    cur = createA4Canvas();
    pages.push(cur);
    drawHeader(cur.ctx, false);
    y = 124;
  };

  const ensureSpace = (needed: number) => {
    if (y + needed > pageBottom) nextPage();
  };

  drawHeader(cur.ctx, true);
  y = 168;

  // KPI Summary Grid (2 rows x 4 cols)
  const kpis = [
    { label: "إجمالي النزاعات", val: num(data.stats.total), bg: "#f4f6f9", fg: "#10233d" },
    { label: "النزاعات الجديدة", val: num(data.stats.newCount), bg: "#fff8e7", fg: "#8a5a00" },
    { label: "قيد المراجعة/الاعتراض", val: num(data.stats.underReviewCount), bg: "#eef6ff", fg: "#123a66" },
    { label: "النزاعات المحسومة", val: num(data.stats.resolvedCount), bg: "#e8f7ee", fg: "#146c36" },
    { label: "بانتظار رد الزبون", val: num(data.stats.awaitingCustomerCount), bg: "#f4f6f9", fg: "#1c1712" },
    { label: "بانتظار رد الكابتن", val: num(data.stats.awaitingCaptainCount), bg: "#f4f6f9", fg: "#1c1712" },
    { label: "تعويضات الكباتن", val: iqd(data.stats.totalCaptainComp), bg: "#f4f6f9", fg: "#10233d" },
    { label: "استردادات الزبائن", val: iqd(data.stats.totalCustomerRefunds), bg: "#f4f6f9", fg: "#10233d" },
  ];

  const cardGap = 14;
  const cardW = (contentW - cardGap * 3) / 4;
  const cardH = 74;
  kpis.forEach((k, idx) => {
    const col = idx % 4;
    const rowIdx = Math.floor(idx / 4);
    const rx = 1240 - margin - (col + 1) * cardW - col * cardGap;
    const ry = y + rowIdx * (cardH + 12);
    cur.ctx.fillStyle = k.bg;
    cur.ctx.fillRect(rx, ry, cardW, cardH);
    cur.ctx.strokeStyle = "#d9dee6";
    cur.ctx.lineWidth = 1;
    cur.ctx.strokeRect(rx, ry, cardW, cardH);

    cur.ctx.fillStyle = "#5c6470";
    cur.ctx.font = `600 14px ${fontFamily}`;
    cur.ctx.textAlign = "right";
    cur.ctx.fillText(k.label, rx + cardW - 14, ry + 12);

    cur.ctx.fillStyle = k.fg;
    cur.ctx.font = `700 20px ${fontFamily}`;
    cur.ctx.fillText(k.val, rx + cardW - 14, ry + 38);
  });
  y += cardH * 2 + 34;

  // Section 2: Cases Table
  cur.ctx.fillStyle = "#10233d";
  cur.ctx.font = `700 21px ${fontFamily}`;
  cur.ctx.fillText(`سجل القضايا والنزاعات (${num(data.cases.length)})`, 1240 - margin, y);
  y += 34;

  const drawTableHeader = (ctx: CanvasRenderingContext2D, topY: number) => {
    ctx.fillStyle = "#10233d";
    ctx.fillRect(margin, topY, contentW, 38);
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 14px ${fontFamily}`;
    ctx.textAlign = "right";
    ctx.fillText("رقم القضية والطلب", 1240 - margin - 12, topY + 10);
    ctx.fillText("الأطراف والحرفة", 1240 - margin - 230, topY + 10);
    ctx.fillText("السبب والحالة", 1240 - margin - 500, topY + 10);
    ctx.fillText("المبالغ والتسوية النهائية", 1240 - margin - 820, topY + 10);
  };

  if (data.cases.length === 0) {
    cur.ctx.fillStyle = "#f7f4ee";
    cur.ctx.fillRect(margin, y, contentW, 56);
    cur.ctx.fillStyle = "#5c6470";
    cur.ctx.font = `600 16px ${fontFamily}`;
    cur.ctx.fillText("لا توجد نزاعات مسجلة حتى الآن.", 1240 - margin - 16, y + 18);
    y += 72;
  } else {
    drawTableHeader(cur.ctx, y);
    y += 40;
    data.cases.forEach((c, idx) => {
      const rowH = 74;
      if (y + rowH > pageBottom) {
        nextPage();
        drawTableHeader(cur.ctx, y);
        y += 40;
      }
      cur.ctx.fillStyle = idx % 2 === 0 ? "#ffffff" : "#f8fafc";
      cur.ctx.fillRect(margin, y, contentW, rowH);
      cur.ctx.strokeStyle = "#e2e8f0";
      cur.ctx.strokeRect(margin, y, contentW, rowH);

      cur.ctx.fillStyle = "#10233d";
      cur.ctx.font = `700 14px ${fontFamily}`;
      cur.ctx.fillText(c.caseNumber, 1240 - margin - 12, y + 10);
      cur.ctx.fillStyle = "#5c6470";
      cur.ctx.font = `500 13px ${fontFamily}`;
      cur.ctx.fillText(`الطلب: ${c.orderId}`, 1240 - margin - 12, y + 32);
      cur.ctx.fillText(when(c.createdAt), 1240 - margin - 12, y + 51);

      cur.ctx.fillStyle = "#1c1712";
      cur.ctx.font = `600 14px ${fontFamily}`;
      cur.ctx.fillText(`الزبون: ${c.customerPhone}`, 1240 - margin - 230, y + 10);
      cur.ctx.fillText(`الكابتن: ${c.captainPhone || "غير معين"}`, 1240 - margin - 230, y + 31);
      cur.ctx.fillStyle = "#5c6470";
      cur.ctx.font = `500 13px ${fontFamily}`;
      cur.ctx.fillText(`${tradeName(c.tradeId) || c.tradeId} · ${cityName(c.cityId) || c.cityId}`, 1240 - margin - 230, y + 51);

      cur.ctx.fillStyle = "#10233d";
      cur.ctx.font = `700 14px ${fontFamily}`;
      cur.ctx.fillText(statusArabicLabel(c.status), 1240 - margin - 500, y + 10);
      cur.ctx.fillStyle = "#1c1712";
      cur.ctx.font = `500 13px ${fontFamily}`;
      const reasonLines = wrapTextLines(cur.ctx, c.reasonLabel, 290, 2);
      cur.ctx.fillText(reasonLines[0] ?? "", 1240 - margin - 500, y + 31);
      if (reasonLines[1]) cur.ctx.fillText(reasonLines[1], 1240 - margin - 500, y + 50);

      cur.ctx.fillStyle = "#1c1712";
      cur.ctx.font = `600 13px ${fontFamily}`;
      cur.ctx.fillText(`الاتفاق: ${iqd(c.agreedQuote)} (${c.paidOnline ? "إلكتروني" : "نقدي"})`, 1240 - margin - 820, y + 10);
      cur.ctx.fillText(`كابتن: ${iqd(c.finalCaptainAmount)} · رد: ${iqd(c.finalCustomerRefund)}`, 1240 - margin - 820, y + 31);
      cur.ctx.fillStyle = "#5c6470";
      cur.ctx.fillText(`عمولة: ${iqd(c.finalCommissionAmount)} · أدلة: ${num(c.evidence.length)}`, 1240 - margin - 820, y + 51);

      y += rowH;
    });
    y += 26;
  }

  // Section 3: Decisions History
  if (data.decisionsHistory.length > 0) {
    ensureSpace(90);
    cur.ctx.fillStyle = "#10233d";
    cur.ctx.font = `700 20px ${fontFamily}`;
    cur.ctx.fillText(`سجل القرارات الإدارية والتسويات (${num(data.decisionsHistory.length)})`, 1240 - margin, y);
    y += 32;

    for (const d of data.decisionsHistory) {
      ensureSpace(74);
      cur.ctx.fillStyle = "#eef6ff";
      cur.ctx.fillRect(margin, y, contentW, 64);
      cur.ctx.strokeStyle = "#bfdbfe";
      cur.ctx.strokeRect(margin, y, contentW, 64);

      cur.ctx.fillStyle = "#10233d";
      cur.ctx.font = `700 14px ${fontFamily}`;
      cur.ctx.fillText(`${d.caseNumber} · ${d.decisionType} (${d.executionMode}) · ${when(d.createdAt)}`, 1240 - margin - 14, y + 10);

      cur.ctx.fillStyle = "#1c1712";
      cur.ctx.font = `500 13px ${fontFamily}`;
      const desc = wrapTextLines(
        cur.ctx,
        `${d.reasoning} — مستحق الكابتن: ${iqd(d.captainDue)} · رد للزبون: ${iqd(d.customerRefund)} · عمولة: ${iqd(d.harfaaCommission)}`,
        contentW - 28,
        1,
      );
      cur.ctx.fillText(desc[0] ?? "", 1240 - margin - 14, y + 36);
      y += 72;
    }
    y += 14;
  }

  // Section 4: Policy Summary
  ensureSpace(90);
  cur.ctx.fillStyle = "#f8fafc";
  cur.ctx.fillRect(margin, y, contentW, 72);
  cur.ctx.strokeStyle = "#cbd5e1";
  cur.ctx.strokeRect(margin, y, contentW, 72);
  cur.ctx.fillStyle = "#10233d";
  cur.ctx.font = `700 15px ${fontFamily}`;
  cur.ctx.fillText("ضوابط سياسة حماية الحقوق المطبقة:", 1240 - margin - 14, y + 12);
  cur.ctx.fillStyle = "#334155";
  cur.ctx.font = `500 13px ${fontFamily}`;
  cur.ctx.fillText(
    `منع إغلاق الطلب مع نزاع مفتوح: ${data.policy.blockOrderClosureOnOpenDispute ? "نعم" : "لا"} · منع التكرار: ${data.policy.allowDuplicateOnlyAfterClosed ? "نعم" : "لا"} · اشتراط دليل للتعويض: ${data.policy.requireEvidenceForCompensation ? "نعم" : "لا"} · مهلة التصعيد: ${num(data.policy.autoEscalateHours)} ساعة`,
    1240 - margin - 14,
    y + 40,
  );

  // Add footer page numbers to all rendered pages
  const totalPages = pages.length;
  pages.forEach((p, index) => {
    p.ctx.fillStyle = "#64748b";
    p.ctx.font = `600 13px ${fontFamily}`;
    p.ctx.textAlign = "right";
    p.ctx.fillText(
      `منصة حرفة — سري للإدارة · صفحة ${num(index + 1)} من ${num(totalPages)}`,
      1240 - margin,
      1690,
    );
  });

  const jpegPages = pages.map((p) => canvasToJpegBytes(p.canvas));
  return imagesToMultiPagePdf(jpegPages);
}

export function downloadDisputePdf(
  data: DisputeExportPayload,
  generatedAt = Date.now(),
): string {
  const pdfBytes = renderDisputePdfBytes(data, generatedAt);
  const fileName = `harfaa-disputes-report-${formatReportStamp(generatedAt)}.pdf`;
  const blob = new Blob([pdfBytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return fileName;
}
