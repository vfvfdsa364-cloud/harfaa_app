import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { speakLine } from "@/lib/chime";
import { WorkMeter } from "@/components/work-meter";
import { LiveTrack } from "@/components/live-track";
import { RateCaptain } from "@/components/rate-captain";
import { Dispute } from "@/components/dispute";
import { DisputeGuardPanel } from "@/components/dispute-guard-panel";
import { ExitMark } from "@/components/exit-mark";
import { Shell } from "@/components/shell";
import { TradeMark } from "@/components/trade-mark";
import { AppMark } from "@/lib/brand";
import { cityById, cityPoint, tradeById } from "@/data/catalog";
import { billUnit, iqd, timeAgo, timedBill } from "@/lib/format";
import { mapsNav, validPoint, wazeNav } from "@/lib/geo";
import { dealLabel, dealStatusOf } from "@/lib/deal";
import { settlePrice } from "@/lib/match-api";
import { deviceKey } from "@/lib/device-key";
import { telHref } from "@/lib/phone";
import { JobRadar } from "@/captain/radar";
import { droppedName, useApp } from "@/lib/store";
import { waHref, familyNote } from "@/lib/whatsapp";
import { VisitBill } from "@/components/visit-bill";
import { distanceFareTrade, orderStatusLabel } from "@/lib/order-status";
import { shopVisit } from "@/lib/visit";
import { EndedSearch, OpenFound } from "@/components/match-desk";
import { RADAR_KM, MATCH_OPEN_MS, searchStale } from "@/lib/match";
import { splitRequestBoards } from "@/lib/request-board";
import { isTimedTrade, TimedTradeBadge } from "@/lib/timed-trade";
import { ReverseCustomerArrivalCard } from "@/components/reverse-arrival-alert";
import { OrderOnlinePay } from "@/components/order-online-pay";
import { useHighlightedOrders } from "@/components/order-fx-overlay";
import { OfficialIdWarningBanner, useOfficialIdStatus } from "@/components/official-id-notice";
import { loadRatingHighlights } from "@/lib/rating-ux";

export const Route = createFileRoute("/requests")({
  component: RequestsPage,
});

function CaptainHold() {
  const role = useApp((s) => s.role);
  const jobs = useApp((s) => s.captainJobs);
  const now = Date.now();
  if (role !== "captain") return null;
  const held = jobs.filter((job) => {
    const early = job.stage === "confirm" || job.stage === "offer" || job.stage === "ask" || job.stage === "fee";
    return job.status === "accepted" && early && now - job.createdAt <= MATCH_OPEN_MS;
  });
  if (!held.length) return null;
  return (
    <div className="mt-3 grid gap-2">
      {held.map((job) => (
        <Link key={job.id} to="/captain/j/$id" params={{ id: job.id }} className="rounded-2xl bg-[#146c36] px-4 py-3 text-white">
          <p className="text-sm font-bold">طلب سريع ضمن حصتك</p>
          <p className="text-sm">{job.customerName || "الزبون"} · خمس دقائق للتواصل والتنفيذ</p>
        </Link>
      ))}
    </div>
  );
}

function CustomerReward() {
  const wallet = useApp((s) => s.customerWallet);
  const score = useApp((s) => s.customerScore);
  const votes = useApp((s) => s.customerVotes);
  const excellent = useApp((s) => s.customerExcellent);
  return (
    <p className="mt-1 text-sm text-ink">
      رصيد المكافأة {iqd(wallet)}
      {votes > 0 ? ` · تقييمك ${score.toFixed(1)}` : ""}
      {excellent ? " · ممتاز" : ""}
    </p>
  );
}

