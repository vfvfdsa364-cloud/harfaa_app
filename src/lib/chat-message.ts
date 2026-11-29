export type ChatRole = "customer" | "captain";
export type ChatKind = "text" | "voice";

export type JobMessage = {
  id: string;
  jobId: string;
  sender: ChatRole;
  kind: ChatKind;
  body: string;
  durationMs: number;
  createdAt: number;
};

const JOB_ID = /^r[a-z0-9]{4,24}$/i;
const VOICE =
  /^data:audio\/(webm|mp4|mpeg|ogg|wav|x-m4a|m4a|aac|3gpp)(?:;codecs=[a-z0-9.,+-]+)?;base64,[a-z0-9+/=]+$/i;

export function normalizeVoice(raw: string) {
  const trimmed = raw.trim();
  const comma = trimmed.indexOf(",");
  if (comma < 0) return trimmed;
  let header = trimmed.slice(0, comma).replace(/\s+/g, "").toLowerCase();
  const b64 = trimmed.slice(comma + 1).replace(/\s/g, "");
  header = header.replace(/^data:video\/webm/, "data:audio/webm");
  return `${header},${b64}`;
}

export function clock(ms: number) {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function newMessageId() {
  return `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function micError(err: unknown) {
  const name = err instanceof DOMException || err instanceof Error ? err.name : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
    return "اسمح بالميكروفون من إعدادات المتصفح ثم أعد التسجيل.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") return "ما لقينا ميكروفون على هذا الجهاز.";
  return "تعذر استخدام الميكروفون. أعد المحاولة.";
}

function visibleText(value: string) {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 31 || code === 127) continue;
    if (code >= 0x200b && code <= 0x200f) continue;
    if (code >= 0x202a && code <= 0x202e) continue;
    if (code >= 0x2066 && code <= 0x2069) continue;
    out += value[i];
  }
  return out.replace(/<[^>]*>/g, "").replace(/javascript:/gi, "").trim().slice(0, 280);
}

export function prepareChatMessage(input: {
  id?: string;
  jobId: string;
  sender: ChatRole;
  kind: ChatKind;
  body: string;
  durationMs?: number;
  createdAt?: number;
}): JobMessage {
  const jobId = input.jobId.trim();
  if (!JOB_ID.test(jobId)) throw new Error("طلب غير صالح");
  if (input.sender !== "customer" && input.sender !== "captain") throw new Error("مرسل غير صالح");
  if (input.kind !== "text" && input.kind !== "voice") throw new Error("نوع الرسالة غير صالح");
  const createdAt = Number.isFinite(input.createdAt) ? Number(input.createdAt) : Date.now();
  const id = input.id && /^m[a-z0-9]{6,32}$/i.test(input.id) ? input.id : `m${createdAt.toString(36)}`;
  if (input.kind === "text") {
    const body = visibleText(input.body);
    if (body.length < 1) throw new Error("اكتب الرسالة أولاً.");
    return { id, jobId, sender: input.sender, kind: "text", body, durationMs: 0, createdAt };
  }
  const body = normalizeVoice(input.body);
  if (!VOICE.test(body)) throw new Error("التسجيل غير صالح.");
  const b64 = body.slice(body.indexOf(",") + 1).replace(/\s/g, "");
  const bytes = Math.floor((b64.length * 3) / 4);
  if (bytes < 80 || bytes > 400_000) throw new Error("التسجيل كبير أو فارغ. سجّل رسالة أقصر.");
  const durationMs = Math.min(120_000, Math.max(0, Math.round(Number(input.durationMs) || 0)));
  return { id, jobId, sender: input.sender, kind: "voice", body, durationMs, createdAt };
}
