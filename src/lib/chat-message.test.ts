import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { clock, micError, normalizeVoice, prepareChatMessage } from "./chat-message.ts";

function wav(seconds: number) {
  const rate = 8000;
  const samples = rate * seconds;
  const data = samples * 2;
  const buffer = Buffer.alloc(44 + data);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + data, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(data, 40);
  return buffer;
}

describe("voice chat", () => {
  it("rejects a denied microphone with a clear Arabic message", () => {
    const err = new DOMException("denied", "NotAllowedError");
    assert.match(micError(err), /الميكروفون/);
  });

  it("keeps duration visible as minutes and seconds", () => {
    assert.equal(clock(0), "00:00");
    assert.equal(clock(12_400), "00:12");
    assert.equal(clock(61_000), "01:01");
  });

  it("lets the customer send a voice note and the captain read and play it", async () => {
    const audio = wav(1);
    const body = `data:audio/wav;base64,${audio.toString("base64")}`;
    const fromCustomer = prepareChatMessage({
      id: "mvoicecust01",
      jobId: "rjobvoice1",
      sender: "customer",
      kind: "voice",
      body,
      durationMs: 1000,
      createdAt: 100,
    });
    const fromCaptain = prepareChatMessage({
      id: "mvoicecap01",
      jobId: "rjobvoice1",
      sender: "captain",
      kind: "voice",
      body,
      durationMs: 1500,
      createdAt: 200,
    });

    const db = new PGlite();
    await db.exec(`
      create table job_messages (
        id text primary key,
        job_id text not null,
        sender text not null,
        kind text not null,
        body text not null,
        duration_ms integer not null default 0,
        created_at bigint not null
      )
    `);
    for (const message of [fromCustomer, fromCaptain]) {
      await db.query(
        "insert into job_messages (id, job_id, sender, kind, body, duration_ms, created_at) values ($1,$2,$3,$4,$5,$6,$7)",
        [message.id, message.jobId, message.sender, message.kind, message.body, message.durationMs, message.createdAt],
      );
    }
    const rows = (
      await db.query<{ sender: string; body: string; duration_ms: number }>(
        "select sender, body, duration_ms from job_messages where job_id = $1 order by created_at asc",
        ["rjobvoice1"],
      )
    ).rows;
    assert.deepEqual(
      rows.map((row) => row.sender),
      ["customer", "captain"],
    );
    for (const row of rows) {
      assert.match(row.body, /^data:audio\/wav;base64,/);
      const bytes = Buffer.from(row.body.slice(row.body.indexOf(",") + 1), "base64");
      assert.equal(bytes.subarray(0, 4).toString(), "RIFF");
      assert.ok(row.duration_ms >= 1000);
    }
    await db.close();
  });

  it("accepts the webm file Android records as video", () => {
    const raw = "data:video/webm; codecs=opus;base64," + "A".repeat(120);
    const message = prepareChatMessage({
      jobId: "rjobvoice1",
      sender: "customer",
      kind: "voice",
      body: raw,
      durationMs: 1000,
    });
    assert.equal(message.body.startsWith("data:audio/webm;codecs=opus;base64,"), true);
    assert.equal(normalizeVoice(raw).includes(" "), false);
  });

  it("rejects a voice note that is not audio", () => {
    assert.throws(
      () =>
        prepareChatMessage({
          jobId: "rjobvoice1",
          sender: "customer",
          kind: "voice",
          body: "data:text/html;base64,PGgxPm5vPC9oMT4=",
          durationMs: 1000,
        }),
      /غير صالح/,
    );
  });
});