function RequestsPage() {
  const hidden = useApp((s) => s.hidden);
  const role = useApp((s) => s.role);
  const captain = useApp((s) => s.captain);
  const customerPhone = useApp((s) => s.phone);
  const activeRole = role === "captain" ? "captain" : "customer";
  const activePhone = activeRole === "captain" && captain?.phone ? captain.phone : customerPhone;
  const { status: officialIdStatus } = useOfficialIdStatus(
    activePhone,
    activeRole,
    activeRole === "captain",
  );
  const all = useApp((s) => s.requests).filter((req) => !hidden.includes(req.id) && !droppedName(req.customerName));
  const [board, setBoard] = useState<"open" | "done" | "cancelled">("open");
  const [now, setNow] = useState(() => Date.now());
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [cancelError, setCancelError] = useState("");
  const cancelRequest = useApp((s) => s.cancelRequest);
  const removeRequest = useApp((s) => s.removeRequest);
  const highlightedIds = useHighlightedOrders();
  const boards = splitRequestBoards(all, now);
  const requests = board === "done" ? boards.done : board === "cancelled" ? boards.cancelled : boards.open;
  const openCount = boards.open.length;
  const doneCount = boards.done.length;
  const searching = requests.some((req) => (!req.status || req.status === "sent") && !searchStale(req.status, req.createdAt, now));
  const hunt = requests.find((req) => (!req.status || req.status === "sent") && !searchStale(req.status, req.createdAt, now));
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, []);
  function askCancel(id: string) {
    setCancelError("");
    setConfirmId(id);
  }
  async function confirmCancel(id: string) {
    setCancelError("");
    try {
      await cancelRequest(id);
      setConfirmId(null);
      setBoard("cancelled");
    } catch {
      setCancelError("تعذر إلغاء الطلب. تأكد من الإنترنت وأعد المحاولة.");
    }
  }

  return (
    <Shell>
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">طلباتي</h1>
        <Link to="/wallet" className="inline-flex h-10 items-center rounded-xl bg-[#10233d] px-3 text-xs font-bold text-white">
          محفظتي الرقمية
        </Link>
      </div>
      <CustomerReward />
      {activeRole === "captain" && officialIdStatus?.showWarning && (
        <div className="mt-3">
          <OfficialIdWarningBanner status={officialIdStatus} />
        </div>
      )}
      <CaptainHold />
      <div className="mt-3 grid grid-cols-3 gap-2">
        <button type="button" onClick={() => setBoard("open")} className={board === "open" ? "harfaa-tap h-12 rounded-2xl bg-[#10233d] text-sm font-bold text-white shadow-xs" : "harfaa-tap h-12 rounded-2xl bg-paper text-sm font-bold text-ink ring-1 ring-line"}>
          الجارية {openCount > 0 ? openCount : ""}
        </button>
        <button type="button" onClick={() => setBoard("done")} className={board === "done" ? "harfaa-tap h-12 rounded-2xl bg-[#10233d] text-sm font-bold text-white shadow-xs" : "harfaa-tap h-12 rounded-2xl bg-paper text-sm font-bold text-ink ring-1 ring-line"}>
          المنتهية {doneCount > 0 ? doneCount : ""}
        </button>
        <button type="button" onClick={() => setBoard("cancelled")} className={board === "cancelled" ? "harfaa-tap h-12 rounded-2xl bg-[#10233d] text-sm font-bold text-white shadow-xs" : "harfaa-tap h-12 rounded-2xl bg-paper text-sm font-bold text-ink ring-1 ring-line"}>
          الملغاة {boards.cancelled.length > 0 ? boards.cancelled.length : ""}
        </button>
      </div>
      {cancelError ? <p className="mt-3 text-sm font-bold text-[#9f1d1d]">{cancelError}</p> : null}
      {board === "open" && searching && hunt && (
      <div className="mt-4">
        <JobRadar
          found={false}
          km={RADAR_KM}
          caption={orderStatusLabel({ status: "sent", tradeId: hunt.tradeId })}
        />
      </div>
      )}

      {requests.length === 0 ? (
        <div className="mt-8 rounded-3xl bg-paper px-4 py-10 text-center ring-1 ring-line">
          <p className="font-bold">{board === "cancelled" ? "ما عندك طلبات ملغاة" : board === "done" ? "ما عندك طلبات منتهية" : "ما عندك طلبات جارية"}</p>
          <p className="mt-1 text-sm text-stone">{board === "done" ? "إذا اكتمل شغل، يستقر هنا." : "اختَر حرفة وأرسل وصف الشغل."}</p>
          <Link to="/" className="mt-4 inline-flex h-11 items-center rounded-xl bg-copper px-5 font-semibold text-on-copper">
            تصفّح الحِرف
          </Link>
        </div>
      ) : (
        <ul className="mt-5 grid gap-3">
          {requests.map((req, index) => {
            const trade = tradeById(req.tradeId);
            const city = cityById(req.cityId);
            const refused = req.status === "declined" || req.status === "cancelled";
            const terminal = req.status === "done" || refused;
            const canCancel = !terminal && req.status !== "working";
            const sealed =
              req.stage === "go" ||
              req.stage === "arrived" ||
              req.stage === "pay" ||
              req.stage === "work" ||
              req.status === "done" ||
              req.status === "arrived" ||
              req.status === "working";
            const asking = req.stage === "offer" && req.quote != null;
            const agreed = req.stage === "ask";
            const rideMeter = distanceFareTrade(req.tradeId);
            const timeMeter = !rideMeter && timedBill(trade?.unit ?? "", req.byTime);
            const stale = searchStale(req.status, req.createdAt, now);
            const state = refused ? orderStatusLabel({ ...req, role: "customer" }) : stale ? "انتهى البحث" : dealLabel({ ...req, role: "customer" });
            const inProgress = !refused && !stale && dealStatusOf(req) === "IN_PROGRESS";
            const tone = refused
              ? "bg-[#9f1d1d] text-white"
              : stale
              ? "bg-[#9f1d1d] text-white"
              : inProgress
              ? "work-flash bg-[#146c36] text-white"
              : req.status === "done" || sealed
              ? "bg-[#146c36] text-white"
              : "bg-[#f0c014] text-[#1c1712]";
            const highlights = req.customerRating ? loadRatingHighlights(req.id) : [];
            const fxPop = highlightedIds.has(req.id);
            return (
              <li
                key={req.id}
                style={{ animationDelay: `${Math.min(index, 6) * 40}ms` }}
                className={`harfaa-fade-up min-w-0 max-w-full overflow-hidden rounded-3xl bg-paper ${fxPop ? "harfaa-fx-card-pop ring-2 ring-[#f0c014]" : "ring-1 ring-line"}`}
              >
                <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${tone}`}>{state}</span>
                    {req.pinned && <span className="truncate text-xs font-bold text-[#0a524c]">· طلب فرعي</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-stone">{timeAgo(req.createdAt)}</span>
                    {canCancel && (
                      <ExitMark label="إلغاء" onClick={() => askCancel(req.id)} />
                    )}
                  </div>
                </div>
                <div className="px-4 py-3">
                  {canCancel && confirmId === req.id && (
                    <div className="mb-3 grid gap-2 rounded-2xl bg-[#9f1d1d]/10 p-3 ring-1 ring-[#9f1d1d]/30">
                      <p className="text-sm font-bold text-[#9f1d1d]">متأكد تريد تلغي الطلب؟</p>
                      <div className="grid grid-cols-2 gap-2">
                        <button type="button" onClick={() => void confirmCancel(req.id)} className="h-10 rounded-xl bg-[#9f1d1d] text-xs font-bold text-white">
                          نعم، ألغِ الطلب
                        </button>
                        <button type="button" onClick={() => setConfirmId(null)} className="h-10 rounded-xl bg-white text-xs font-bold text-ink ring-1 ring-line">
                          تراجع
                        </button>
                      </div>
                    </div>
                  )}
                  {(!req.status || req.status === "sent") && <OpenHunt id={req.id} status={req.status} createdAt={req.createdAt} />}
                  <div className="flex items-start gap-3">
                    {trade ? <TradeMark id={trade.id} icon={trade.icon} /> : null}
                    <div className="min-w-0 flex-1">
                      <h2 className="font-bold">{trade?.name ?? "حرفة"}</h2>
                      <p className="flex items-center gap-2 text-sm text-stone">
                        {req.makerPhoto ? <img src={req.makerPhoto} alt="" className="size-8 rounded-full object-cover" /> : null}
                        <span>{req.makerName ?? "طلب مفتوح"}{city?.name ? ` · ${city.name}` : ""}</span>
                      </p>
                      {req.note ? <p className="mt-1 line-clamp-2 text-xs leading-5 text-stone">{req.note}</p> : null}
                    </div>
                  </div>
                  {isTimedTrade(req.tradeId, req.byTime) && (
                    <div className="mt-2">
                      <TimedTradeBadge />
                    </div>
                  )}
                  {(req.offer ?? 0) > 0 && (
                    <p className="mt-2 inline-flex items-center gap-2 rounded-full bg-[#f0c014] px-2 py-1 text-xs font-bold text-[#1c1712]">
                      <AppMark captain className="size-7 rounded-lg ring-2 ring-[#1c1712]" />
                      الكابتن الذهبي · خصم {req.offer}٪
                    </p>
                  )}
                  {req.rig && <p className="mt-2 rounded-xl bg-[#e7f6ee] px-3 py-2 text-xs font-bold leading-5 text-[#10233d]">مركبة الكابتن للتحقق: {req.rig}</p>}
                  {asking && <CustomerPrice orderId={req.id} quote={req.quote ?? 0} bids={req.bids} />}
                  {sealed && shopVisit(req.tradeId, req.meet) && req.status !== "done" && (
                    <ReverseCustomerArrivalCard
                      orderId={req.id}
                      stage={req.stage}
                      workAt={req.workAt}
                      wazeUrl={wazeNav(validPoint(req.captainLat, req.captainLng) ?? cityPoint(req.cityId))}
                    />
                  )}
                  {req.stage === "arrived" && !req.workAt && !req.entry && !shopVisit(req.tradeId, req.meet) && (
                    <ArriveNotice onYes={() => useApp.getState().allowEntry(req.id)} />
                  )}
                  {req.status === "arrived" && !req.workAt && <ArrivalNote name={req.makerName || "الكابتن"} meter={rideMeter} />}
                  {req.status !== "done" && req.status !== "cancelled" && (req.status === "accepted" || req.status === "working" || req.stage === "go" || req.stage === "work" || req.stage === "arrived") && (
                    <div className="mt-3 grid gap-2">
                      {rideMeter ? (
                        <div className="rounded-2xl bg-[#10233d] px-4 py-3 text-white">
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-xs font-bold text-white/80">الكروة المتفق عليها</span>
                            <span className="due-flash rounded-xl px-3 py-1 text-lg font-bold tabular-nums">{iqd(req.quote ?? 0)}</span>
                          </div>
                          <p className="mt-1.5 text-xs text-white/80">الكروة ثابتة حسب المسافة والخوارزمية — لا تتغير مع الوقت.</p>
                        </div>
                      ) : timeMeter && req.workAt ? (
                        <>
                          <WorkMeter
                            banner="وقت العمل"
                            startedAt={req.workAt}
                            quote={req.quote ?? 0}
                            unit={billUnit(trade?.unit ?? "", req.byTime)}
                            pausedMs={req.pausedMs ?? 0}
                            pausedAt={req.pausedAt ?? 0}
                            cityId={req.cityId}
                          />
                          <VisitBill tradeId={req.tradeId} quote={req.quote ?? 0} />
                        </>
                      ) : (
                        <VisitBill tradeId={req.tradeId} quote={req.quote ?? 0} />
                      )}
                      {!shopVisit(req.tradeId, req.meet) && validPoint(req.lat, req.lng) && (
                        <div className="grid grid-cols-2 gap-2">
                          <a href={wazeNav(validPoint(req.lat, req.lng)!)} target="_blank" rel="noreferrer" className="flex h-10 items-center justify-center rounded-xl bg-[#146c36] text-sm font-bold text-white">
                            ويز
                          </a>
                          <a href={mapsNav(validPoint(req.lat, req.lng)!)} target="_blank" rel="noreferrer" className="flex h-10 items-center justify-center rounded-xl bg-white text-sm font-bold text-[#146c36] ring-1 ring-[#146c36]">
                            خرائط
                          </a>
                        </div>
                      )}
                      <LiveTrack
                        tradeId={req.tradeId}
                        status={req.status}
                        stage={req.stage}
                        captain={req.captainLat != null && req.captainLng != null ? { lat: req.captainLat, lng: req.captainLng } : null}
                        place={req.lat != null && req.lng != null ? { lat: req.lat, lng: req.lng } : null}
                        updatedAt={req.serverAt || req.syncedAt}
                      />
                    </div>
                  )}
                  {req.closing && req.status !== "done" && !req.customerEnd && (
                    <div className="mt-3 grid gap-2">
                      <p className="text-center text-sm font-bold">هل تم إنجاز الخدمة؟</p>
                      <button type="button" onClick={() => useApp.getState().agreeEnd(req.id)} className="h-12 rounded-xl bg-[#146c36] text-sm font-bold text-white">
                        نعم، تم إنجاز العمل
                      </button>
                      <button type="button" onClick={() => useApp.getState().keepWorking(req.id)} className="h-12 rounded-xl bg-white text-sm font-bold ring-1 ring-line">
                        لا، العمل لم يكتمل
                      </button>
                    </div>
                  )}
                  {req.life === "REVIEW" && req.status !== "done" && (
                    <p className="mt-3 rounded-2xl bg-[#fff4e5] px-3 py-3 text-sm font-bold text-[#1c1712]">الطلب يحتاج إلى معالجة. الخدمة ليست مكتملة.</p>
                  )}
                  {req.status === "done" && (req.earned != null && req.earned > 0 ? (
                    <p className="due-flash mt-2 rounded-2xl px-3 py-2 text-sm font-bold">استحقاق الكابتن حسب الوقت: {iqd(req.earned)}</p>
                  ) : (req.quote ?? 0) > 0 ? (
                    <p className="due-flash mt-2 rounded-2xl px-3 py-2 text-sm font-bold">سعر الاستحقاق النهائي: {iqd(req.quote ?? 0)}</p>
                  ) : null)}
                  {!refused && (req.makerPhone || req.makerId) && (
                    <OrderOnlinePay
                      orderId={req.id}
                      captainName={req.makerName || "الكابتن"}
                      captainPhone={req.makerPhone || req.makerId || ""}
                      suggestedAmount={Number(req.earned || req.quote || 0)}
                      paidOnline={req.paidOnline}
                      paidOnlineAmount={req.paidOnlineAmount}
                    />
                  )}
                  {req.status === "done" && !req.customerRating && (
                    <RateCaptain requestId={req.id} name={req.makerName || ""} title={trade?.group === "سائقو حافلات وسيارات" ? "تقييم السائق" : "تقييم الكابتن"} />
                  )}
                  {req.status === "cancelled" && !req.failReason.includes("الزبون:") && <CustomerFail requestId={req.id} />}
                  {req.status === "cancelled" && req.failReason.includes("الزبون:") && !req.customerRating && <RateCaptain requestId={req.id} name={req.makerName || ""} />}
                  {req.customerRating ? (
                    <div className="harfaa-chip-in mt-2.5 rounded-2xl bg-[#e8f7ee] px-3 py-2 text-start ring-1 ring-[#146c36]/20">
                      <p className="text-sm font-bold text-[#146c36]">
                        تقييمك {trade?.group === "سائقو حافلات وسيارات" ? "للسائق" : "للكابتن"}: <span className="text-[#d4a008]">{"★".repeat(req.customerRating)}</span>
                      </p>
                      {highlights.length > 0 && (
                        <p className="mt-0.5 text-xs font-medium text-[#3d6b52]">{highlights.join(" · ")}</p>
                      )}
                    </div>
                  ) : null}
                  {req.status === "done" && req.customerRating ? (
                    <Link to="/" className="harfaa-tap mt-3 flex h-12 items-center justify-center rounded-xl bg-[#10233d] text-sm font-bold text-white">
                      العودة للرئيسية
                    </Link>
                  ) : null}
                  {(req.status === "done" || req.status === "cancelled") && (
                    <Dispute id={req.id} role="customer" status={req.status} by={req.disputeBy} reason={req.disputeReason} state={req.disputeState} />
                  )}
                  {req.status !== "sent" && (
                    <DisputeGuardPanel
                      orderId={req.id}
                      role="customer"
                      phone={customerPhone}
                      quotedAmount={Number(req.earned || req.quote || 0)}
                    />
                  )}
                  {req.failReason && <p className="mt-1 text-sm text-stone">{req.failReason}</p>}
                  {!refused && req.status !== "done" && (
                    <div className="mt-3 flex gap-2">
                      <Link to="/chats" className="flex h-10 flex-1 items-center justify-center rounded-xl bg-[#10233d] text-xs font-bold text-white">
                        محادثة
                      </Link>
                      {req.makerPhone && req.status !== "sent" && telHref(req.makerPhone) ? (
                        <a href={telHref(req.makerPhone)} className="flex h-10 flex-1 items-center justify-center rounded-xl bg-[#146c36] text-xs font-bold text-white">
                          اتصال
                        </a>
                      ) : null}
                      {req.makerName && req.status !== "sent" && (
                        <a
                          href={waHref(req.receiverPhone || "", familyNote({ captain: req.makerName, trade: trade?.name ?? "حرفة", phone: req.makerPhone || "", rig: req.rig }))}
                          target="_blank"
                          rel="noreferrer"
                          className="flex h-10 flex-1 items-center justify-center rounded-xl bg-white text-xs font-bold text-[#146c36] ring-1 ring-[#146c36]"
                        >
                          واتساب
                        </a>
                      )}
                    </div>
                  )}
                  {terminal && (
                    <button type="button" onClick={() => removeRequest(req.id)} className="mt-2 h-11 w-full rounded-xl bg-white text-sm font-bold text-ink ring-1 ring-line">
                      حذف
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Shell>
  );
}

function OpenHunt({ id, status, createdAt }: { id: string; status?: string; createdAt: number }) {
  const [found, setFound] = useState(false);
  return (
    <>
      <OpenFound orderId={id} onFound={setFound} />
      {searchStale(status, createdAt) && !found && (
        <div className="mb-3">
          <EndedSearch orderId={id} />
        </div>
      )}
    </>
  );
}

function CustomerPrice({
  orderId,
  quote,
  bids,
}: {
  orderId: string;
  quote: number;
  bids?: { amount: number; by: "customer" | "captain"; at: number; kind: string }[];
}) {
  const lastBid = bids?.[bids.length - 1];
  const customerCountered = lastBid?.by === "customer" && lastBid.kind === "counter";
  const customerRejected = lastBid?.by === "customer" && lastBid.kind === "reject";
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const [open, setOpen] = useState(customerRejected);
  const [busy, setBusy] = useState(false);

  async function send(action: "accept" | "reject" | "rebid", next = 0) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const row = await settlePrice({
        data: { orderId, offerId: "", action, amount: action === "accept" ? quote : next, deviceKey: deviceKey() },
      });
      const cust = row && typeof row === "object" && "captain" in row ? row : null;
      useApp.setState((state) => ({
        requests: state.requests.map((item) =>
          item.id === orderId
            ? {
                ...item,
                status: "accepted",
                stage: cust?.stage === "ask" ? "ask" : "offer",
                quote: cust?.quote ?? (action === "rebid" ? next : item.quote),
                bids: cust?.bids ?? item.bids,
                makerName: cust?.captain?.name ?? item.makerName,
                makerPhone: cust?.captain?.phone ?? item.makerPhone,
                makerPhoto: cust?.captain?.photo ?? item.makerPhoto,
              }
            : item,
        ),
      }));
      if (action === "rebid") {
        setOpen(false);
        setAmount("");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر إرسال السعر");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 grid gap-2">
      {customerCountered ? (
        <p className="rounded-xl bg-[#123a66] px-3 py-2.5 text-sm font-bold text-white">
          اقترحت على الكابتن: {iqd(quote)} · بانتظار موافقته
        </p>
      ) : customerRejected ? (
        <p className="rounded-xl bg-[#9f1d1d]/10 px-3 py-2 text-sm font-bold text-[#9f1d1d]">
          رفضت السعر السابق · اقترح سعراً يناسبك
        </p>
      ) : (
        <p className="due-flash rounded-xl px-3 py-2 text-sm font-bold">عرض الكابتن: {iqd(quote)}</p>
      )}
      {error && <p className="text-sm font-bold text-[#9f1d1d]">{error}</p>}
      {!customerCountered && !customerRejected && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void send("accept")}
          className="h-12 rounded-xl bg-[#146c36] text-sm font-bold text-white disabled:opacity-50"
        >
          {busy ? "جارِ التأكيد..." : `موافق على ${iqd(quote)}`}
        </button>
      )}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => setOpen((value) => !value)}
          className="h-11 rounded-xl bg-[#123a66] text-xs font-bold text-white disabled:opacity-50"
        >
          {customerCountered ? "تعديل اقتراحي" : "اقتراح سعر ثاني"}
        </button>
        {!customerRejected && !customerCountered && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void send("reject")}
            className="h-11 rounded-xl bg-white text-xs font-bold text-[#9f1d1d] ring-1 ring-[#9f1d1d] disabled:opacity-50"
          >
            رفض السعر
          </button>
        )}
      </div>
      {open && (
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <input
            inputMode="numeric"
            value={amount}
            onChange={(event) => setAmount(event.target.value.replace(/[^\d]/g, "").slice(0, 6))}
            placeholder="مبلغك بالدينار (مثلاً 20000)"
            className="h-12 rounded-xl bg-sand px-3 text-sm font-semibold outline-none ring-1 ring-line"
          />
          <button
            type="button"
            disabled={busy || Number(amount) < 1000}
            onClick={() => void send("rebid", Number(amount))}
            className="h-12 rounded-xl bg-copper px-4 text-sm font-bold text-on-copper disabled:opacity-50"
          >
            إرسال
          </button>
        </div>
      )}
    </div>
  );
}

function ArriveNotice({ onYes }: { onYes: () => void }) {
  useEffect(() => {
    speakLine("لقد وصل الكابتن إلى موقعك");
  }, []);
  return (
    <div className="mt-3 grid gap-2">
      <p className="rounded-2xl bg-[#146c36] px-3 py-3 text-sm font-bold text-white">لقد وصل الكابتن إلى موقعك</p>
      <button type="button" onClick={onYes} className="h-12 rounded-xl bg-white text-sm font-bold text-[#146c36] ring-1 ring-[#146c36]">
        أؤكد وصول الكابتن
      </button>
    </div>
  );
}

function ArrivalNote({ name, meter }: { name: string; meter: boolean }) {
  useEffect(() => {
    speakLine(`لقد وصل الكابتن ${name} مع عدته وفريقه`);
  }, [name]);
  return <p className="mt-3 rounded-2xl bg-[#146c36] px-3 py-3 text-sm font-bold text-white">لقد وصل الكابتن {name} مع عدته وفريقه.{meter ? " العداد يفتح الآن." : ""}</p>;
}

function CustomerFail({ requestId }: { requestId: string }) {
  const [reason, setReason] = useState("");
  return (
    <div className="mt-3 grid gap-2">
      <p className="text-sm font-bold">اكتب سبب عدم نجاح العمل ثم أكّد</p>
      <textarea value={reason} onChange={(e) => setReason(e.target.value)} className="min-h-20 rounded-xl bg-sand px-3 py-2 text-sm outline-none ring-1 ring-line" />
      <button type="button" onClick={() => useApp.getState().noteFail(requestId, reason)} className="h-11 rounded-xl bg-[#1c1712] text-sm font-bold text-white">
        تأكيد السبب
      </button>
    </div>
  );
}
