import { useNavigate } from "@tanstack/react-router";
import { BellRing, CheckCircle2, MapPin, Navigation, Sparkles, Volume2, Wrench, X, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { tradeById } from "@/data/catalog";
import { playNewOrderFanfare, playSubOrderStatusSound, primeAudio } from "@/lib/chime";
import { cn } from "@/lib/cn";
import {
  buildNewOrderFx,
  buildStatusUpdateFx,
  emitOrderFx,
  onHighlightedOrders,
  onOrderFx,
  resolveOrderPhase,
  type OrderFxEvent,
  type OrderFxTone,
} from "@/lib/order-fx";
import { droppedName, useApp } from "@/lib/store";
import { shopVisit } from "@/lib/visit";

const DISPLAY_MS = 5200;

export function useHighlightedOrders() {
  const [ids, setIds] = useState<Set<string>>(() => new Set());
  useEffect(() => onHighlightedOrders((next) => setIds(new Set(next))), []);
  return ids;
}

export function FxWaveBars({ active, className }: { active: boolean; className?: string }) {
  if (!active) return null;
  return (
    <span className={cn("inline-flex h-4 items-end gap-[2px]", className)} aria-hidden="true">
      <span className="harfaa-fx-eq h-2 w-[2.5px] rounded-full bg-current" style={{ animationDelay: "0ms" }} />
      <span className="harfaa-fx-eq h-4 w-[2.5px] rounded-full bg-current" style={{ animationDelay: "120ms" }} />
      <span className="harfaa-fx-eq h-2.5 w-[2.5px] rounded-full bg-current" style={{ animationDelay: "240ms" }} />
      <span className="harfaa-fx-eq h-3.5 w-[2.5px] rounded-full bg-current" style={{ animationDelay: "360ms" }} />
    </span>
  );
}

function toneStyles(tone: OrderFxTone) {
  switch (tone) {
    case "gold":
      return {
        card: "bg-[#1c1712] text-white ring-2 ring-[#f0c014] shadow-[0_14px_34px_rgba(28,23,18,0.34)]",
        iconWrap: "bg-[#f0c014] text-[#1c1712]",
        ripple: "border-[#f0c014]",
        kicker: "text-[#f0c014]",
        subtitle: "text-white/80",
        bar: "bg-[#f0c014]",
        cta: "bg-[#f0c014] text-[#1c1712]",
        glow: "inset 0 0 0 3px rgba(240,192,20,0.85), inset 0 0 42px rgba(240,192,20,0.32)",
      };
    case "teal":
      return {
        card: "bg-[#0a524c] text-white ring-2 ring-[#f0c014]/85 shadow-[0_14px_34px_rgba(10,82,76,0.34)]",
        iconWrap: "bg-[#f0c014] text-[#1c1712]",
        ripple: "border-[#f0c014]",
        kicker: "text-[#fff4cc]",
        subtitle: "text-white/85",
        bar: "bg-[#f0c014]",
        cta: "bg-white text-[#0a524c]",
        glow: "inset 0 0 0 3px rgba(10,82,76,0.85), inset 0 0 42px rgba(240,192,20,0.28)",
      };
    case "crimson":
      return {
        card: "bg-[#d01212] text-white ring-2 ring-white/40 shadow-[0_14px_34px_rgba(159,29,29,0.34)]",
        iconWrap: "bg-white/15 text-white",
        ripple: "border-white/70",
        kicker: "text-white/85",
        subtitle: "text-white/85",
        bar: "bg-white/85",
        cta: "bg-white text-[#9f1d1d]",
        glow: "inset 0 0 0 3px rgba(208,18,18,0.75), inset 0 0 36px rgba(208,18,18,0.25)",
      };
    case "emerald":
    default:
      return {
        card: "bg-[#146c36] text-white ring-2 ring-[#f0c014]/75 shadow-[0_14px_34px_rgba(20,108,54,0.34)]",
        iconWrap: "bg-white text-[#146c36]",
        ripple: "border-[#f0c014]",
        kicker: "text-[#fff4cc]",
        subtitle: "text-white/85",
        bar: "bg-[#f0c014]",
        cta: "bg-[#f0c014] text-[#1c1712]",
        glow: "inset 0 0 0 3px rgba(20,108,54,0.85), inset 0 0 42px rgba(20,108,54,0.28)",
      };
  }
}

function FxIcon({ event }: { event: OrderFxEvent }) {
  if (event.kind === "new_sub_order") return <MapPin className="size-5" />;
  if (event.kind === "new_order") return <BellRing className="size-5" />;
  if (event.phase === "done") return <CheckCircle2 className="size-5" />;
  if (event.phase === "go") return <Navigation className="size-5" />;
  if (event.phase === "working") return <Wrench className="size-5" />;
  if (event.phase === "cancelled") return <XCircle className="size-5" />;
  if (event.phase === "arrived") return <MapPin className="size-5" />;
  return <Sparkles className="size-5" />;
}

export function playFxAudio(event: OrderFxEvent) {
  if (event.kind === "new_order" || event.kind === "new_sub_order") {
    if (event.phase === "new") playNewOrderFanfare(event.isSubOrder);
    else playSubOrderStatusSound("sent");
    return;
  }
  playSubOrderStatusSound(event.phase);
}

export function OrderFxOverlay() {
  const navigate = useNavigate();
  const [active, setActive] = useState<OrderFxEvent | null>(null);
  const [pulseKey, setPulseKey] = useState(0);
  const [waveOn, setWaveOn] = useState(false);
  const hideTimer = useRef(0);
  const waveTimer = useRef(0);
  const primed = useRef(false);
  const seenJobIds = useRef(new Set<string>());
  const seenOfferIds = useRef(new Set<string>());
  const reqPhaseMap = useRef(new Map<string, string>());
  const jobPhaseMap = useRef(new Map<string, string>());

  useEffect(() => {
    const show = (event: OrderFxEvent) => {
      setActive(event);
      setPulseKey((value) => value + 1);
      setWaveOn(true);
      playFxAudio(event);
      window.clearTimeout(hideTimer.current);
      window.clearTimeout(waveTimer.current);
      waveTimer.current = window.setTimeout(() => setWaveOn(false), 1700);
      hideTimer.current = window.setTimeout(() => setActive(null), DISPLAY_MS);
    };

    const stopFx = onOrderFx(show);

    const seedState = () => {
      const s = useApp.getState();
      seenJobIds.current = new Set(s.captainJobs.map((j) => j.id));
      seenOfferIds.current = new Set(s.openOffers.map((o) => o.id));
      reqPhaseMap.current = new Map(
        s.requests.map((r) => [r.id, `${r.status}:${r.stage ?? ""}:${r.workAt ? 1 : 0}`]),
      );
      jobPhaseMap.current = new Map(
        s.captainJobs.map((j) => [j.id, `${j.status}:${j.stage ?? ""}:${j.workAt ? 1 : 0}`]),
      );
      primed.current = true;
    };

    if (useApp.persist.hasHydrated()) {
      seedState();
    } else {
      const unsubHydrate = useApp.persist.onFinishHydration(() => {
        seedState();
      });
      const fallback = window.setTimeout(() => {
        if (!primed.current) seedState();
      }, 350);
      const cleanupEarly = () => {
        unsubHydrate();
        window.clearTimeout(fallback);
      };
      // Register cleanup with store sub below
      const stopStore = subscribeStore();
      return () => {
        cleanupEarly();
        stopFx();
        stopStore();
        window.clearTimeout(hideTimer.current);
        window.clearTimeout(waveTimer.current);
      };
    }

    const stopStore = subscribeStore();
    return () => {
      stopFx();
      stopStore();
      window.clearTimeout(hideTimer.current);
      window.clearTimeout(waveTimer.current);
    };

    function subscribeStore() {
      return useApp.subscribe((state, prev) => {
        if (!primed.current) return;
        const role = state.role === "captain" ? "captain" : "customer";

        if (role === "captain") {
          // 1. Detect brand-new incoming open offers
          for (const offer of state.openOffers) {
            if (!offer.id || seenOfferIds.current.has(offer.id)) continue;
            seenOfferIds.current.add(offer.id);
            const isSub = Boolean(offer.note?.includes("طلب فرعي") || offer.note?.includes("الدبوس"));
            emitOrderFx(
              buildNewOrderFx({
                orderId: offer.orderId || offer.id,
                tradeName: offer.tradeName,
                customerName: offer.firstName,
                isSubOrder: isSub,
                role: "captain",
                quote: offer.quote,
              }),
            );
          }

          // 2. Detect brand-new incoming captain jobs OR status updates on existing jobs
          for (const job of state.captainJobs) {
            if (droppedName(job.customerName)) continue;
            const tradeName = tradeById(job.tradeId)?.name;
            const sig = `${job.status}:${job.stage ?? ""}:${job.workAt ? 1 : 0}`;
            const isNewId = !seenJobIds.current.has(job.id);
            if (isNewId) {
              seenJobIds.current.add(job.id);
              jobPhaseMap.current.set(job.id, sig);
              if (job.status === "new" && job.source === "customer") {
                emitOrderFx(
                  buildNewOrderFx({
                    orderId: job.requestId || job.id,
                    tradeName,
                    customerName: job.customerName,
                    isSubOrder: Boolean(job.pinned),
                    role: "captain",
                    quote: job.quote,
                  }),
                );
              }
              continue;
            }
            const prevSig = jobPhaseMap.current.get(job.id);
            if (prevSig === sig) continue;
            jobPhaseMap.current.set(job.id, sig);
            const oldJob = prev.captainJobs.find((item) => item.id === job.id);
            if (!oldJob) continue;
            const prevPhase = resolveOrderPhase(oldJob.status, oldJob.stage, oldJob.workAt);
            const nextPhase = resolveOrderPhase(job.status, job.stage, job.workAt);
            if (prevPhase === nextPhase && oldJob.stage === job.stage) continue;
            const fx = buildStatusUpdateFx({
              orderId: job.requestId || job.id,
              status: job.status,
              stage: job.stage,
              workAt: job.workAt,
              tradeName,
              actorName: job.customerName,
              isSubOrder: Boolean(job.pinned),
              role: "captain",
              shopVisit: shopVisit(job.tradeId, job.meet),
            });
            if (fx) emitOrderFx(fx);
          }
          return;
        }

        // Customer mode: detect status updates on sub-orders & regular orders
        for (const req of state.requests) {
          if (droppedName(req.customerName)) continue;
          const sig = `${req.status}:${req.stage ?? ""}:${req.workAt ? 1 : 0}`;
          const prevSig = reqPhaseMap.current.get(req.id);
          if (prevSig == null) {
            reqPhaseMap.current.set(req.id, sig);
            continue;
          }
          if (prevSig === sig) continue;
          reqPhaseMap.current.set(req.id, sig);
          const oldReq = prev.requests.find((item) => item.id === req.id);
          if (!oldReq) continue;
          const prevPhase = resolveOrderPhase(oldReq.status, oldReq.stage, oldReq.workAt);
          const nextPhase = resolveOrderPhase(req.status, req.stage, req.workAt);
          if (prevPhase === nextPhase && oldReq.stage === req.stage) continue;
          const fx = buildStatusUpdateFx({
            orderId: req.id,
            status: req.status,
            stage: req.stage,
            workAt: req.workAt,
            tradeName: tradeById(req.tradeId)?.name,
            actorName: req.makerName ?? undefined,
            isSubOrder: Boolean(req.pinned),
            role: "customer",
            shopVisit: shopVisit(req.tradeId, req.meet),
          });
          if (fx) emitOrderFx(fx);
        }
      });
    }
  }, []);

  if (!active) return null;

  const styles = toneStyles(active.tone);

  return (
    <>
      <div
        key={`glow-${pulseKey}`}
        aria-hidden="true"
        className="harfaa-fx-edge-glow pointer-events-none fixed inset-0 z-[88]"
        style={{ boxShadow: styles.glow }}
      />
      <div
        key={`card-${pulseKey}`}
        role="status"
        aria-live="polite"
        className="harfaa-fx-slide-in pointer-events-none fixed inset-x-3 top-3 z-[90] mx-auto max-w-md pt-[env(safe-area-inset-top,0px)]"
      >
        <div className={cn("pointer-events-auto relative overflow-hidden rounded-2xl p-3.5", styles.card)}>
          <div className="flex items-start gap-3">
            <div className="relative mt-0.5 flex size-11 shrink-0 items-center justify-center">
              <span
                aria-hidden="true"
                className={cn("harfaa-fx-ripple absolute inset-0 rounded-full border-2", styles.ripple)}
              />
              <span className={cn("relative z-10 flex size-10 items-center justify-center rounded-xl shadow-xs", styles.iconWrap)}>
                <FxIcon event={active} />
              </span>
            </div>

            <div className="min-w-0 flex-1 text-start">
              <div className={cn("flex items-center gap-2 text-[11px] font-bold", styles.kicker)}>
                <span className="truncate">{active.kicker}</span>
                {waveOn && (
                  <>
                    <span aria-hidden="true">·</span>
                    <FxWaveBars active={waveOn} />
                  </>
                )}
              </div>
              <p className="mt-0.5 truncate text-sm font-extrabold leading-snug">{active.title}</p>
              <p className={cn("mt-0.5 line-clamp-2 text-xs leading-5", styles.subtitle)}>{active.subtitle}</p>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                aria-label="إعادة تشغيل الصوت"
                onClick={() => {
                  void primeAudio();
                  setWaveOn(true);
                  playFxAudio(active);
                  window.clearTimeout(waveTimer.current);
                  waveTimer.current = window.setTimeout(() => setWaveOn(false), 1500);
                }}
                className="flex size-10 items-center justify-center rounded-xl bg-white/15 text-current transition active:scale-95"
              >
                <Volume2 className="size-4" />
              </button>
              <button
                type="button"
                aria-label="إغلاق التنبيه"
                onClick={() => setActive(null)}
                className="flex size-10 items-center justify-center rounded-xl bg-white/15 text-current transition active:scale-95"
              >
                <X className="size-4" />
              </button>
            </div>
          </div>

          {active.targetRoute && (
            <div className="mt-2.5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const dest = active.targetRoute;
                  setActive(null);
                  if (dest) void navigate({ to: dest });
                }}
                className={cn("harfaa-tap inline-flex h-9 items-center rounded-xl px-3.5 text-xs font-bold whitespace-nowrap", styles.cta)}
              >
                {active.targetRoute === "/captain/jobs" ? "فتح الطلبات" : "متابعة الطلب"}
              </button>
            </div>
          )}

          <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-white/15" aria-hidden="true">
            <div key={`bar-${pulseKey}`} className={cn("harfaa-fx-progress h-full w-full rounded-full", styles.bar)} />
          </div>
        </div>
      </div>
    </>
  );
}
