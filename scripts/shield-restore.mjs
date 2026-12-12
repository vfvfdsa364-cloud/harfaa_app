#!/usr/bin/env node
import { createDecipheriv, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";

function resolveKey() {
  const src =
    process.env.SHIELD_BACKUP_KEY?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    process.env.DATABASE_URL?.trim();
  if (!src) {
    throw new Error("Missing SHIELD_BACKUP_KEY or SESSION_SECRET in environment.");
  }
  return createHash("sha256").update(`harfaa-shield-aes256gcm:${src}`).digest();
}

function decryptText(packed, key) {
  const parts = packed.split("$");
  if (parts.length !== 6 || parts[0] !== "enc" || parts[1] !== "aes256gcm" || parts[2] !== "v1") {
    throw new Error("Invalid encrypted backup envelope.");
  }
  const iv = Buffer.from(parts[3], "base64url");
  const tag = Buffer.from(parts[4], "base64url");
  const ct = Buffer.from(parts[5], "base64url");
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
}

async function main() {
  const filePath = process.argv[2];
  const apply = process.argv.includes("--apply");
  if (!filePath) {
    throw new Error("Usage: node scripts/shield-restore.mjs <backup-file.enc> [--apply]");
  }

  const key = resolveKey();
  const envelope = JSON.parse(readFileSync(filePath, "utf8"));
  const plaintext = decryptText(envelope.data, key);
  const actualSha = createHash("sha256").update(plaintext).digest("hex");
  if (actualSha !== envelope.sha256) {
    throw new Error("SHA-256 checksum mismatch! Backup file may be corrupted or tampered.");
  }

  const manifest = JSON.parse(plaintext);
  const tableCounts = Object.fromEntries(
    Object.entries(manifest.tables ?? {}).map(([name, rows]) => [name, Array.isArray(rows) ? rows.length : 0]),
  );

  if (!apply) {
    console.log(
      JSON.stringify({
        ok: true,
        mode: "dry-run",
        createdAt: manifest.createdAt,
        sha256Verified: true,
        tableCounts,
      }),
    );
    return;
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) throw new Error("DATABASE_URL is required with --apply.");

  const pool = new pg.Pool({
    connectionString: databaseUrl,
    ssl: databaseUrl.includes("localhost") ? undefined : { rejectUnauthorized: true },
  });
  const client = await pool.connect();
  try {
    await client.query("begin");
    for (const [table, rows] of Object.entries(manifest.tables ?? {})) {
      if (!/^[a-z_]+$/.test(table) || !Array.isArray(rows) || rows.length === 0) continue;
      for (const row of rows) {
        const cols = Object.keys(row).filter((c) => /^[a-z_]+$/.test(c));
        if (cols.length === 0) continue;
        const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(", ");
        const quotedCols = cols.map((c) => `"${c}"`).join(", ");
        await client.query(
          `insert into "${table}" (${quotedCols}) values (${placeholders}) on conflict do nothing`,
          cols.map((c) => row[c]),
        );
      }
    }
    await client.query("commit");
    console.log(JSON.stringify({ ok: true, mode: "applied", tableCounts }));
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
