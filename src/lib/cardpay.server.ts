export function cardGatewayGate() {
  const url = String(process.env.CARD_GATEWAY_URL ?? "").trim();
  const secret = String(process.env.CARD_GATEWAY_SECRET ?? "").trim();
  let ready = false;
  try {
    ready = new URL(url).protocol === "https:" && secret.length >= 24;
  } catch {
    ready = false;
  }
  return { ready };
}

export async function startCardTopup() {
  throw new Error("ماستر كارد غير متاحة داخل التطبيق. لا يُطلب رقم البطاقة ولا يُحفظ، ولا يُضاف رصيد إلا بعد ربط بوابة مستضافة تؤكد العملية.");
}
