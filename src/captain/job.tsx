import { Link, useNavigate } from "@tanstack/react-router";
import { Ban, Flag, MapPinned, Phone } from "lucide-react";
import { useEffect, useState } from "react";
import { Shell } from "@/components/shell";
import { cityPoint, tradeById } from "@/data/catalog";
import { speakLine } from "@/lib/chime";
import { telHref } from "@/lib/phone";
import { billUnit, iqd, meterDue, timedBill } from "@/lib/format";
import { distanceLabel, kmBetween, validPoint, wazeNav } from "@/lib/geo";
import { dealLabel, dealStatusOf } from "@/lib/deal";
import { distanceFareTrade } from "@/lib/order-status";
import { HomeReturn, WorkBoard } from "@/components/work-board";
import { WorkMeter } from "@/components/work-meter";
import { DealChat } from "@/components/deal-chat";
import { newMessageId } from "@/lib/chat-message";
import { captainDeviceKey, deviceKey } from "@/lib/device-key";
import { pushJobMessage } from "@/lib/job-chat";
import { settlePrice } from "@/lib/match-api";
import { Dispute } from "@/components/dispute";
import { DisputeGuardPanel } from "@/components/dispute-guard-panel";
import { isBookingTrade, shopVisit } from "@/lib/visit";
import { VisitBill } from "@/components/visit-bill";
import { familyNote, waHref } from "@/lib/whatsapp";
import { WHEN_OPTIONS, useApp, type CaptainJob } from "@/lib/store";
import { isTimedTrade, TimedTradeBadge } from "@/lib/timed-trade";
import { ReverseCaptainArrivalPanel } from "@/components/reverse-arrival-alert";
import { InteractiveStarRow } from "@/components/rate-captain";
import { ratingLevelFor } from "@/lib/rating-ux";

export function CaptainJobDetail({ id }: { id: string }) {
  const job = useApp((s) => s.captainJobs.find((item) => item.id === id));

  if (!job) {
    return (
      <Shell>
        <p className="text-stone">هذا الطلب غير موجود.</p>
        <Link to="/captain/jobs" className="mt-3 inline-flex font-semibold text-copper">
          كل الطلبات
        </Link>
      </Shell>
    );
  }

  return (
    <Shell>
      <Link to="/captain/jobs" className="text-sm font-semibold text-copper">
        كل الطلبات
      </Link>
      <CaptainActivePanel job={job} />
    </Shell>
  );
}

