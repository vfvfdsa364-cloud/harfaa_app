// @ts-nocheck
import { Fragment, useMemo, useState } from "react";
import { CITIES, tradeById } from "@/data/catalog";

export function num(n) {
  return new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(Number(n) || 0);
}

export function cityName(id) {
  return CITIES.find((city) => city.id === id)?.name ?? id ?? "—";
}

export function tradeName(id) {
  return tradeById(id)?.name ?? id ?? "—";
}

export function when(at) {
  if (!at) return "—";
  return new Intl.DateTimeFormat("ar-IQ", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(at);
}

export function Metric({ label, value, before, caption }) {
  const delta = before == null ? null : Number(value) - Number(before);
  const up = delta != null && delta > 0;
  const down = delta != null && delta < 0;
  return (
    <article className="rounded-3xl bg-paper px-3 py-3 text-ink ring-1 ring-line">
      <p className="text-[11px] font-bold text-stone">{label}</p>
      <p className="mt-1 text-xl font-bold tabular-nums leading-none break-words sm:text-2xl">{value}</p>
      <p className={`mt-2 text-[11px] font-bold ${up ? "text-palm" : down ? "text-copper" : "text-stone"}`}>
        {delta == null ? "— لا قراءة لأمس" : delta === 0 ? `− ثابت · ${caption}` : <>{up ? "▲" : "▼"} {num(Math.abs(delta))} <span className="font-medium">{caption}</span></>}
      </p>
    </article>
  );
}

export function Skeleton() {
  return (
    <div className="grid grid-cols-2 gap-2" aria-hidden>
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="h-24 animate-pulse rounded-3xl bg-paper/70 ring-1 ring-line" />
      ))}
    </div>
  );
}

export function Empty({ children }) {
  return <p className="rounded-2xl bg-paper px-4 py-8 text-center text-sm font-bold text-stone ring-1 ring-line">{children}</p>;
}

export function Toast({ kind, text, onClose }) {
  if (!text) return null;
  return (
    <p role="status" className={`no-print fixed inset-x-3 bottom-40 z-40 mx-auto flex max-w-lg items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-bold text-white shadow-lg lg:bottom-6 ${kind === "bad" ? "bg-copper" : "bg-palm"}`}>
      <span>{text}</span>
      <button type="button" onClick={onClose} className="rounded-full bg-white/20 px-2 py-1 text-xs">إغلاق</button>
    </p>
  );
}

export function Confirm({ ask, onClose }) {
  const [reason, setReason] = useState("");
  if (!ask) return null;
  const needs = Boolean(ask.needsReason);
  return (
    <div className="no-print fixed inset-0 z-50 grid place-items-end bg-ink/50 p-3 sm:place-items-center" role="dialog" aria-modal="true" aria-labelledby="owner-ask-title">
      <div className="w-full max-w-md rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
        <h2 id="owner-ask-title" className="text-lg font-bold">{ask.title}</h2>
        <p className="mt-2 text-sm leading-6 text-stone">{ask.body}</p>
        {needs && (
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="سبب الرفض" className="mt-3 h-24 w-full rounded-2xl bg-sand/10 px-3 py-2 text-sm text-ink outline-none ring-1 ring-line" />
        )}
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button type="button" onClick={onClose} className="h-11 rounded-2xl bg-sand/10 text-sm font-bold text-ink">إلغاء</button>
          <button
            type="button"
            disabled={needs && reason.trim().length < 3}
            onClick={() => ask.run(reason.trim())}
            className="h-11 rounded-2xl bg-copper text-sm font-bold text-on-copper disabled:opacity-40"
          >
            تأكيد
          </button>
        </div>
      </div>
    </div>
  );
}

