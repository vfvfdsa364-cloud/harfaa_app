#!/usr/bin/env node
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import pg from "pg";

const TABLES = [
  "members",
  "desk_codes",
  "live_jobs",
  "captain_wallet",
  "customer_wallet",
  "wallet_holds",
  "wallet_charges",
  "wallet_logs",
  "owner_zaincash_ledger",
  "captain_rank",
  "user_bans",
  "admin_notices",
  "user_verifications",
  "shield_audit_log",
];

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

function encryptText(plaintext, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc$aes256gcm$v1$${iv.toString("base64url")}$${tag.toString("base64url")}$${enc.toString("base64url")}`;
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required to run shield-backup.");
  }
  const outPath = process.argv[2] || `harfaa-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.enc`;
  const key = resolveKey();

  const pool = new pg.Pool({
    connectionString: databaseUrl,
    ssl: databaseUrl.includes("localhost") ? undefined : { rejectUnauthorized: true },
  });

  try {
    const tables = {};
    let totalRows = 0;
    for (const table of TABLES) {
      const reg = await pool.query("select to_regclass($1) as name", [`public.${table}`]);
      if (!reg.rows[0]?.name) continue;
      const res = await pool.query(`select * from "${table}"`);
      tables[table] = res.rows;
      totalRows += res.rows.length;
    }

    const payload = JSON.stringify({
      version: "harfaa-shield-backup-v2",
      createdAt: Date.now(),
      tables,
    });
    const sha256 = createHash("sha256").update(payload).digest("hex");
    const envelope = JSON.stringify({
      sha256,
      cipher: "aes-256-gcm",
      data: encryptText(payload, key),
    });

    writeFileSync(outPath, envelope, { encoding: "utf8", mode: 0o600 });
    console.log(
      JSON.stringify({
        ok: true,
        file: outPath,
        tables: Object.keys(tables).length,
        rows: totalRows,
        sha256,
      }),
    );
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
