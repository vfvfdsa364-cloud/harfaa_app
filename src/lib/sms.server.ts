/** Server-only SMS. The code is never logged and never returned to the browser. */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

function smsSetting(name: "SMS_API_URL" | "SMS_API_KEY") {
  const current = (process.env[name] ?? "").trim();
  if (current) return current;
  for (const path of [resolve(process.cwd(), ".env"), "/workspace/.env"]) {
    if (!existsSync(path)) continue;
    for (const line of readFileSync(path, "utf8").split("\n")) {
      const trimmed = line.trim();
      if (!trimmed.startsWith(`${name}=`)) continue;
      const value = trimmed.slice(name.length + 1).trim();
      if (value) {
        process.env[name] = value;
        return value;
      }
    }
  }
  return "";
}

export function smsConfigured() {
  return Boolean(smsSetting("SMS_API_URL") && smsSetting("SMS_API_KEY"));
}

export async function sendSms(phone: string, code: string) {
  const url = smsSetting("SMS_API_URL");
  const key = smsSetting("SMS_API_KEY");
  if (!url || !key) throw new Error("إرسال الرسائل غير مفعّل. تعذر إتمام التحقق.");
  const to = phone.replace(/\D/g, "").replace(/^0/, "964");
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({ to, text: `رمز حرفة: ${code}` }),
    });
  } catch {
    throw new Error("تعذر إرسال الرسالة. حاول لاحقاً.");
  }
  if (!response.ok) throw new Error("تعذر إرسال الرسالة. حاول لاحقاً.");
}
