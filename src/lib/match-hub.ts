export type MatchPing = { phone: string; kind: "captain" | "customer"; orderId?: string };

type Listener = (ping: MatchPing) => void;

type Hub = {
  publish: (ping: MatchPing) => void;
  listen: (fn: Listener) => () => void;
};

const slot = globalThis as typeof globalThis & { __harfaMatchHub?: Hub };

export function matchHub(): Hub {
  if (!slot.__harfaMatchHub) {
    const listeners = new Set<Listener>();
    slot.__harfaMatchHub = {
      publish(ping) {
        for (const fn of listeners) {
          try { fn(ping); } catch { /* مستمع واحد لا يوقف البث */ }
        }
      },
      listen(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    };
  }
  return slot.__harfaMatchHub;
}
