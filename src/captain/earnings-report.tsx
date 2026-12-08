import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { BarChart3, CalendarDays, TrendingDown, TrendingUp } from "lucide-react";
import { cn } from "@/lib/cn";
import {
  buildDailyReport,
  buildWeeklyReport,
  compactDinar,
  niceCeiling,
  type EarningsBucket,
  type EarnJobInput,
  type EarnPaymentInput,
} from "@/lib/earnings-report";
import { arNum, iqd } from "@/lib/format";

type ReportPeriod = "daily" | "weekly";
type ChartView = "net" | "breakdown";

function jobsCountText(n: number) {
  if (n === 0) return "لا طلبات";
  if (n === 1) return "طلب واحد";
  if (n === 2) return "طلبان";
  if (n >= 3 && n <= 10) return `${arNum(n)} طلبات`;
  return `${arNum(n)} طلباً`;
}

export function CaptainEarningsReport({
  jobs,
  payments,
}: {
  jobs: EarnJobInput[];
  payments: EarnPaymentInput[];
}) {
  const [period, setPeriod] = useState<ReportPeriod>("daily");
  const [chartView, setChartView] = useState<ChartView>("net");
  const [pickedKey, setPickedKey] = useState<string>("");

  const daily = useMemo(() => buildDailyReport(jobs, payments, Date.now(), 7), [jobs, payments]);
  const weekly = useMemo(() => buildWeeklyReport(jobs, payments, Date.now(), 6), [jobs, payments]);
  const report = period === "daily" ? daily : weekly;

  const activeBucket: EarningsBucket = useMemo(() => {
    const found = report.buckets.find((item) => item.key === pickedKey);
    if (found) return found;
    const latestWithData = [...report.buckets].reverse().find((item) => item.net > 0);
    return latestWithData ?? report.buckets[report.buckets.length - 1];
  }, [report.buckets, pickedKey]);

  const maxMetric = useMemo(() => {
    const values = report.buckets.map((item) => (chartView === "breakdown" ? item.gross : item.net));
    return Math.max(0, ...values);
  }, [report.buckets, chartView]);

  const ceiling = useMemo(() => niceCeiling(maxMetric), [maxMetric]);
  const ticks = useMemo(() => [ceiling, Math.round(ceiling * 0.66), Math.round(ceiling * 0.33), 0], [ceiling]);

  const hasData = report.totalJobs > 0;
  const deltaPositive = (report.deltaPct ?? 0) > 0;
  const deltaNegative = (report.deltaPct ?? 0) < 0;

  return (
    <section
      aria-labelledby="earnings-report-heading"
      className="mt-6 rounded-3xl bg-paper p-4 ring-1 ring-line sm:p-6"
    >
      {/* Header & Period Switcher */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 id="earnings-report-heading" className="text-xl font-bold text-ink">
            تقرير الأرباح اليومية والأسبوعية
          </h2>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-stone">
            <span>{period === "daily" ? "آخر ٧ أيام" : "آخر ٦ أسابيع"}</span>
            <span aria-hidden="true">·</span>
            <span>توقيت بغداد</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{jobsCountText(report.totalJobs)}</span>
          </p>
        </div>

        <div
          role="tablist"
          aria-label="نطاق التقرير"
          className="inline-grid grid-cols-2 gap-1 self-start rounded-2xl bg-[#edf4ef] p-1 ring-1 ring-line/60 dark:bg-white/10"
        >
          <button
            type="button"
            role="tab"
            aria-selected={period === "daily"}
            onClick={() => {
              setPeriod("daily");
              setPickedKey("");
            }}
            className={cn(
              "inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-4 text-sm font-bold transition-colors",
              period === "daily"
                ? "bg-[#146c36] text-white shadow-sm"
                : "text-[#10233d] hover:bg-white/60 dark:text-white/85 dark:hover:bg-white/10",
            )}
          >
            <CalendarDays className="size-4 shrink-0" />
            يومي (٧ أيام)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={period === "weekly"}
            onClick={() => {
              setPeriod("weekly");
              setPickedKey("");
            }}
            className={cn(
              "inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-4 text-sm font-bold transition-colors",
              period === "weekly"
                ? "bg-[#146c36] text-white shadow-sm"
                : "text-[#10233d] hover:bg-white/60 dark:text-white/85 dark:hover:bg-white/10",
            )}
          >
            <BarChart3 className="size-4 shrink-0" />
            أسبوعي (٦ أسابيع)
          </button>
        </div>
      </div>

      {/* Period KPI Strip */}
      <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 border-y border-line/45 py-4 sm:grid-cols-4">
        <div>
          <p className="text-xs text-stone">{period === "daily" ? "صافي اليوم" : "صافي هذا الأسبوع"}</p>
          <p className="mt-1 text-lg font-bold tabular-nums text-ink sm:text-xl">{iqd(report.currentNet)}</p>
          <p className="mt-0.5 text-xs text-stone">
            {report.deltaPct !== null ? (
              <span
                className={cn(
                  "inline-flex items-center gap-1 font-semibold tabular-nums",
                  deltaPositive && "text-[#146c36]",
                  deltaNegative && "text-[#9f1d1d]",
                )}
              >
                {deltaPositive && <TrendingUp className="size-3.5 shrink-0" />}
                {deltaNegative && <TrendingDown className="size-3.5 shrink-0" />}
                {deltaPositive ? `+${report.deltaPct}٪` : `${report.deltaPct}٪`}{" "}
                {period === "daily" ? "عن أمس" : "عن الأسبوع الماضي"}
              </span>
            ) : (
              <span>{jobsCountText(report.currentJobs)}</span>
            )}
          </p>
        </div>

        <div>
          <p className="text-xs text-stone">{period === "daily" ? "صافي آخر ٧ أيام" : "صافي آخر ٦ أسابيع"}</p>
          <p className="mt-1 text-lg font-bold tabular-nums text-ink sm:text-xl">{iqd(report.totalNet)}</p>
          <p className="mt-0.5 text-xs tabular-nums text-stone">
            من أصل {iqd(report.totalGross)}
          </p>
        </div>

        <div>
          <p className="text-xs text-stone">متوسط الربح للطلب</p>
          <p className="mt-1 text-lg font-bold tabular-nums text-ink sm:text-xl">{iqd(report.avgPerJob)}</p>
          <p className="mt-0.5 text-xs tabular-nums text-stone">
            العمولة {iqd(report.totalFee)}
          </p>
        </div>

        <div>
          <p className="text-xs text-stone">{period === "daily" ? "أعلى يوم ربحاً" : "أعلى أسبوع ربحاً"}</p>
          <p className="mt-1 text-lg font-bold tabular-nums text-ink sm:text-xl">
            {report.bestBucket ? iqd(report.bestBucket.net) : "—"}
          </p>
          <p className="mt-0.5 truncate text-xs text-stone">
            {report.bestBucket ? report.bestBucket.rangeLabel : "بانتظار أول طلب"}
          </p>
        </div>
      </div>

      {/* Main Split: Chart + Breakdown */}
      <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:items-start">
        {/* Chart Panel */}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-stone">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block size-2.5 rounded-sm bg-[#146c36]" aria-hidden="true" />
                صافي الكابتن
              </span>
              {chartView === "breakdown" ? (
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block size-2.5 rounded-sm bg-[#c89612]" aria-hidden="true" />
                  عمولة التطبيق
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-0.5 w-3.5 bg-[#123a66]" aria-hidden="true" />
                  مسار الأرباح
                </span>
              )}
            </div>

            <div className="inline-flex items-center gap-1 rounded-xl bg-[#edf4ef] p-0.5 ring-1 ring-line/50 dark:bg-white/10">
              <button
                type="button"
                onClick={() => setChartView("net")}
                className={cn(
                  "min-h-[36px] whitespace-nowrap rounded-lg px-3 text-xs font-bold transition-colors",
                  chartView === "net"
                    ? "bg-white text-[#10233d] shadow-xs dark:bg-[#146c36] dark:text-white"
                    : "text-stone hover:text-ink",
                )}
              >
                صافي الأرباح
              </button>
              <button
                type="button"
                onClick={() => setChartView("breakdown")}
                className={cn(
                  "min-h-[36px] whitespace-nowrap rounded-lg px-3 text-xs font-bold transition-colors",
                  chartView === "breakdown"
                    ? "bg-white text-[#10233d] shadow-xs dark:bg-[#146c36] dark:text-white"
                    : "text-stone hover:text-ink",
                )}
              >
                الصافي والعمولة
              </button>
            </div>
          </div>

          <EarningsSvgChart
            buckets={report.buckets}
            ticks={ticks}
            ceiling={ceiling}
            chartView={chartView}
            activeKey={activeBucket.key}
            onSelect={setPickedKey}
          />

          {/* Selected Bucket Detail Bar */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line/45 pt-3.5 text-sm">
            <div className="min-w-0">
              <p className="font-bold text-ink">{activeBucket.label}</p>
              <p className="text-xs text-stone">
                {activeBucket.rangeLabel} · {jobsCountText(activeBucket.jobsCount)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm">
              <span>
                <span className="text-stone">الصافي: </span>
                <strong className="font-bold tabular-nums text-[#146c36]">{iqd(activeBucket.net)}</strong>
              </span>
              <span>
                <span className="text-stone">الإجمالي: </span>
                <strong className="font-bold tabular-nums text-ink">{iqd(activeBucket.gross)}</strong>
              </span>
              <span>
                <span className="text-stone">العمولة: </span>
                <strong className="font-bold tabular-nums text-[#8a6506] dark:text-[#e6c15a]">{iqd(activeBucket.fee)}</strong>
              </span>
            </div>
          </div>

          {/* Net vs Commission Ratio Bar */}
          {hasData && (
            <div className="mt-4 border-t border-line/45 pt-3.5">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                <span className="text-ink tabular-nums">حصة الكابتن الصافية: {report.netSharePct}٪</span>
                <span className="text-stone tabular-nums">عمولة التطبيق: {Math.max(0, 100 - report.netSharePct)}٪</span>
              </div>
              <svg
                viewBox="0 0 100 8"
                preserveAspectRatio="none"
                role="img"
                aria-label={`حصة الكابتن ${report.netSharePct} بالمئة`}
                className="mt-2 block h-2.5 w-full overflow-hidden rounded-full bg-[#e6efe9] dark:bg-white/15"
              >
                <rect x={0} y={0} width={Math.min(100, Math.max(0, report.netSharePct))} height={8} fill="#146c36" />
                {report.totalFee > 0 && (
                  <rect
                    x={Math.min(100, Math.max(0, report.netSharePct))}
                    y={0}
                    width={Math.min(100, Math.max(0, 100 - report.netSharePct))}
                    height={8}
                    fill="#c89612"
                  />
                )}
              </svg>
            </div>
          )}
        </div>

        {/* Breakdown List / Empty State */}
        <div className="min-w-0 border-t border-line/45 pt-4 lg:border-t-0 lg:border-s lg:pt-0 lg:ps-6">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-bold text-ink">
              {period === "daily" ? "تفاصيل الأيام" : "تفاصيل الأسابيع"}
            </h3>
            <span className="text-xs text-stone">اضغط أي صف للمعاينة</span>
          </div>

          {!hasData ? (
            <div className="mt-4 py-4 text-start">
              <p className="text-sm font-semibold text-ink">لا توجد أرباح مسجلة في هذه الفترة بعد</p>
              <p className="mt-1 text-xs leading-6 text-stone">
                عند إتمام أول طلب وتأكيد الإنجاز سيظهر توزيع أرباحك اليومي والأسبوعي والرسوم البيانية هنا مباشرة.
              </p>
              <Link
                to="/captain/jobs"
                className="mt-3 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#146c36] px-4 text-sm font-bold text-white"
              >
                عرض الطلبات
              </Link>
            </div>
          ) : (
            <ul className="mt-2 divide-y divide-line/35">
              {[...report.buckets].reverse().map((bucket) => {
                const selected = bucket.key === activeBucket.key;
                return (
                  <li key={bucket.key}>
                    <button
                      type="button"
                      onClick={() => setPickedKey(bucket.key)}
                      className={cn(
                        "flex min-h-[48px] w-full items-center justify-between gap-3 px-2 py-2.5 text-start transition-colors",
                        selected ? "bg-[#146c36]/8 dark:bg-white/10" : "hover:bg-[#146c36]/4 dark:hover:bg-white/5",
                      )}
                    >
                      <div className="min-w-0">
                        <p className={cn("truncate text-sm font-bold", selected ? "text-[#146c36] dark:text-[#8dccb0]" : "text-ink")}>
                          {bucket.label}
                        </p>
                        <p className="truncate text-xs text-stone">
                          {bucket.rangeLabel} · {jobsCountText(bucket.jobsCount)}
                        </p>
                      </div>
                      <div className="shrink-0 text-end">
                        <p className={cn("text-sm font-bold tabular-nums", bucket.net > 0 ? "text-ink" : "text-stone")}>
                          {iqd(bucket.net)}
                        </p>
                        {bucket.fee > 0 && (
                          <p className="text-[11px] tabular-nums text-stone">عمولة {iqd(bucket.fee)}</p>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

function EarningsSvgChart({
  buckets,
  ticks,
  ceiling,
  chartView,
  activeKey,
  onSelect,
}: {
  buckets: EarningsBucket[];
  ticks: number[];
  ceiling: number;
  chartView: ChartView;
  activeKey: string;
  onSelect: (key: string) => void;
}) {
  const width = 560;
  const height = 236;
  const padTop = 22;
  const padBottom = 42;
  const padLeft = 14;
  const padRight = 54;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const count = Math.max(1, buckets.length);
  const slotW = plotW / count;
  const barW = Math.min(34, Math.max(18, slotW * 0.48));

  const yOf = (val: number) => {
    const ratio = Math.min(1, Math.max(0, val / Math.max(1, ceiling)));
    return padTop + plotH - ratio * plotH;
  };

  const points = buckets.map((bucket, idx) => {
    const cx = padLeft + slotW * idx + slotW / 2;
    const cy = yOf(bucket.net);
    return { cx, cy, bucket };
  });

  const linePath = points
    .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${pt.cx.toFixed(1)} ${pt.cy.toFixed(1)}`)
    .join(" ");

  return (
    <div className="mt-3 w-full overflow-hidden text-[#10233d] dark:text-[#f4f8fc]">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="رسم بياني لأرباح الكابتن"
        className="block h-auto w-full select-none"
      >
        {/* Horizontal Gridlines & Y-axis labels on the right (RTL natural reading) */}
        {ticks.map((tick) => {
          const y = yOf(tick);
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="currentColor"
                strokeOpacity={tick === 0 ? 0.24 : 0.12}
                strokeDasharray={tick === 0 ? undefined : "4 4"}
              />
              <text
                x={width - 4}
                y={y + 4}
                textAnchor="end"
                fontSize="11"
                fill="currentColor"
                opacity={0.72}
                className="tabular-nums"
              >
                {compactDinar(tick)}
              </text>
            </g>
          );
        })}

        {/* Bars */}
        {points.map(({ cx, bucket }) => {
          const selected = bucket.key === activeKey;
          const baseY = padTop + plotH;
          const netTop = yOf(bucket.net);
          const netH = Math.max(bucket.net > 0 ? 4 : 0, baseY - netTop);
          const grossTop = yOf(bucket.gross);
          const feeH = chartView === "breakdown" && bucket.fee > 0 ? Math.max(3, netTop - grossTop) : 0;
          const topY = chartView === "breakdown" ? Math.min(netTop, grossTop) : netTop;
          const x = cx - barW / 2;

          return (
            <g
              key={bucket.key}
              className="cursor-pointer"
              role="button"
              tabIndex={0}
              aria-label={`${bucket.label}: ${iqd(bucket.net)}`}
              onClick={() => onSelect(bucket.key)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect(bucket.key);
                }
              }}
            >
              {/* Full-column tap hitbox */}
              <rect
                x={cx - slotW / 2 + 2}
                y={padTop - 6}
                width={Math.max(24, slotW - 4)}
                height={plotH + padBottom}
                rx={10}
                fill={selected ? "#146c36" : "transparent"}
                fillOpacity={selected ? 0.08 : 0}
              />

              {/* Subtle zero baseline mark when empty */}
              {bucket.net === 0 && bucket.fee === 0 && (
                <rect
                  x={x}
                  y={baseY - 3}
                  width={barW}
                  height={3}
                  rx={1.5}
                  fill="currentColor"
                  fillOpacity={selected ? 0.35 : 0.16}
                />
              )}

              {/* Net Earnings Bar */}
              {netH > 0 && (
                <rect
                  x={x}
                  y={netTop}
                  width={barW}
                  height={netH}
                  rx={feeH > 0 ? 4 : 6}
                  fill={selected ? "#0f5429" : "#146c36"}
                  fillOpacity={selected ? 1 : 0.85}
                />
              )}

              {/* Commission Stacked Segment in Breakdown View */}
              {feeH > 0 && (
                <rect
                  x={x}
                  y={netTop - feeH - 1}
                  width={barW}
                  height={feeH}
                  rx={5}
                  fill="#c89612"
                  fillOpacity={selected ? 1 : 0.88}
                />
              )}

              {/* Value label above selected or non-zero bar */}
              {(selected || bucket.net > 0) && (
                <text
                  x={cx}
                  y={Math.max(13, topY - 7)}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight={selected ? "700" : "600"}
                  fill={selected ? "#146c36" : "currentColor"}
                  opacity={selected ? 1 : 0.78}
                  className="tabular-nums"
                >
                  {compactDinar(chartView === "breakdown" ? bucket.gross : bucket.net)}
                </text>
              )}

              {/* X-axis Day/Week Label */}
              <text
                x={cx}
                y={height - 20}
                textAnchor="middle"
                fontSize="11.5"
                fontWeight={selected || bucket.isCurrent ? "700" : "500"}
                fill={selected ? "#146c36" : "currentColor"}
                opacity={selected || bucket.isCurrent ? 1 : 0.78}
              >
                {bucket.shortLabel}
              </text>

              {/* Job count micro-caption */}
              <text
                x={cx}
                y={height - 6}
                textAnchor="middle"
                fontSize="9.5"
                fill="currentColor"
                opacity={0.55}
                className="tabular-nums"
              >
                {bucket.jobsCount > 0 ? `${arNum(bucket.jobsCount)} ط` : "—"}
              </text>
            </g>
          );
        })}

        {/* Smooth Trend Line Overlay in Net View */}
        {chartView === "net" && buckets.some((b) => b.net > 0) && (
          <g className="pointer-events-none">
            <path
              d={linePath}
              fill="none"
              className="stroke-[#123a66] dark:stroke-[#9ec5f0]"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.88}
            />
            {points.map(({ cx, cy, bucket }) => {
              const selected = bucket.key === activeKey;
              return (
                <circle
                  key={`dot-${bucket.key}`}
                  cx={cx}
                  cy={cy}
                  r={selected ? 4.5 : 3}
                  fill={selected ? "#f0c014" : "#ffffff"}
                  className="stroke-[#123a66] dark:stroke-[#9ec5f0]"
                  strokeWidth={selected ? 2.2 : 1.8}
                />
              );
            })}
          </g>
        )}
      </svg>
    </div>
  );
}
