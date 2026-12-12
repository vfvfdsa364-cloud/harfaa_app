#!/usr/bin/env node

async function notifyOutage(subject, message) {
  const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const tgChat = process.env.TELEGRAM_CHAT_ID?.trim();
  if (tgToken && tgChat) {
    await fetch(`https://api.telegram.org/bot${encodeURIComponent(tgToken)}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: tgChat, text: `${subject}\n${message}` }),
    }).catch(() => undefined);
  }

  const resendKey = process.env.RESEND_API_KEY?.trim();
  const alertEmail = process.env.SHIELD_ALERT_EMAIL?.trim();
  if (resendKey && alertEmail) {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${resendKey}`,
      },
      body: JSON.stringify({
        from: "Harfaa Watchdog <shield@harfaa.com>",
        to: [alertEmail],
        subject,
        text: message,
      }),
    }).catch(() => undefined);
  }
}

async function main() {
  const baseUrl = (process.env.HARFAA_CANONICAL_URL || "https://www.harfaa.com").replace(/\/+$/, "");
  const secret = (process.env.SHIELD_WATCHDOG_SECRET || "").trim();
  if (!secret) {
    throw new Error("SHIELD_WATCHDOG_SECRET is required.");
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(`${baseUrl}/api/shield/watchdog`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${secret}`,
      },
      signal: ctrl.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      const msg = `Watchdog endpoint returned HTTP ${res.status} at ${new Date().toISOString()}`;
      await notifyOutage("[درع حرفة] تعطل فحص الحارس الخارجي", msg);
      console.error(msg);
      process.exit(1);
    }

    const body = await res.json();
    console.log(JSON.stringify(body));
    if (body.safeMode) {
      await notifyOutage("[درع حرفة] الوضع الآمن مفعّل", "تم تفعيل الوضع الآمن على حرفة. يرجى الدخول إلى /owner.");
    }
  } catch (err) {
    clearTimeout(timer);
    const msg = `Harfaa Watchdog unreachable (${baseUrl}): ${err instanceof Error ? err.message : String(err)}`;
    await notifyOutage("[درع حرفة - طارئ] تعذر الوصول إلى خادم حرفة", msg);
    console.error(msg);
    process.exit(1);
  }
}

main();
