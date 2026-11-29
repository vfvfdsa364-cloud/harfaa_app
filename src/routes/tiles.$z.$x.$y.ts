import { createFileRoute } from "@tanstack/react-router";

const SOURCES = [
  (z: number, x: number, y: number) => `https://mt0.google.com/vt/lyrs=m&hl=ar&x=${x}&y=${y}&z=${z}`,
  (z: number, x: number, y: number) => `https://mt1.google.com/vt/lyrs=m&hl=ar&x=${x}&y=${y}&z=${z}`,
  (z: number, x: number, y: number) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
];

const cache = new Map<string, ArrayBuffer>();

function keep(key: string, bytes: ArrayBuffer) {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, bytes);
  if (cache.size > 160) {
    const first = cache.keys().next().value;
    if (first) cache.delete(first);
  }
}

async function pullTile(url: string) {
  const res = await fetch(url, {
    headers: {
      Accept: "image/png,image/jpeg",
      "User-Agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36",
    },
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) return null;
  const bytes = await res.arrayBuffer();
  if (bytes.byteLength < 800) return null;
  return bytes;
}

async function firstTile(z: number, x: number, y: number) {
  for (const source of SOURCES) {
    const bytes = await pullTile(source(z, x, y));
    if (bytes) return bytes;
  }
  return null;
}

export const Route = createFileRoute("/tiles/$z/$x/$y")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const z = Number(params.z);
        const x = Number(params.x);
        const y = Number(params.y);
        if (!Number.isInteger(z) || z < 11 || z > 17) return new Response(null, { status: 400 });
        const span = 2 ** z;
        if (!Number.isInteger(x) || !Number.isInteger(y) || y < 0 || y >= span) return new Response(null, { status: 400 });
        const wrapped = ((x % span) + span) % span;
        const key = `gmap/${z}/${wrapped}/${y}`;
        const hit = cache.get(key);
        const kind = (bytes: ArrayBuffer) =>
          new Uint8Array(bytes).byteLength > 3 && new Uint8Array(bytes)[0] === 0x89 ? "image/png" : "image/jpeg";
        if (hit) {
          return new Response(hit, {
            headers: { "Content-Type": kind(hit), "Cache-Control": "public, max-age=86400" },
          });
        }
        try {
          const bytes = await firstTile(z, wrapped, y);
          if (!bytes) return new Response(null, { status: 502 });
          keep(key, bytes);
          return new Response(bytes, {
            headers: { "Content-Type": kind(bytes), "Cache-Control": "public, max-age=86400" },
          });
        } catch {
          return new Response(null, { status: 502 });
        }
      },
    },
  },
});
