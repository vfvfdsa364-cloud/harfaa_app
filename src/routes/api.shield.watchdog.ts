import { timingSafeEqual } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import { getSql } from "@/lib/db";
import { requireOwner } from "@/lib/owner-guard.server";
import { consumePersistentRate } from "@/lib/security-rate.server";
import { ensureShieldTables } from "@/lib/shield.server";
import { runTieredWatchdogCycle } from "@/lib/shield-tiered.server";

function safeMatchBearer(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function handleWatchdog(request: Request) {
  const url = new URL(request.url);
  const authHeader = request.headers.get("authorization") ?? "";
  const bearer = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
  const headerToken = (request.headers.get("x-shield-watchdog") ?? "").trim();
  const token = bearer || headerToken;

  const expectedSecret = (process.env.SHIELD_WATCHDOG_SECRET ?? "").trim();
  let authorized = false;

  if (expectedSecret && token && safeMatchBearer(token, expectedSecret)) {
    authorized = true;
  } else {
    try {
      await requireOwner("shield");
      authorized = true;
    } catch {
      authorized = false;
    }
  }

  const sql = await getSql();
  if (!authorized) {
    await consumePersistentRate(sql, "shield:watchdog:unauth", 10, 60_000).catch(() => undefined);
    return Response.json(
      { ok: false, error: "غير مصرح بتشغيل الحارس الخارجي." },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }

  const rate = await consumePersistentRate(sql, "shield:watchdog:ok", 30, 60_000);
  if (!rate.ok) {
    return Response.json(
      { ok: false, error: "تم تجاوز حد نداءات الحارس في الدقيقة." },
      { status: 429, headers: { "cache-control": "no-store" } },
    );
  }

  await ensureShieldTables(sql);
  const forceLifecycle = url.searchParams.get("lifecycle") === "1";
  const forceBackup = url.searchParams.get("backup") === "1";
  const result = await runTieredWatchdogCycle(sql, {
    forceLifecycle,
    forceBackup,
    probeDomain: true,
  });

  return Response.json(
    {
      ok: true,
      at: result.now,
      safeMode: result.runtime.safeModeEnabled,
      shutdownExecuteAt: result.runtime.shutdownExecuteAt,
      shutdownExecutedAt: result.runtime.shutdownExecutedAt,
      sslStatus: result.ssl.status,
      autoHealedCount: result.autoHeal.healed.length,
      lifecycleHealthy: result.lifecycleProbes.every((p) => p.ok),
      autoBackupCreated: result.autoBackupCreated,
      escalatedCount: result.escalation.escalatedCount,
    },
    { status: 200, headers: { "cache-control": "no-store, no-cache, must-revalidate, private" } },
  );
}

export const Route = createFileRoute("/api/shield/watchdog")({
  server: {
    handlers: {
      GET: ({ request }) => handleWatchdog(request),
      POST: ({ request }) => handleWatchdog(request),
    },
  },
});