export function CaptainActivePanel({ job, embedded = false, onDoneNavigate }: { job: CaptainJob; embedded?: boolean; onDoneNavigate?: () => void }) {
  const captain = useApp((s) => s.captain);
  const here = useApp((s) => s.here);
  const confirmYes = useApp((s) => s.confirmYes);
  const askClose = useApp((s) => s.askClose);
  const completeJob = useApp((s) => s.completeJob);
  const pauseWork = useApp((s) => s.pauseWork);
  const payWorkFee = useApp((s) => s.payWorkFee);
  const signalArrival = useApp((s) => s.signalArrival);
  const rateCustomer = useApp((s) => s.rateCustomer);
  const [stars, setStars] = useState(0);
  const [bad, setBad] = useState(false);
  const navigate = useNavigate();
  const breakDeal = useApp((s) => s.breakDeal);
  const setMeet = useApp((s) => s.setMeet);
  const [sealed, setSealed] = useState(false);
  const heard = useState("");
  const cueHeard = heard[0];
  const setCueHeard = heard[1];

  useEffect(() => {
    const cue = job?.cue ?? "";
    if (!cue.startsWith("ز:") || cue === cueHeard) return;
    setCueHeard(cue);
    speakLine(cue.slice(2));
  }, [job?.cue, cueHeard, setCueHeard]);

  useEffect(() => {
    if (!job || job.status !== "accepted" || job.stage !== "work" || job.closing || job.life === "CAPTAIN_COMPLETED") return;
    const timer = window.setInterval(() => useApp.getState().repostJob(job.id), 3000);
    return () => window.clearInterval(timer);
  }, [job?.id, job?.status, job?.stage, job?.closing, job?.life]);

  const trade = tradeById(job.tradeId || captain?.tradeId || "");
  const when = WHEN_OPTIONS.find((item) => item.id === job.when)?.label ?? "";
  const house = job.lat != null && job.lng != null ? { lat: job.lat, lng: job.lng } : null;
  const suggested = job.quote ?? trade?.base ?? captain?.price ?? 0;
  const stage = job.stage ?? (job.status === "accepted" ? "confirm" : "confirm");
  const quote = job.quote ?? suggested;
  const shop = shopVisit(job.tradeId, job.meet);
  const passenger = distanceFareTrade(job.tradeId || captain?.tradeId || "");
  const timed = !passenger && timedBill(trade?.unit ?? "", job.byTime);
  const boarded = passenger && job.status === "accepted" && stage === "work" && Boolean(job.workAt);
  const orderId = job.requestId ?? (job.id.startsWith("jr") ? job.id.slice(1) : "");
  const sectionClass = embedded
    ? "box-border grid min-w-0 max-w-full grid-cols-1 gap-3 overflow-x-hidden"
    : "mt-4 box-border grid min-w-0 max-w-full grid-cols-1 gap-3 overflow-x-hidden rounded-3xl bg-paper p-4 ring-1 ring-line";

  return (
    <>
      {job.status === "new" && (
        <section className={sectionClass}>
          <p className="text-sm font-bold text-copper">طلب جديد</p>
          <h1 className="mt-1 text-2xl font-bold">{trade?.name ?? "حرفة جديدة"}</h1>
          <p className="mt-2 text-sm leading-6">القبول من عرض الرادار فقط. هذه البطاقة لا توافق على الطلب.</p>
        </section>
      )}

      {job.status === "cancelled" && (
        <section className={embedded ? "rounded-2xl bg-[#9f1d1d] p-3.5 text-white" : "mt-4 rounded-3xl bg-[#9f1d1d] p-4 text-white"}>
          <p className="text-lg font-bold">لم يتم الاتفاق</p>
          <p className="mt-1 text-sm text-white/85">انتهى كل شيء بين الطرفين. ما انخصم أي مبلغ، وانقطع المسار والاتصال.</p>
          {job.requestId && (
            <Dispute id={job.requestId} role="captain" status={job.status} by={job.disputeBy} reason={job.disputeReason} state={job.disputeState} />
          )}
        </section>
      )}

      {job.status !== "new" && job.status !== "declined" && job.status !== "cancelled" && job.status !== "done" && !boarded && (
        <section className={sectionClass}>
          {stage !== "ask" && !embedded && (
            <div>
              <h1 className="text-xl font-bold">{job.customerName || "الزبون"}</h1>
              <p className="mt-1 text-sm text-stone">
                {trade?.name}
                {job.phone ? ` · ${job.phone}` : ""}
                {when ? ` · ${when}` : ""}
              </p>
              {quote > 0 && <p className="due-flash mt-2 inline-block w-fit rounded-xl px-3 py-1.5 text-sm font-bold">المبلغ {iqd(quote)}</p>}
              <p className={dealStatusOf(job) === "IN_PROGRESS" ? "work-flash mt-2 inline-block w-fit rounded-full px-3 py-1 text-sm font-bold" : "mt-1 text-sm font-bold text-[#123a66]"}>{dealLabel({ ...job, role: "captain" })}</p>
              {isTimedTrade(job.tradeId, job.byTime) && (
                <div className="mt-2">
                  <TimedTradeBadge />
                </div>
              )}
              {job.note && <p className="mt-2 line-clamp-3 whitespace-pre-line text-sm leading-6">{job.note}</p>}
            </div>
          )}
          {stage !== "ask" && embedded && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className={dealStatusOf(job) === "IN_PROGRESS" ? "work-flash inline-block w-fit rounded-full px-3 py-1 text-xs font-bold" : "text-xs font-bold text-[#123a66]"}>
                {dealLabel({ ...job, role: "captain" })}
              </p>
              {quote > 0 && <span className="due-flash rounded-xl px-2.5 py-1 text-xs font-bold">{iqd(quote)}</span>}
            </div>
          )}
          {isBookingTrade(job.tradeId) && job.requestId && stage === "confirm" && (
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setMeet(job.requestId!, "shop")} className={job.meet === "shop" ? "harfaa-tap h-12 rounded-2xl bg-[#123a66] text-xs font-bold text-white" : "harfaa-tap h-12 rounded-2xl bg-white text-xs font-bold text-ink ring-1 ring-line"}>
                الزبون يأتي إليّ (معكوس)
              </button>
              <button type="button" onClick={() => setMeet(job.requestId!, "captain")} className={job.meet !== "shop" ? "harfaa-tap h-12 rounded-2xl bg-[#146c36] text-xs font-bold text-white" : "harfaa-tap h-12 rounded-2xl bg-white text-xs font-bold text-ink ring-1 ring-line"}>
                أذهب إلى موقع الزبون
              </button>
            </div>
          )}
          {stage !== "ask" && telHref(job.phone) && (
            <a href={telHref(job.phone)} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-paper font-bold text-[#146c36] ring-1 ring-[#146c36]">
              <Phone className="size-5" />
              اتصال بالزبون
            </a>
          )}
          {(stage === "confirm" || stage === "offer") && (
            <CaptainOfferReply job={job} captainPhone={captain?.phone ?? ""} />
          )}
          {stage === "ask" && (
            <Agreement
              name={job.customerName || "الزبون"}
              phone={job.phone}
              trade={trade?.name ?? "حرفة"}
              note={job.note}
              quote={quote}
              tradeId={job.tradeId}
              receiverName={job.receiverName}
              receiverPhone={job.receiverPhone}
              captainName={captain?.name || "كابتن حرفة"}
              captainPhone={captain?.phone || ""}
              from={here}
              place={(job.pinned ? validPoint(job.lat, job.lng) : null) ?? validPoint(job.deviceLat, job.deviceLng) ?? validPoint(job.lat, job.lng)}
              onGo={() => confirmYes(job.id)}
              onCancel={() => breakDeal(job.id)}
            />
          )}
          {stage === "go" && !shop && (
            <div className="grid gap-2">
              <p className="text-center text-sm font-bold text-[#146c36]">{passenger ? "إلى موقع الزبون، ثم لقد وصلت. العداد لا يبدأ إلا بعد ركب الزبون" : "إلى موقع الزبون، ثم لقد وصلت."}</p>
              <a href={(() => { const spot = (job.pinned ? validPoint(job.lat, job.lng) : null) ?? validPoint(job.deviceLat, job.deviceLng) ?? validPoint(job.lat, job.lng); return spot ? wazeNav(spot) : "#"; })()} target="_blank" rel="noreferrer" className="flex h-12 items-center justify-center rounded-xl bg-[#146c36] font-bold text-white">
                إلى موقع الزبون عبر ويز
              </a>
              <button
                type="button"
                onClick={() => {
                  signalArrival(job.id);
                  if (!job.requestId) return;
                  void (captain?.phone ? captainDeviceKey(captain.phone) : Promise.resolve(deviceKey()))
                    .then((key) =>
                      pushJobMessage({
                        data: { id: newMessageId(), jobId: job.requestId!, sender: "captain", kind: "text", body: "لقد وصلت", deviceKey: key },
                      }),
                    )
                    .catch(() => undefined);
                }}
                className="h-12 rounded-xl bg-white font-bold text-[#146c36] ring-1 ring-[#146c36]"
              >
                لقد وصلت
              </button>
            </div>
          )}
          {stage === "arrived" && !shop && passenger && (
            <div className="grid gap-2">
              <p className="text-center text-sm font-bold text-[#146c36]">اضغط ركب الزبون ليبدأ العداد وويز عند الطرفين</p>
              <button
                type="button"
                onClick={() => {
                  payWorkFee(job.id);
                  const dest = house ?? cityPoint(job.cityId);
                  window.open(wazeNav(dest), "_blank", "noopener,noreferrer");
                }}
                className="h-12 rounded-xl bg-[#146c36] font-bold text-white"
              >
                ركب الزبون
              </button>
            </div>
          )}
          {(stage === "go" || stage === "arrived") && shop && (
            <ReverseCaptainArrivalPanel
              jobId={job.id}
              stage={stage}
              customerName={job.customerName}
              cue={job.cue}
              onConfirmArrival={() => payWorkFee(job.id)}
            />
          )}
          {stage === "arrived" && !passenger && !shop && (
            job.entry ? (
              <button type="button" onClick={() => payWorkFee(job.id)} className="h-12 w-full rounded-xl bg-[#146c36] font-bold text-white">
                بدء العمل
              </button>
            ) : (
              <p className="text-center text-sm font-bold text-[#146c36]">أكّد الزبون وصولك ليظهر بدء العمل</p>
            )
          )}
          {job.life === "REVIEW" && job.status === "accepted" && (
            <p className="rounded-xl bg-[#fff4e5] px-3 py-3 text-center text-sm font-bold text-[#1c1712]">الطلب يحتاج إلى معالجة. الخدمة ليست مكتملة.</p>
          )}
          {passenger && shop && (stage === "go" || stage === "arrived" || stage === "fee" || stage === "pay") && (
            <button type="button" onClick={() => payWorkFee(job.id)} className="h-12 w-full rounded-xl bg-[#0e4a25] font-bold text-white">
              وصل الزبون وابدأ العداد
            </button>
          )}
          {stage !== "ask" && (
            <button type="button" onClick={() => breakDeal(job.id)} className="mt-1 h-11 w-full text-sm font-bold text-[#9f1d1d]">
              إلغاء الاتفاق
            </button>
          )}
          {job.requestId && <DealChat jobId={job.requestId} role="captain" compact={embedded} />}
        </section>
      )}

      {boarded && job.workAt && (
        <section className={sectionClass}>
          {!embedded && (
            <div>
              <h1 className="text-xl font-bold">{job.customerName || "الزبون"}</h1>
              <p className="mt-1 text-sm text-stone">{trade?.name}{job.phone ? ` · ${job.phone}` : ""}</p>
            </div>
          )}
          <div className="rounded-2xl bg-[#10233d] px-4 py-3 text-white">
            <p className="work-flash mb-2 rounded-xl px-3 py-1.5 text-center text-sm font-bold">
              {job.tradeId === "kia-cargo" ? "جارٍ النقل بكيا حمل" : "جار توصيل الزبون"}
            </p>
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-white/75">الكروة المتفق عليها</p>
              <p className="due-flash inline-block rounded-xl px-3 py-1 text-2xl font-bold tabular-nums">{iqd(job.quote ?? 0)}</p>
            </div>
            <p className="mt-2 text-xs text-white/80">الكروة ثابتة حسب المسافة والخوارزمية — لا تتغير مع الوقت.</p>
          </div>
          <a href={wazeNav(house ?? cityPoint(job.cityId))} target="_blank" rel="noreferrer" className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#146c36] font-bold text-white">
            <MapPinned className="size-5" />
            الوجهة
          </a>
          {job.requestId && <DealChat jobId={job.requestId} role="captain" compose compact={embedded} />}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => breakDeal(job.id)} className="grid h-16 place-items-center rounded-2xl bg-[#9f1d1d] text-white">
              <Ban className="size-5" />
              <span className="text-xs font-bold">إلغاء الرحلة</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSealed(true);
                completeJob(job.id);
              }}
              className={sealed ? "grid h-16 place-items-center rounded-2xl bg-[#146c36] text-white" : "grid h-16 place-items-center rounded-2xl bg-[#f0c014] text-[#1c1712]"}
            >
              <Flag className="size-5" />
              <span className="text-xs font-bold">{sealed ? "تم الإنهاء" : "إنهاء الرحلة"}</span>
            </button>
          </div>
        </section>
      )}

      {job.status === "accepted" && stage === "work" && job.workAt && !passenger && (
        <div className="mt-3 grid gap-2">
          <p className="work-flash rounded-xl px-3 py-3 text-center text-sm font-bold">جار تنفيذ الخدمة · قيد التنفيذ</p>
          {timed && (
            <WorkMeter
              banner="وقت العمل"
              startedAt={job.workAt}
              quote={job.quote ?? 0}
              unit={billUnit(trade?.unit ?? "", job.byTime)}
              pausedMs={job.pausedMs ?? 0}
              pausedAt={job.pausedAt ?? 0}
              cityId={job.cityId}
            />
          )}
          <WorkBoard
            startedAt={job.workAt}
            quote={job.quote ?? 0}
            unit={billUnit(trade?.unit ?? "ساعة", job.byTime !== false)}
            cityId={job.cityId}
            pausedMs={job.pausedMs ?? 0}
            pausedAt={job.pausedAt ?? 0}
            waiting={Boolean(job.closing)}
            control
            onPause={() => pauseWork(job.id)}
            onFinish={() => askClose(job.id)}
            meter={false}
          />
          <a href={wazeNav(here ?? house ?? cityPoint(job.cityId))} target="_blank" rel="noreferrer" className="flex h-12 items-center justify-center rounded-xl bg-[#33ccff] font-bold text-[#10233d]">
            موقعك الآن على ويز
          </a>
        </div>
      )}

      {job.status === "done" && (
        <div className={embedded ? "harfaa-fade-up mt-2 rounded-2xl bg-[#146c36] p-3.5 text-white" : "harfaa-fade-up mt-4 rounded-3xl bg-[#146c36] p-4 text-white"}>
          <p className="font-semibold">تم العمل بنجاح.</p>
          {passenger && job.quote != null && job.quote > 0 ? (
            <div className="mt-2 rounded-2xl bg-white/15 p-3 text-white">
              <p className="text-sm font-bold">ملخص الكروة الثابتة</p>
              <p className="due-flash mt-1.5 inline-block rounded-xl px-3 py-1.5 text-lg font-bold">
                الكروة كاملة: {iqd(job.earned ?? job.quote)}
              </p>
            </div>
          ) : job.quote != null && job.quote > 0 ? (
            <p className="due-flash mt-2 rounded-2xl px-3 py-2.5 text-lg font-bold">
              استحقاقك {iqd(job.earned ?? (job.workAt ? meterDue(job.quote, billUnit(trade?.unit ?? "", job.byTime), job.workAt, job.syncedAt ?? Date.now(), job.pausedMs ?? 0, 0).money : job.quote))}
            </p>
          ) : null}
          {job.rating ? (
            <p className="mt-2 text-lg font-bold">تقييم هذه الرحلة: {"★".repeat(job.rating)}</p>
          ) : (
            <p className="mt-2 text-sm text-white/80">بانتظار تقييم الزبون لهذه الرحلة.</p>
          )}
          {(captain?.ratingCount ?? 0) > 0 && (
            <p className="mt-1 text-sm font-bold">معدلك: {(captain?.rating ?? 0).toFixed(1)} من {captain?.ratingCount} رحلة</p>
          )}
          {job.guestRating ? (
            <p className="mt-2 text-sm font-bold">تقييمك للزبون: {"★".repeat(job.guestRating)} والمكافأة نزلت للطرفين</p>
          ) : (
            <div className="mt-3 rounded-2xl bg-white/10 p-3 ring-1 ring-white/15">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold">قيّم الزبون بعد الرحلة</p>
                {stars > 0 && (
                  <span key={`guest-${stars}`} className="harfaa-chip-in text-xs font-extrabold text-[#f0c014]">
                    {ratingLevelFor(stars)?.word ?? `${stars}/5`}
                  </span>
                )}
              </div>
              <div className="mt-2.5">
                <InteractiveStarRow value={stars} onChange={setStars} dark compact />
              </div>
              <button
                type="button"
                disabled={stars < 1}
                onClick={() => {
                  rateCustomer(job.id, stars);
                  if (stars <= 2) {
                    setBad(true);
                    return;
                  }
                  if (onDoneNavigate) onDoneNavigate();
                  else void navigate({ to: "/captain" });
                }}
                className="harfaa-tap mt-3 h-11 w-full rounded-xl bg-white px-4 text-sm font-bold text-[#146c36] disabled:opacity-40"
              >
                {stars > 0 ? `إرسال التقييم (${ratingLevelFor(stars)?.word ?? stars})` : "اختر التقييم أولاً"}
              </button>
            </div>
          )}
          {job.guestRating != null && !embedded ? <HomeReturn to="/captain" label="العودة للرئيسية" /> : null}
          {job.requestId && (bad || (job.guestRating != null && job.guestRating <= 2) || job.disputeState) ? (
            <Dispute id={job.requestId} role="captain" status={job.status} by={job.disputeBy} reason={job.disputeReason} state={job.disputeState} />
          ) : null}
        </div>
      )}
      {job.status === "declined" && <p className="mt-4 rounded-3xl bg-[#9f1d1d] p-4 font-semibold text-white">تم رفض الطلب.</p>}
      {orderId && job.status !== "new" && job.status !== "declined" && captain?.phone && (
        <DisputeGuardPanel
          orderId={orderId}
          role="captain"
          phone={captain.phone}
          quotedAmount={Number(job.earned ?? job.quote ?? 0)}
          dark={job.status === "done" || job.status === "cancelled"}
        />
      )}
    </>
  );
}

