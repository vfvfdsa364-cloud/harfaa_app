import * as Dialog from "@radix-ui/react-dialog";
import { Volume2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CaptainActivePanel } from "@/captain/job";
import { CompactNote, PriceChoice, saveRevealedOffer } from "@/components/match-desk";
import { FxWaveBars } from "@/components/order-fx-overlay";
import { tradeById } from "@/data/catalog";
import { playNewOrderFanfare, primeAudio } from "@/lib/chime";
import { captainDeviceKey, deviceKey } from "@/lib/device-key";
import { iqd } from "@/lib/format";
import { distanceLabel } from "@/lib/geo";
import { pullLiveJobs } from "@/lib/live-jobs";
import { captainWatch, settlePrice } from "@/lib/match-api";
import type { CaptainMatchView, MatchOfferCard } from "@/lib/match-types";
import { buildNewOrderFx, emitOrderFx } from "@/lib/order-fx";
import { useApp } from "@/lib/store";
import { TimedTradeBadge } from "@/lib/timed-trade";
import { showJobNotice } from "@/lib/wake-push";

export function openCaptainPopup(jobId: string) {
  window.dispatchEvent(new CustomEvent("harfaa:captain-popup", { detail: { jobId } }));
}

function secondsLeftText(expiresAt: number, now: number) {
  if (!expiresAt) return "";
  const sec = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  if (sec >= 60) return `${Math.ceil(sec / 60)} د`;
  return `${sec} ث`;
}

