import { createHash } from "node:crypto";
import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { matchHub, type MatchPing } from "@/lib/match-hub";
import { foreignOrigin } from "@/lib/security";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_BUFFER_BYTES = 16_384;

type SocketState = {
  phone: string;
  kind: "captain" | "customer";
  orderId: string;
};

export function attachMatchSocket(httpServer: Server) {
  const flagged = httpServer as Server & { __harfaMatchSocket?: boolean };
  if (flagged.__harfaMatchSocket) return;
  flagged.__harfaMatchSocket = true;
  httpServer.on("upgrade", (req, socket, head) => {
    const path = (req.url ?? "").split("?")[0];
    if (path !== "/match-live") return;
    void openSocket(req, socket, head).catch(() => socket.destroy());
  });
}

function sendText(socket: Duplex, text: string) {
  const payload = Buffer.from(text);
  const size = payload.length;
  const header = size < 126
    ? Buffer.from([0x81, size])
    : Buffer.concat([Buffer.from([0x81, 126, (size >> 8) & 255, size & 255])]);
  socket.write(Buffer.concat([header, payload]));
}

function sendClose(socket: Duplex) {
  socket.write(Buffer.from([0x88, 0]));
  socket.end();
}

async function openSocket(req: IncomingMessage, socket: Duplex, head: Buffer) {
  const origin = String(req.headers.origin ?? "");
  const host = String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "").split(",")[0]?.trim() ?? "";
  if (origin && foreignOrigin(origin, host)) {
    socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return;
  }
  const key = req.headers["sec-websocket-key"];
  if (!key || Array.isArray(key)) {
    socket.destroy();
    return;
  }
  const accept = createHash("sha1").update(key + GUID).digest("base64");
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  let buffer = Buffer.from(head);
  let state: SocketState | null = null;
  const off = matchHub().listen((ping) => {
    if (!state || ping.phone !== state.phone || ping.kind !== state.kind) return;
    if (state.orderId && ping.orderId && state.orderId !== ping.orderId) return;
    sendText(socket, JSON.stringify({ t: "match", orderId: ping.orderId ?? "" }));
  });
  const timer = setTimeout(() => {
    if (!state) sendClose(socket);
  }, 8000);
  let binding = false;
  const takeFrames = () => {
    const frames: Array<{ opcode: number; payload: Buffer }> = [];
    while (buffer.length >= 2) {
      const opcode = buffer[0] & 0x0f;
      const masked = (buffer[1] & 0x80) !== 0;
      let length = buffer[1] & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (buffer.length < 4) break;
        length = buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        sendClose(socket);
        break;
      }
      const maskSize = masked ? 4 : 0;
      if (buffer.length < offset + maskSize + length) break;
      if (length > 4096) {
        sendClose(socket);
        break;
      }
      const raw = buffer.subarray(offset + maskSize, offset + maskSize + length);
      const payload = masked
        ? Buffer.from(raw.map((byte, index) => byte ^ buffer[offset + (index % 4)]))
        : Buffer.from(raw);
      buffer = buffer.subarray(offset + maskSize + length);
      frames.push({ opcode, payload });
    }
    return frames;
  };
  socket.on("data", (chunk: Buffer) => {
    if (buffer.length + chunk.length > MAX_BUFFER_BYTES) {
      sendClose(socket);
      return;
    }
    buffer = buffer.length ? Buffer.concat([buffer, Buffer.from(chunk)]) : Buffer.from(chunk);
    const frames = takeFrames();
    for (const frame of frames) {
      if (frame.opcode === 0x8) {
        sendClose(socket);
        return;
      }
      if (frame.opcode === 0x9) {
        socket.write(Buffer.concat([Buffer.from([0x8a, frame.payload.length]), frame.payload]));
        continue;
      }
      if (frame.opcode !== 0x1 || state || binding) continue;
      binding = true;
      void bind(frame.payload.toString("utf8")).then((next) => {
        state = next;
        binding = false;
        clearTimeout(timer);
        sendText(socket, JSON.stringify({ t: "ready" }));
      }).catch(() => sendClose(socket));
    }
  });
  socket.on("close", () => {
    clearTimeout(timer);
    off();
  });
  socket.on("error", () => {
    clearTimeout(timer);
    off();
    socket.destroy();
  });
}

async function bind(text: string): Promise<SocketState> {
  const row = JSON.parse(text) as { deviceKey?: string; orderId?: string };
  const { requireActor } = await import("@/lib/access.server");
  const who = await requireActor(String(row.deviceKey ?? ""));
  const kind = who.role === "captain" || who.role === "owner" ? "captain" : "customer";
  return { phone: who.phone, kind, orderId: String(row.orderId ?? "").slice(0, 80) };
}

export function publishMatch(ping: MatchPing) {
  matchHub().publish(ping);
}