function Agreement({
  name,
  phone,
  trade,
  note,
  quote,
  tradeId,
  receiverName,
  receiverPhone,
  captainName,
  captainPhone,
  from,
  place,
  onGo,
  onCancel,
}: {
  name: string;
  phone: string;
  trade: string;
  note: string;
  quote: number;
  tradeId: string;
  receiverName?: string;
  receiverPhone?: string;
  captainName: string;
  captainPhone: string;
  from: { lat: number; lng: number } | null;
  place: { lat: number; lng: number } | null;
  onGo: () => void;
  onCancel: () => void;
}) {
  const km = from && place ? kmBetween(from, place) : null;
  const lines = note.split("\n").map((line) => line.trim()).filter(Boolean);
  const call = telHref(receiverPhone || phone);
  const waze = place ? wazeNav(place) : "";
  return (
    <div className="box-border grid min-w-0 max-w-full gap-3 overflow-x-hidden">
      <p className="w-fit rounded-full bg-[#146c36] px-3 py-1 text-xs font-bold text-white">تم الاتفاق على تنفيذ الخدمة</p>
      <div className="flex min-w-0 items-center justify-between gap-2">
        <p className="min-w-0 truncate font-bold">{name}</p>
        <p className="shrink-0 whitespace-nowrap text-sm font-bold" dir="ltr">{phone}</p>
      </div>
      <div className="flex min-w-0 items-center justify-between gap-2">
        <p className="min-w-0 truncate text-sm font-bold">{trade}</p>
        <p className="due-flash shrink-0 whitespace-nowrap rounded-xl px-2.5 py-1 text-base font-bold">{iqd(quote)}</p>
      </div>
      <VisitBill tradeId={tradeId} quote={quote} />
      {receiverName || receiverPhone ? (
        <p className="text-sm font-bold">المستلم: {receiverName || "صاحب الموقع"}{receiverPhone ? ` · ${receiverPhone}` : ""}</p>
      ) : null}
      <ul className="grid min-w-0 gap-1 text-sm leading-5">
        {lines.map((line) => (
          <li key={line} className="break-words">• {line}</li>
        ))}
      </ul>
      <p className="text-sm font-bold">{km == null ? "المسافة تظهر عند توفر الموقع" : `المسافة ${distanceLabel(km)}`}</p>
      {waze ? (
        <a
          href={waze}
          target="_blank"
          rel="noreferrer"
          onClick={() => onGo()}
          className="flex h-12 w-full items-center justify-center rounded-xl bg-[#146c36] text-sm font-bold text-white"
        >
          التوجه إلى الزبون (ويز)
        </a>
      ) : (
        <button type="button" disabled className="h-12 w-full rounded-xl bg-[#146c36] text-sm font-bold text-white opacity-40">
          التوجه إلى الزبون (ويز)
        </button>
      )}
      <div className="grid min-w-0 grid-cols-2 gap-2">
        {call ? (
          <a href={call} className="flex h-10 min-w-0 items-center justify-center rounded-xl bg-white text-sm font-bold text-[#146c36] ring-1 ring-[#146c36]">
            {receiverPhone ? "اتصال بالمستلم" : "اتصال بالزبون"}
          </a>
        ) : (
          <button type="button" disabled className="h-10 min-w-0 rounded-xl text-sm font-bold text-stone ring-1 ring-line">
            اتصال بالزبون
          </button>
        )}
        <button type="button" onClick={onCancel} className="h-10 min-w-0 rounded-xl bg-white text-sm font-bold text-[#9f1d1d] ring-1 ring-[#9f1d1d]">
          إلغاء الاتفاق
        </button>
      </div>
      <a
        href={waHref(receiverPhone || "", familyNote({ captain: captainName, trade, phone: captainPhone }))}
        target="_blank"
        rel="noreferrer"
        className="flex h-10 w-full items-center justify-center rounded-xl bg-white text-sm font-bold text-[#146c36] ring-1 ring-[#146c36]"
      >
        إرسال هوية الوصول عبر واتساب
      </a>
    </div>
  );
}

