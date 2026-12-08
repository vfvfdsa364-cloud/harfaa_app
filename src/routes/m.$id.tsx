import { createFileRoute, Link } from "@tanstack/react-router";
import { BadgeCheck, Bookmark, ChevronRight, Clock, MapPin } from "lucide-react";
import { ExitMark } from "@/components/exit-mark";
import { useState, type ReactNode } from "react";
import { Availability, Monogram, Stars } from "@/components/maker-card";
import { PayDialog } from "@/components/pay-dialog";
import { RequestDialog } from "@/components/request-dialog";
import { Shell } from "@/components/shell";
import { RegisterCard, useRegistered } from "@/components/register-dialog";
import { TradeMark } from "@/components/trade-mark";
import { CaptainMap } from "@/components/captain-map";
import { cityById, makerById, tradeById } from "@/data/catalog";
import { wazeFollow } from "@/lib/geo";
import { telHref } from "@/lib/phone";
import { arNum, iqd, yearsLabel } from "@/lib/format";
import { cn } from "@/lib/cn";
import { useApp } from "@/lib/store";
import { isTimedTrade, TimedTradeBadge } from "@/lib/timed-trade";

export const Route = createFileRoute("/m/$id")({
  component: MakerPage,
});

function MakerPage() {
  const { id } = Route.useParams();
  const maker = makerById(id);
  const trade = maker ? tradeById(maker.tradeId) : undefined;
  const city = maker ? cityById(maker.cityId) : undefined;
  const saved = useApp((s) => (maker ? s.saved.includes(maker.id) : false));
  const toggle = useApp((s) => s.toggleSaved);
  const locate = useApp((s) => s.locate);
  const locating = useApp((s) => s.locating);
  const locateError = useApp((s) => s.locateError);
  const [open, setOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [closed, setClosed] = useState<string[]>([]);
  const registered = useRegistered();
  const openGate = useApp((s) => s.openGate);

  if (!maker || !trade || !city || maker.demo) {
    return (
      <Shell>
        <p className="text-stone">{maker?.demo ? "هذا الاسم غير حقيقي وقد أُزيل." : "هذا الحرفي غير موجود."}</p>
        <Link to="/" className="mt-3 inline-flex font-semibold text-copper">
          رجوع للرئيسية
        </Link>
      </Shell>
    );
  }

  if (!registered) {
    return (
      <Shell>
        <RegisterCard />
      </Shell>
    );
  }

  function startPay() {
    if (!useApp.getState().phone || !registered) {
      openGate();
      return;
    }
    setPayOpen(true);
  }

  async function openMap() {
    const point = await locate(true);
    if (!point || !maker) return;
    window.open(wazeFollow(point, { lat: maker.lat, lng: maker.lng }), "_blank", "noopener,noreferrer");
  }

  return (
    <Shell docked>
      <Link to="/c/$id" params={{ id: trade.id }} className="inline-flex items-center gap-1 text-sm font-medium text-stone">
        <ChevronRight className="size-4" />
        {trade.name}
      </Link>

      <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div>
          <div className="flex items-start gap-4">
            <Monogram name={maker.name} large />
            <div className="min-w-0">
              <h1 className="text-2xl font-bold">{maker.name}</h1>
              <p className="mt-1 inline-flex items-center gap-2 text-stone">
                <TradeMark id={trade.id} icon={trade.icon} size="sm" />
                {trade.name}
              </p>
              <p className="mt-1 inline-flex items-center gap-1 text-sm text-stone">
                <MapPin className="size-4 text-copper" />
                {maker.area}، {city.name}
              </p>
              {isTimedTrade(trade.id) && (
                <div className="mt-2">
                  <TimedTradeBadge compact />
                </div>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void openMap()}
                  disabled={locating}
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-sand px-4 text-sm font-semibold disabled:opacity-60"
                >
                  <MapPin className="size-4 text-copper" />
                  افتح الخريطة
                </button>
                <a
                  href={telHref(maker.phone)}
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#146c36] px-4 text-sm font-semibold text-white"
                >
                  اتصال
                </a>
              </div>
              {locateError && <p className="mt-2 text-xs text-stone">{locateError}</p>}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Availability available={maker.available} />
                {maker.verified && (
                  <span className="inline-flex h-7 items-center gap-1 rounded-full bg-palm-soft px-2.5 text-xs font-semibold text-palm">
                    <BadgeCheck className="size-4" />
                    ثقة الزبائن
                  </span>
                )}
              </div>
            </div>
          </div>

          <dl className="mt-5 grid grid-cols-3 gap-2">
            <Stat label="الخبرة" value={yearsLabel(maker.years)} />
            <Stat label="التقييم" value={arNum(maker.rating, 1)} extra={<Stars value={maker.rating} />} />
            <Stat label="شغل منجز" value={arNum(maker.jobs)} />
          </dl>

          <p className="mt-4 text-sm md:hidden">
            يبدأ من <span className="text-lg font-bold">{iqd(maker.price)}</span>
            <span className="text-stone"> / {trade.unit}</span>
          </p>

          {!closed.includes("skills") && (
            <>
              <div className="mt-6 flex items-center justify-between gap-2">
                <h2 className="font-bold">يشغّل</h2>
                <ExitMark label="إغلاق المهارات" onClick={() => setClosed((ids) => [...ids, "skills"])} />
              </div>
              <ul className="mt-2 flex flex-wrap gap-2">
                {maker.skills.map((skill) => (
                  <li key={skill} className="rounded-full bg-paper px-3 py-1.5 text-sm ring-1 ring-line">
                    {skill}
                  </li>
                ))}
              </ul>
            </>
          )}

          {!closed.includes("map") && (
            <div className="mt-5">
              <CaptainMap maker={maker} />
            </div>
          )}

          {!closed.includes("about") && (
            <>
              <div className="mt-6 flex items-center justify-between gap-2">
                <h2 className="font-bold">عن الحرفي</h2>
                <ExitMark label="إغلاق النبذة" onClick={() => setClosed((ids) => [...ids, "about"])} />
              </div>
          <p className="mt-2 max-w-2xl text-stone">{maker.bio}</p>
          <p className="mt-3 inline-flex items-center gap-2 text-sm text-stone">
            <Clock className="size-4 text-copper" />
            يرد {maker.reply}
          </p>
          <p className="mt-4 text-sm text-stone">
            ({arNum(maker.reviews)} تقييم). بعد الاتفاق تقدر تدفع للكابتن إلكترونيا ويطلع وصل للطباعة.
          </p>
          <button type="button" onClick={startPay} className="mt-4 h-12 w-full rounded-xl bg-[#1c1712] font-semibold text-on-copper md:hidden">
            ادفع للكابتن
          </button>
            </>
          )}
        </div>

        <aside className="hidden h-fit rounded-3xl bg-paper p-5 ring-1 ring-line md:sticky md:top-24 md:block">
          <p className="text-sm text-stone">يبدأ من</p>
          <p className="text-2xl font-bold">{iqd(maker.price)}</p>
          <p className="text-sm text-stone">لكل {trade.unit}</p>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="mt-4 h-12 w-full rounded-xl bg-copper font-semibold text-on-copper hover:brightness-95"
          >
            أرسل طلبك
          </button>
          <button type="button" onClick={startPay} className="mt-2 h-12 w-full rounded-xl bg-[#1c1712] font-semibold text-on-copper">
            ادفع للكابتن
          </button>
          <a
            href={telHref(maker.phone)}
            className="mt-2 inline-flex h-12 w-full items-center justify-center rounded-xl bg-[#146c36] font-semibold text-white"
          >
            الاتصال بالحرفي
          </a>
          <button
            type="button"
            onClick={() => void openMap()}
            disabled={locating}
            className="mt-2 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-sand font-semibold disabled:opacity-60"
          >
            <MapPin className="size-5 text-copper" />
            افتح الخريطة
          </button>
          <button
            type="button"
            onClick={() => toggle(maker.id)}
            className="mt-2 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-sand font-semibold"
          >
            <Bookmark className={cn("size-5", saved && "fill-copper text-copper")} />
            {saved ? "محفوظ" : "حفظ"}
          </button>
        </aside>
      </div>

      <div className="dock border-t border-line bg-paper md:hidden">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="text-xs text-stone">يبدأ من</p>
            <p className="truncate font-bold">{iqd(maker.price)}</p>
          </div>
          <button
            type="button"
            onClick={() => toggle(maker.id)}
            aria-label={saved ? "إزالة من المحفوظ" : "حفظ"}
            className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-sand"
          >
            <Bookmark className={cn("size-5", saved && "fill-copper text-copper")} />
          </button>
          <button
            type="button"
            onClick={() => void openMap()}
            disabled={locating}
            className="inline-flex h-12 shrink-0 items-center gap-1.5 rounded-xl bg-sand px-3 text-sm font-semibold disabled:opacity-60"
          >
            <MapPin className="size-4 text-copper" />
            الخريطة
          </button>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="h-12 flex-1 rounded-xl bg-copper font-semibold text-on-copper"
          >
            أرسل طلبك
          </button>
        </div>
      </div>

      <PayDialog open={payOpen} onOpenChange={setPayOpen} maker={maker} tradeName={trade.name} cityName={city.name} />
      <RequestDialog
        open={open}
        onOpenChange={setOpen}
        tradeId={trade.id}
        makerId={maker.id}
        makerName={maker.name}
      />
    </Shell>
  );
}

function Stat({ label, value, extra }: { label: string; value: string; extra?: ReactNode }) {
  return (
    <div className="rounded-2xl bg-paper px-2 py-3 text-center ring-1 ring-line">
      <dt className="text-xs text-stone">{label}</dt>
      <dd className="mt-1 font-bold">{value}</dd>
      {extra && <div className="mt-1 flex justify-center">{extra}</div>}
    </div>
  );
}