export function Table({ title, rows, columns, facets = [], dated = false, empty, rowHoldBind = null, rowHoldBar = null }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState(null);
  const [dir, setDir] = useState("desc");
  const [page, setPage] = useState(0);
  const [pick, setPick] = useState({});
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const view = useMemo(() => {
    const query = q.trim();
    let next = rows.filter((row) => {
      if (query && !columns.some((col) => String(col.value(row) ?? "").includes(query))) return false;
      for (const facet of facets) {
        const chosen = pick[facet.id];
        if (chosen && String(facet.get(row)) !== chosen) return false;
      }
      if (dated && row.at) {
        const day = new Date(row.at).toISOString().slice(0, 10);
        if (from && day < from) return false;
        if (to && day > to) return false;
      }
      return true;
    });
    if (sort) {
      const col = columns.find((item) => item.id === sort);
      next = [...next].sort((a, b) => {
        const av = col?.sort ? col.sort(a) : col?.value(a);
        const bv = col?.sort ? col.sort(b) : col?.value(b);
        if (av === bv) return 0;
        const order = av > bv ? 1 : -1;
        return dir === "asc" ? order : -order;
      });
    }
    return next;
  }, [rows, columns, facets, pick, q, sort, dir, from, to, dated]);
  const size = 8;
  const pages = Math.max(1, Math.ceil(view.length / size));
  const safePage = Math.min(page, pages - 1);
  const slice = view.slice(safePage * size, safePage * size + size);
  function download() {
    const head = columns.map((col) => col.label).join(",");
    const body = view.map((row) => columns.map((col) => `"${String(col.value(row) ?? "").replaceAll('"', '""')}"`).join(",")).join("\n");
    const blob = new Blob([`\uFEFF${head}\n${body}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${title}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }
  return (
    <section className="rounded-3xl bg-paper p-3 text-ink ring-1 ring-line">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold">{title}</h2>
        <div className="no-print flex gap-2">
          <button type="button" onClick={download} className="h-9 rounded-xl bg-sand px-3 text-xs font-bold text-white">تصدير CSV</button>
          <button type="button" onClick={() => window.print()} className="h-9 rounded-xl bg-copper-soft px-3 text-xs font-bold text-ink">طباعة</button>
        </div>
      </div>
      <div className="no-print mt-3 grid gap-2 sm:grid-cols-2">
        <input value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} placeholder="بحث" className="h-11 rounded-xl bg-white px-3 text-sm text-ink outline-none ring-1 ring-line" />
        {facets.map((facet) => (
          <select key={facet.id} value={pick[facet.id] ?? ""} onChange={(e) => { setPick((row) => ({ ...row, [facet.id]: e.target.value })); setPage(0); }} className="h-11 rounded-xl bg-white px-2 text-sm font-bold text-ink outline-none ring-1 ring-line">
            <option value="">{facet.label}</option>
            {facet.options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        ))}
        {dated && (
          <>
            <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(0); }} className="h-11 rounded-xl bg-white px-3 text-sm text-ink ring-1 ring-line" aria-label="من تاريخ" />
            <input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(0); }} className="h-11 rounded-xl bg-white px-3 text-sm text-ink ring-1 ring-line" aria-label="إلى تاريخ" />
          </>
        )}
      </div>
      {slice.length === 0 ? <div className="mt-3"><Empty>{empty}</Empty></div> : (
        <>
          <div className="mt-3 grid gap-2 sm:hidden">
            {slice.map((row) => {
              const bar = rowHoldBar ? rowHoldBar(row) : null;
              const hold = rowHoldBind ? rowHoldBind(row) : {};
              return (
                <article key={row.key} {...hold} className={`rounded-2xl p-3 ${bar ? "bg-[#fff4f2] ring-1 ring-[#9f1d1d]/30" : "bg-sand/5"}`}>
                  {columns.filter((col) => col.label.trim()).map((col) => (
                    <p key={col.id} className="flex items-start justify-between gap-3 border-b border-line/40 py-1.5 text-sm last:border-0">
                      <span className="shrink-0 text-xs text-stone">{col.label}</span>
                      <span className="min-w-0 text-end font-bold">{col.node ? col.node(row) : col.value(row)}</span>
                    </p>
                  ))}
                  {bar}
                </article>
              );
            })}
          </div>
          <div className="mt-3 hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[32rem] border-separate border-spacing-y-2 text-sm">
            <thead>
              <tr>
                {columns.map((col) => (
                  <th key={col.id} className="px-2 text-start text-[11px] font-bold text-stone">
                    <button type="button" className="font-bold" onClick={() => { setSort(col.id); setDir((d) => sort === col.id && d === "desc" ? "asc" : "desc"); }}>
                      {col.label}{sort === col.id ? (dir === "asc" ? " ↑" : " ↓") : ""}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {slice.map((row) => {
                const bar = rowHoldBar ? rowHoldBar(row) : null;
                const hold = rowHoldBind ? rowHoldBind(row) : {};
                return (
                  <FragmentRow key={row.key} hold={hold} row={row} columns={columns} bar={bar} />
                );
              })}
            </tbody>
          </table>
          </div>
        </>
      )}
      <div className="no-print mt-2 flex items-center justify-between text-xs font-bold text-stone">
        <span>{num(view.length)} صف</span>
        <span className="flex gap-2">
          <button type="button" disabled={safePage === 0} onClick={() => setPage((n) => Math.max(0, n - 1))} className="h-8 rounded-lg bg-sand/10 px-2 disabled:opacity-40">السابق</button>
          <span>{safePage + 1} / {pages}</span>
          <button type="button" disabled={safePage >= pages - 1} onClick={() => setPage((n) => n + 1)} className="h-8 rounded-lg bg-sand/10 px-2 disabled:opacity-40">التالي</button>
        </span>
      </div>
    </section>
  );
}

function FragmentRow({ hold, row, columns, bar }) {
  return (
    <Fragment>
      <tr {...hold} className={bar ? "bg-[#fff4f2]" : "bg-sand/5"}>
        {columns.map((col) => (
          <td key={col.id} className="rounded-xl px-2 py-2 align-top">{col.node ? col.node(row) : col.value(row)}</td>
        ))}
      </tr>
      {bar && (
        <tr>
          <td colSpan={columns.length} className="px-1 pt-0 pb-2">
            {bar}
          </td>
        </tr>
      )}
    </Fragment>
  );
}