function FareSlip({
  quote,
  unit,
  startedAt,
  endedAt,
  pausedMs,
  cityId,
  earned,
}: {
  quote: number;
  unit: string;
  startedAt: number;
  endedAt: number;
  pausedMs: number;
  cityId: string;
  earned?: number | null;
}) {
  const due = meterDue(quote, unit, startedAt, endedAt, pausedMs, 0, cityId);
  return (
    <div className="mt-3 grid gap-1 text-sm">
      <p className="text-lg font-bold">ملخص الكروة</p>
      <p>الوقت: {due.clock}</p>
      <p>الأجرة: {iqd(due.rate)} لكل {due.per}</p>
      {due.factor > 1 ? <p>زحام بغداد: {due.rush ? "ذروة" : "خفيف"} · ×{due.factor}</p> : null}
      <p className="due-flash mt-1 inline-block rounded-xl px-3 py-1.5 text-lg font-bold">الكروة كاملة: {iqd(earned ?? due.money)}</p>
    </div>
  );
}

function CaptainOfferReply({ job, captainPhone }: { job: CaptainJob; captainPhone: string }) {
  const lastBid = job.bids?.[job.bids.length - 1];
  const customerCountered = lastBid?.by === "customer" && lastBid.kind === "counter";
  const customerRejected = lastBid?.by === "customer" && lastBid.kind === "reject";
  const [openCounter, setOpenCounter] = useState(customerRejected);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const orderId = job.requestId ?? job.id.replace(/^j/, "");
  const quote = Math.round(Number(job.quote) || 0);

  async function send(action: "agree" | "counter", nextAmount = 0) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const key = captainPhone ? await captainDeviceKey(captainPhone) : deviceKey();
      const row = await settlePrice({
        data: {
          orderId,
          offerId: "",
          action,
          amount: action === "agree" ? quote : nextAmount,
          deviceKey: key,
        },
      });
      const finalQuote = action === "agree" ? quote : nextAmount;
      const bid = { amount: finalQuote, by: "captain" as const, at: Date.now(), kind: action === "agree" ? ("agree" as const) : ("counter" as const) };
      useApp.setState((state) => ({
        captainJobs: state.captainJobs.map((item) =>
          item.id === job.id
            ? {
                ...item,
                stage: action === "agree" ? "ask" : "offer",
                quote: finalQuote,
                bids: [...(item.bids ?? []), bid],
                syncedAt: Date.now(),
              }
            : item,
        ),
      }));
      if (row && typeof row === "object" && "offer" in row && row.offer?.revealed) {
        setOpenCounter(false);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر إرسال السعر.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-2 rounded-2xl bg-[#f4f8fc] p-3 text-[#10233d] ring-1 ring-[#8eb4d4]">
      {customerCountered ? (
        <p className="text-sm font-bold text-[#123a66]">
          الزبون اقترح سعراً جديداً: {iqd(quote)}
        </p>
      ) : customerRejected ? (
        <p className="text-sm font-bold text-[#9f1d1d]">
          الزبون رفض السعر السابق ({iqd(lastBid?.amount ?? quote)}). اقترح سعراً بديلاً أو اعتذر.
        </p>
      ) : (
        <p className="text-sm font-bold text-[#123a66]">
          {quote >= 1000 ? `بانتظار موافقة الزبون على ${iqd(quote)}` : "السعر لم يُغلق بعد. حدد سعراً واضحاً."}
        </p>
      )}
      {error && <p className="text-xs font-bold text-[#9f1d1d]">{error}</p>}
      <div className="flex min-w-0 flex-wrap gap-2">
        {customerCountered && quote >= 1000 && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void send("agree")}
            className="h-11 min-w-[140px] flex-1 rounded-xl bg-[#146c36] px-3 text-sm font-bold text-white disabled:opacity-50"
          >
            {busy ? "جارِ التأكيد..." : `أوافق على ${iqd(quote)}`}
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => setOpenCounter((v) => !v)}
          className="h-11 shrink-0 rounded-xl bg-[#123a66] px-4 text-sm font-bold text-white disabled:opacity-50"
        >
          {customerCountered || customerRejected ? "أقترح سعراً آخر" : "تعديل السعر"}
        </button>
      </div>
      {openCounter && (
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-2">
          <input
            inputMode="numeric"
            value={amount}
            onChange={(event) => setAmount(event.target.value.replace(/[^\d]/g, "").slice(0, 6))}
            placeholder="السعر بالدينار (مثلاً 25000)"
            className="h-11 w-full min-w-0 rounded-xl bg-white px-3 text-sm font-semibold text-[#10233d] outline-none ring-1 ring-line focus:ring-copper"
          />
          <button
            type="button"
            disabled={busy || Number(amount) < 1000}
            onClick={() => void send("counter", Number(amount))}
            className="h-11 shrink-0 rounded-xl bg-copper px-4 text-sm font-bold text-on-copper disabled:opacity-50"
          >
            إرسال
          </button>
        </div>
      )}
    </div>
  );
}