export function CaptainAlarm({ active }: { active: boolean }) {
  const phone = useApp((s) => s.captain?.phone ?? "");
  const captainJobs = useApp((s) => s.captainJobs);
  const [liveOffer, setLiveOffer] = useState<MatchOfferCard | null>(null);
  const [dismissedId, setDismissedId] = useState("");
  const [popupJobId, setPopupJobId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const seen = useRef(new Set<string>());
  const keyRef = useRef("");
  const lastPullRef = useRef(0);

  const popupJob = popupJobId ? captainJobs.find((job) => job.id === popupJobId) ?? null : null;

  useEffect(() => {
    if (!active) {
      setLiveOffer(null);
      setPopupJobId(null);
      return;
    }
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (kind: "screen") => Promise<{ release: () => Promise<void> }> } };
    void nav.wakeLock?.request("screen").then((row) => {
      lock = row;
    }).catch(() => undefined);
    return () => {
      void lock?.release();
    };
  }, [active]);

  useEffect(() => {
    if (!liveOffer && !popupJobId) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [liveOffer, popupJobId]);

  useEffect(() => {
    const onPopup = (event: Event) => {
      const id = (event as CustomEvent<{ jobId?: string }>).detail?.jobId;
      if (!id) return;
      setLiveOffer(null);
      setError("");
      setPopupJobId(id);
    };
    window.addEventListener("harfaa:captain-popup", onPopup);
    return () => window.removeEventListener("harfaa:captain-popup", onPopup);
  }, []);

  useEffect(() => {
    if (!active || !/^07\d{9}$/.test(phone)) return;
    let stop = false;
    const handleView = (row: CaptainMatchView | null | undefined) => {
      if (stop || !row) return;
      useApp.getState().setOpenOffers((row.openOffers ?? []).filter((item) => item.id && !item.revealed));
      const taken = useApp.getState().captainJobs;
      const offer = (row.offers ?? []).find(
        (item) => item.id && !item.revealed && item.mode !== "open" && !taken.some((j) => j.requestId === item.orderId && (j.status === "accepted" || j.status === "done")),
      );
      if (!offer) {
        setLiveOffer(null);
        return;
      }
      setLiveOffer(offer);
      if (seen.current.has(offer.id)) return;
      seen.current.add(offer.id);
      setDismissedId("");

      const isSubOffer = Boolean(offer.note?.includes("طلب فرعي") || offer.note?.includes("الدبوس"));
      const bridge = (window as unknown as { HarfaaAlert?: { incoming?: (title: string, body: string) => void } }).HarfaaAlert;
      bridge?.incoming?.(
        isSubOffer ? "⚡ طلب فرعي جديد عاجل!" : "⚡ طلب حرفة جديد عاجل!",
        `${offer.tradeName || "طلب مهنة"} · زبون ينتظرك الآن. اضغط للموافقة فورا`,
      );

      if (navigator.vibrate) navigator.vibrate([500, 150, 500, 150, 500, 150, 800, 200, 800]);
      const emitted = emitOrderFx(
        buildNewOrderFx({
          orderId: offer.orderId || offer.id,
          tradeName: offer.tradeName,
          customerName: offer.firstName,
          isSubOrder: isSubOffer,
          role: "captain",
          quote: offer.quote,
        }),
      );
      if (!emitted && useApp.getState().sounds) playNewOrderFanfare(isSubOffer);
      const tag = `harfaa-jump-${offer.id.replace(/[^a-z0-9-]/gi, "").slice(0, 24)}`;
      void showJobNotice(
        isSubOffer ? "⚡ طلب فرعي جديد على موقعك" : "⚡ طلب زبون عاجل على موقعك",
        `${offer.tradeName || "حرفة"} · اضغط وافتح الطلب فوراً`,
        tag,
      );
    };
    const pull = (force = false) => {
      const key = keyRef.current;
      if (!key) return;
      const ts = Date.now();
      const sharedAt = (window as unknown as { __harfaaWatchAt?: number }).__harfaaWatchAt ?? 0;
      if (!force && ts - sharedAt < 3500) return;
      if (!force && document.visibilityState === "hidden" && ts - lastPullRef.current < 25_000) return;
      lastPullRef.current = ts;
      void captainWatch({ data: { deviceKey: key } })
        .then(handleView)
        .catch(() => undefined);
    };
    void captainDeviceKey(phone).then((key) => {
      if (stop) return;
      keyRef.current = key;
      pull(true);
    });
    const timer = window.setInterval(() => pull(false), 4000);
    const onShared = (event: Event) => {
      handleView((event as CustomEvent<CaptainMatchView>).detail);
    };
    const onShow = () => {
      if (document.visibilityState === "visible") pull(true);
    };
    const onPush = (event: MessageEvent) => {
      const kind = event.data?.type;
      if (kind === "harfaa-pull" || kind === "harfaa-open" || kind === "hirfa-pull" || kind === "hirfa-open") {
        pull(true);
      }
    };
    window.addEventListener("harfaa:captain-watch", onShared);
    document.addEventListener("visibilitychange", onShow);
    navigator.serviceWorker?.addEventListener("message", onPush);
    return () => {
      stop = true;
      window.clearInterval(timer);
      window.removeEventListener("harfaa:captain-watch", onShared);
      document.removeEventListener("visibilitychange", onShow);
      navigator.serviceWorker?.removeEventListener("message", onPush);
    };
  }, [active, phone]);

  if (!active) return null;

  const showOfferModal = Boolean(liveOffer && liveOffer.id !== dismissedId && !popupJob);
  const showPopup = Boolean(popupJob) || showOfferModal;
  const countdown = liveOffer?.expiresAt ? secondsLeftText(liveOffer.expiresAt, now) : "";

  async function handleOfferAction(action: "agree" | "counter" | "decline", amount?: number) {
    if (!liveOffer || busy) return;
    setBusy(true);
    setError("");
    try {
      const key = phone ? await captainDeviceKey(phone) : (keyRef.current || deviceKey());
      keyRef.current = key;
      const row = await settlePrice({
        data: { orderId: liveOffer.orderId, offerId: liveOffer.id, action, amount: amount ?? 0, deviceKey: key },
      });
      if (row && typeof row === "object" && "offers" in row) {
        window.dispatchEvent(new CustomEvent("harfaa:captain-watch", { detail: row }));
      }
      if (action === "decline") {
        setDismissedId(liveOffer.id);
        setLiveOffer(null);
      } else {
        const revealedOffer: MatchOfferCard = row && typeof row === "object" && "offer" in row && row.offer?.revealed
          ? row.offer
          : {
              ...liveOffer,
              revealed: true,
              stage: action === "agree" ? "ask" : "offer",
              quote: action === "agree" ? liveOffer.quote : (amount ?? liveOffer.quote),
            };
        saveRevealedOffer(revealedOffer);
        const nextJobId = `j${liveOffer.orderId}`;
        setLiveOffer(null);
        setPopupJobId(nextJobId);
      }
      const cap = useApp.getState().captain;
      if (cap) {
        void pullLiveJobs({
          data: { tradeId: cap.tradeId, cityId: cap.cityId, wide: true, captainPhone: cap.phone, since: 0, deviceKey: key },
        })
          .then((rows) => {
            if (rows.length) useApp.getState().ingestLive(rows);
          })
          .catch(() => undefined);
      }
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : "تعذر تنفيذ العملية. أعد المحاولة.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {liveOffer && !showPopup && (
        <button
          type="button"
          onClick={() => {
            setDismissedId("");
          }}
          className="arrive-pulse flex w-full items-center justify-center gap-2 bg-[#146c36] px-4 py-3 text-center text-sm font-bold text-white shadow-lg"
        >
          <FxWaveBars active className="text-[#f0c014]" />
          <span>طلب زبون قريب على موقع هاتفك · {liveOffer.tradeName || "طلب قريب"} · اضغط لفتح العرض فوراً</span>
        </button>
      )}

      <Dialog.Root
        open={showPopup}
        onOpenChange={(open) => {
          if (!open) {
            if (popupJob) setPopupJobId(null);
            else if (liveOffer) setDismissedId(liveOffer.id);
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="harfaa-backdrop-in fixed inset-0 z-40 bg-black/50 backdrop-blur-[1px]" />
          <Dialog.Content
            onPointerDownOutside={(e) => e.preventDefault()}
            className="harfaa-sheet-in sheet-max fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-md overflow-y-auto rounded-t-3xl bg-paper p-4 text-ink shadow-2xl ring-2 ring-[#f0c014]/70 sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl"
          >
            {popupJob ? (
              <div className="grid gap-3">
                <div className="flex items-start justify-between gap-2 border-b border-line pb-2.5">
                  <div className="min-w-0">
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#146c36]/15 px-2.5 py-0.5 text-[11px] font-bold text-[#146c36]">
                      ✓ تمت الموافقة · التفاوض والضروريات
                    </span>
                    <Dialog.Title className="mt-1 truncate text-lg font-bold text-ink">
                      {popupJob.customerName || "الزبون"}
                    </Dialog.Title>
                    <Dialog.Description className="truncate text-xs text-stone">
                      {tradeById(popupJob.tradeId)?.name ?? "حرفة"}
                      {popupJob.phone ? ` · ${popupJob.phone}` : ""}
                    </Dialog.Description>
                  </div>
                  <button
                    type="button"
                    aria-label="إغلاق"
                    onClick={() => setPopupJobId(null)}
                    className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sand text-ink ring-1 ring-line"
                  >
                    <X className="size-4" />
                  </button>
                </div>
                {popupJob.note && <CompactNote note={popupJob.note} />}
                <CaptainActivePanel job={popupJob} embedded onDoneNavigate={() => setPopupJobId(null)} />
              </div>
            ) : liveOffer ? (
              <div className="grid gap-3">
                <div className="flex items-center justify-between gap-2 border-b border-line pb-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="relative flex size-8 shrink-0 items-center justify-center">
                      <span aria-hidden="true" className="harfaa-fx-ripple absolute inset-0 rounded-full border-2 border-[#f0c014]" />
                      <span className="relative z-10 flex size-7 items-center justify-center rounded-full bg-[#146c36] text-[#f0c014]">
                        <FxWaveBars active className="h-3" />
                      </span>
                    </span>
                    <div className="min-w-0 text-xs">
                      <p className="truncate font-extrabold text-[#146c36]">
                        {liveOffer.note?.includes("طلب فرعي") || liveOffer.note?.includes("الدبوس")
                          ? "طلب فرعي جديد"
                          : "عرض لحظي جديد"}
                      </p>
                      <p className="truncate text-[11px] font-semibold text-stone">
                        {countdown ? `ينتهي خلال ${countdown}` : "استجابة فورية"} · {liveOffer.km >= 0 ? distanceLabel(liveOffer.km) : "قريب"}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="إعادة رنة الطلب"
                      onClick={() => {
                        const isSubOffer = Boolean(liveOffer.note?.includes("طلب فرعي") || liveOffer.note?.includes("الدبوس"));
                        void primeAudio();
                        playNewOrderFanfare(isSubOffer);
                      }}
                      className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#e8f7ee] text-[#146c36] ring-1 ring-[#146c36]/25 transition active:scale-95"
                    >
                      <Volume2 className="size-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="تصغير العرض"
                      onClick={() => setDismissedId(liveOffer.id)}
                      className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sand text-ink ring-1 ring-line"
                    >
                      <X className="size-4" />
                    </button>
                  </div>
                </div>

                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Dialog.Title className="truncate text-lg font-bold text-ink">
                      {liveOffer.firstName}
                    </Dialog.Title>
                    <Dialog.Description className="mt-0.5 truncate text-xs font-bold text-copper">
                      {liveOffer.tradeName}
                    </Dialog.Description>
                    <div className="mt-1">
                      <TimedTradeBadge tradeIdOrName={liveOffer.tradeName} />
                    </div>
                  </div>
                  {liveOffer.quote ? (
                    <span className="due-flash inline-flex shrink-0 flex-col items-center rounded-xl px-3 py-1 text-center font-bold">
                      <span className="text-[10px] leading-tight text-stone">سعر الزبون</span>
                      <span className="text-sm font-extrabold text-[#146c36]">{iqd(liveOffer.quote)}</span>
                    </span>
                  ) : (
                    <span className="shrink-0 rounded-lg bg-sand px-2.5 py-1 text-xs font-bold text-stone">
                      بدون سعر مسبق
                    </span>
                  )}
                </div>

                {liveOffer.note && <CompactNote note={liveOffer.note} />}
                {error && <p className="rounded-xl bg-[#9f1d1d] px-3 py-2 text-xs font-bold text-white">{error}</p>}

                <PriceChoice
                  busy={busy}
                  quote={liveOffer.quote}
                  onRun={(action, amount) => void handleOfferAction(action, amount)}
                />
              </div>
            ) : null}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
