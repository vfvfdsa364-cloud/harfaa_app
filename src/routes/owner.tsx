// @ts-nocheck
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChartColumn, Cloud, CreditCard, Database, Globe, Lock, Mail, MapPin, Server, Shield, UserRound, Wrench } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { approveCaptainFile, banUser, dropCaptainFile, factoryReset, liftBan, memberFile, openDossier, openDossiers, ownerBrief, ownerLogin, ownerLogout, ownerMail, ownerSource, postMail, rejectCaptainFile, sendNotice, setAppPower, setBrandMark, trashMember } from "@/lib/control";
import { ownerSupport, replySupport } from "@/lib/support-mail";
import { listCardOrders, listReceipts, mintVouchers, revealCard } from "@/lib/wallet";
import { VOUCHER_AMOUNTS } from "@/lib/credit";
import { BAN_REASONS } from "@/lib/ban-reasons";
import { iqd } from "@/lib/format";
import { playBlip, playSuccess, playWarn, primeAudio } from "@/lib/chime";
import { loadBrand, markSrc, squareJpeg, useBrand } from "@/lib/brand";
import { telHref } from "@/lib/phone";
import { waHref } from "@/lib/whatsapp";
import { Confirm, Empty, Metric, Skeleton, Table, Toast, cityName, num, tradeName, when } from "@/components/owner-desk";
import { AsiaHawalaLine, ZaincashTestPay, ZaincashVerify } from "@/components/zaincash-pay";
import { DeskCodes } from "@/components/desk-codes";
import { RevisionQueue } from "@/components/revision-queue";
import { RoleDesk } from "@/components/role-desk";
import { ownerLockAccount } from "@/lib/access";
import { ownerIntrusions } from "@/lib/intrusion";

function RaidList({ rows }) {
  const label = {
    path: "طلب ملف نظام أو مسار حسّاس",
    attack: "نمط هجوم في الرابط",
    scanner: "أداة فحص آلية",
    origin: "طلب من موقع خارجي",
    flood: "تكرار فوق الحد على باب حسّاس",
    method: "طريقة اتصال غير مسموحة",
    size: "طلب أكبر من الحد",
    code: "رمز دخول خاطئ",
    device: "جهاز غير معتمد حاول فتح حساب",
    lockout: "قفل بعد محاولات متكررة",
  };
  return (
    <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
      <h2 className="text-sm font-bold">محاولات الاختراق</h2>
      <p className="mt-1 text-xs leading-5 text-stone">الدرع يصد المحاولة ويكتبها هنا لسبعة أيام. لا يظهر عنوان الجهاز كاملاً. إذا رأيت «جهاز غير معتمد» اضغط تأمين على ذلك الحساب.</p>
      {rows.length === 0 ? <Empty>لا محاولات مكتشفة.</Empty> : rows.map((row) => (
        <p key={row.id} className="border-b border-line py-2 text-sm last:border-0">
          <span className="font-bold">{label[row.kind] || "محاولة مرفوضة"}</span>
          <span className="mt-0.5 block text-xs text-stone">{when(row.at)} · {row.path} · {row.ip}</span>
        </p>
      ))}
    </section>
  );
}

function openSheet(dataUrl, name) {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) return;
  const mime = /data:([^;]+)/.exec(dataUrl.slice(0, comma))?.[1] || "application/pdf";
  const binary = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener";
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export const Route = createFileRoute("/owner")({
  component: OwnerPage,
  head: () => ({ meta: [{ title: "لوحة حرفة" }, { name: "robots", content: "noindex, nofollow" }] }),
});

const PULSE_MS = 2000;
const STATUS = { new: "جديد", accepted: "مقبول", done: "مكتمل", cancelled: "ملغى", declined: "مرفوض" };
const NAV = [
  ["home", "نظرة عامة", ChartColumn],
  ["captains", "التفعيل", Wrench],
  ["jobs", "الطلبات", Server],
  ["pay", "المالية", CreditCard],
  ["customers", "العملاء", UserRound],
  ["mail", "الرسائل", Mail],
  ["bans", "الحظر", Shield],
  ["trash", "السلة", Database],
  ["settings", "الصلاحيات", Lock],
];

function OwnerPage() {
  const [pin, setPin] = useState("");
  const [note, setNote] = useState("");
  const [toast, setToast] = useState("");
  const [brief, setBrief] = useState(null);
  const [busy, setBusy] = useState(false);
  const [fault, setFault] = useState("");
  const [seen, setSeen] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [online, setOnline] = useState(true);
  const [ping, setPing] = useState(null);
  const [link, setLink] = useState("wait");
  const [syncedAt, setSyncedAt] = useState(0);
  const [samples, setSamples] = useState([]);
  const [tape, setTape] = useState([]);
  const previous = useRef(null);
  const snaps = useRef([]);
  const muted = useRef(false);
  const wasDown = useRef(false);
  const [quiet, setQuiet] = useState(false);
  const [why, setWhy] = useState("abuse");
  const [hold, setHold] = useState("");
  const [files, setFiles] = useState<null | { phone: string; trade: string; name: string; chassis: string; summary: string; hasPdf: boolean; hasDoc: boolean; approved: boolean; rejected: boolean; at: number }[]>(null);
  const [filesBusy, setFilesBusy] = useState(false);
  const [sheet, setSheet] = useState<null | { phone: string; portrait: string; pdf: string; doc: string; docName: string }>(null);
  const [opening, setOpening] = useState("");
  const [tab, setTab] = useState("home");
  const [mailAudience, setMailAudience] = useState("all");
  const [mailPhone, setMailPhone] = useState("");
  const [mailTitle, setMailTitle] = useState("");
  const [mailBody, setMailBody] = useState("");
  const [mailRows, setMailRows] = useState([]);
  const [mailBusy, setMailBusy] = useState(false);
  const [supportRows, setSupportRows] = useState([]);
  const [replyPhone, setReplyPhone] = useState("");
  const [replyBody, setReplyBody] = useState("");
  const [replyBusy, setReplyBusy] = useState(false);
  const [night, setNight] = useState(false);
  const [cardValue, setCardValue] = useState(5000);
  const [cardCount, setCardCount] = useState(5);
  const [printed, setPrinted] = useState([]);
  const [gone, setGone] = useState([]);
  const [codeFiles, setCodeFiles] = useState(null);
  const [codePath, setCodePath] = useState("");
  const [codeText, setCodeText] = useState("");
  const [codeBusy, setCodeBusy] = useState(false);
  const [sourcePass, setSourcePass] = useState("");
  const [powerPass, setPowerPass] = useState("");
  const [powerAsk, setPowerAsk] = useState(false);
  const [topUps, setTopUps] = useState([]);
  const [cardOrders, setCardOrders] = useState([]);
  const [ask, setAsk] = useState(null);
  const [marks, setMarks] = useState({});
  const [person, setPerson] = useState("");
  const [raids, setRaids] = useState([]);
  const [log, setLog] = useState([]);
  const [trashDays, setTrashDays] = useState(30);
  const cardSeen = useRef(-1);
  const captainSeen = useRef(-1);
  const customerSeen = useRef(-1);

  function pushBeat(text, bad) {
    setTape((rows) => [{ at: Date.now(), text, bad }, ...rows].slice(0, 6));
  }
  function act(what) {
    setLog((rows) => [{ at: Date.now(), what }, ...rows].slice(0, 80));
  }
  function flash(text, bad = false) {
    setToast(text);
    setFault(bad ? text : "");
    if (!bad) setNote(text);
    window.setTimeout(() => setToast(""), 4000);
  }
  function markSample(ms, text) {
    setSamples((rows) => [...rows, { at: Date.now(), ms }].slice(-18));
    pushBeat(text, ms == null);
    if (muted.current) return;
    if (ms == null) {
      if (!wasDown.current) playWarn();
      wasDown.current = true;
      return;
    }
    wasDown.current = false;
    playBlip(ms);
  }
  function remember(row, pending) {
    snaps.current.push({
      at: Date.now(),
      metrics: {
        today: Number(row.stats?.today ?? 0),
        open: Number(row.open ?? 0),
        done: Number(row.done ?? 0),
        active: Number(row.crowd?.active ?? 0),
        pending,
        commission: Number(row.books?.collected ?? 0),
      },
    });
    if (snaps.current.length > 500) snaps.current.shift();
  }
  function beforeOf(key) {
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    const old = snaps.current.find((snap) => snap.at <= dayAgo);
    const base = old ?? (snaps.current.length > 1 ? snaps.current[0] : null);
    return { value: base ? base.metrics[key] : null, caption: old ? "مقارنة بالأمس" : "منذ فتح اللوحة" };
  }
  async function block(phone) {
    setHold(phone);
    try {
      await banUser({ data: { phone, reason: why } });
      pushBeat("حُظر المستخدم", true);
      act(`حظر ${phone}`);
      flash("تم الحظر");
      await load(true);
    } catch (reason) {
      flash(reason instanceof Error ? reason.message : "ما تم الحظر", true);
    } finally {
      setHold("");
    }
  }
  async function unblock(phone) {
    try {
      await liftBan({ data: { phone } });
      act(`رُفع الحظر عن ${phone}`);
      flash("رُفع الحظر");
      await load(true);
    } catch (reason) {
      flash(reason instanceof Error ? reason.message : "ما رُفع الحظر", true);
    }
  }
  async function revealOne(phone: string) {
    setOpening(phone);
    try {
      const row = await openDossier({ data: { phone } });
      setSheet(row);
      setFault("");
    } catch (reason) {
      flash(reason instanceof Error ? reason.message : "تعذر فتح المستمسك", true);
    } finally {
      setOpening("");
    }
  }
  async function approveFile(phone: string) {
    setOpening(phone);
    try {
      await approveCaptainFile({ data: { phone } });
      setFiles((rows) => rows?.map((row) => (row.phone === phone ? { ...row, approved: true, rejected: false } : row)) ?? rows);
      flash("تمت الموافقة على الملف");
    } catch (reason) {
      flash(reason instanceof Error ? reason.message : "تعذرت الموافقة", true);
    } finally {
      setOpening("");
    }
  }

  async function rejectFile(phone: string) {
    setOpening(phone);
    try {
      await rejectCaptainFile({ data: { phone } });
      setFiles((rows) => rows?.map((row) => (row.phone === phone ? { ...row, approved: false, rejected: true } : row)) ?? rows);
      flash("رُفض الملف");
    } catch (reason) {
      flash(reason instanceof Error ? reason.message : "تعذر الرفض", true);
    } finally {
      setOpening("");
    }
  }
  async function dropFile(phone: string) {
    if (!window.confirm("حذف هذا الملف نهائياً من اللوحة؟")) return;
    setOpening(phone);
    try {
      await dropCaptainFile({ data: { phone } });
      setFiles((rows) => rows?.filter((row) => row.phone !== phone) ?? rows);
      setSheet((row) => (row?.phone === phone ? null : row));
      flash("حُذف الملف نهائياً");
    } catch (reason) {
      flash(reason instanceof Error ? reason.message : "تعذر الحذف", true);
    } finally {
      setOpening("");
    }
  }
  async function revealFiles() {
    setFilesBusy(true);
    try {
      setFiles(await openDossiers({ data: {} }));
      setSheet(null);
      setFault("");
    } catch (reason) {
      flash(reason instanceof Error ? reason.message : "تعذر فتح المستمسكات", true);
    } finally {
      setFilesBusy(false);
    }
  }
  async function showCard(id) {
    try {
      const row = await revealCard({ data: { id } });
      pushBeat(`زيد الرصيد ${iqd(row.amount)}`, false);
      act(`قُبل وصل بطاقة ${iqd(row.amount)}`);
      if (!muted.current) playSuccess();
      setCardOrders(await listCardOrders({ data: {} }));
      flash("زيد الرصيد");
    } catch (reason) {
      flash(reason instanceof Error ? reason.message : "ما ظهر الرمز", true);
    }
  }
  async function printCards() {
    try {
      const row = await mintVouchers({ data: { amount: cardValue, count: cardCount } });
      setPrinted(row.codes);
      act(`طُبعت ${row.codes.length} بطاقة`);
      setFault("");
    } catch (reason) {
      flash(reason instanceof Error ? reason.message : "ما طُبعت البطاقات", true);
    }
  }
  async function load(quiet = false) {
    if (!quiet) primeAudio();
    const secret = pin.replace(/\s/g, "");
    if (!quiet) setBusy(true);
    try {
      if (!quiet) {
        if (!/^\d{6}$/.test(secret)) throw new Error("الرقم السري غير صحيح");
        await ownerLogin({ data: { pin: secret } });
        setPin("");
      }
      const row = await ownerBrief({ data: {} });
      const before = previous.current;
      if (before && before.open !== row.open) pushBeat(`الطلبات المفتوحة ${num(row.open)}`, false);
      if (before && before.done !== row.done) {
        pushBeat(`الأعمال المكتملة ${num(row.done)}`, false);
        if (!muted.current && row.done > before.done) playSuccess();
      }
      if (before && before.books.net !== row.books.net) {
        pushBeat(`الصافي ${iqd(row.books.net)}`, row.books.net < 0);
        if (!muted.current) {
          if (row.books.net < before.books.net) playWarn();
          else playSuccess();
        }
      }
      previous.current = row;
      const captainsNow = (row.members ?? []).filter((member) => member.role === "كابتن").length;
      if (captainSeen.current >= 0 && captainsNow > captainSeen.current) {
        const fresh = (row.members ?? []).find((member) => member.role === "كابتن");
        const who = fresh?.name || "حرفي جديد";
        pushBeat(`حرفي جديد: ${who}`, false);
        if (!muted.current) playSuccess();
        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          new Notification("حرفي جديد", { body: `${who} ظهر في لوحة فريق حرفة.`, tag: "harfaa-new-captain" });
        }
      }
      captainSeen.current = captainsNow;
      const customersNow = (row.members ?? []).filter((member) => member.role !== "كابتن").length;
      if (customerSeen.current >= 0 && customersNow > customerSeen.current) {
        const fresh = (row.members ?? []).find((member) => member.role !== "كابتن");
        const who = fresh?.name || "زبون جديد";
        pushBeat(`زبون جديد: ${who}`, false);
        if (!muted.current) playSuccess();
        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          new Notification("زبون جديد", { body: `${who} ظهر في لوحة فريق حرفة.`, tag: "harfaa-new-customer" });
        }
      }
      customerSeen.current = customersNow;
      setBrief(row);
      setSeen("ok");
      setSyncedAt(Date.now());
      const receipts = await listReceipts({ data: {} }).catch(() => []);
      const orders = await listCardOrders({ data: {} }).catch(() => []);
      setTopUps(receipts);
      const pending = orders.filter((item) => item.status === "PENDING").length;
      if (cardSeen.current >= 0 && pending > cardSeen.current && !muted.current) playWarn();
      cardSeen.current = pending;
      setCardOrders(orders);
      const hits = await ownerIntrusions({ data: {} }).catch(() => []);
      setRaids((prev) => {
        if (prev[0] && hits[0] && prev[0].id !== hits[0].id && !muted.current) playWarn();
        return hits;
      });
      remember(row, receipts.filter((item) => item.status === "PENDING").length + pending);
      primeAudio();
      if (typeof Notification !== "undefined" && Notification.permission === "default") Notification.requestPermission();
      setFault("");
      setNote("");
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "انقطع الاتصال بالسجل";
      setFault(message);
      flash(message, true);
    } finally {
      if (!quiet) setBusy(false);
    }
  }
  async function openCode(path = "") {
    setCodeBusy(true);
    try {
      const row = await ownerSource({ data: { path, password: sourcePass } });
      if (row.files) setCodeFiles(row.files);
      if ("text" in row && typeof row.text === "string") {
        setCodePath(row.path ?? path);
        setCodeText(row.text);
      }
      setFault("");
    } catch (reason) {
      flash(reason instanceof Error ? reason.message : "تعذر فتح البرمجيات", true);
    } finally {
      setCodeBusy(false);
    }
  }
  useEffect(() => {
    try { localStorage.removeItem("hirfa-owner-pin"); } catch { /* ignore */ }
    void ownerBrief({ data: {} }).then((row) => {
      previous.current = row;
      setBrief(row);
      setSeen("ok");
    }).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (tab !== "mail" || !brief) return;
    void ownerMail({ data: {} }).then(setMailRows).catch(() => setMailRows([]));
    void ownerSupport({ data: {} }).then(setSupportRows).catch(() => setSupportRows([]));
  }, [tab, brief]);
  useEffect(() => {
    if (!seen) return;
    load(true);
    const id = window.setInterval(() => void load(true), PULSE_MS);
    return () => window.clearInterval(id);
  }, [seen]);
  useEffect(() => {
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    setOnline(navigator.onLine);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    let stop = false;
    async function probe() {
      if (stop || !navigator.onLine) {
        setLink("down");
        setPing(null);
        markSample(null, "الإنترنت منقطع");
        return;
      }
      const started = performance.now();
      try {
        if (!(await fetch(`/robots.txt?t=${Date.now()}`, { cache: "no-store" })).ok) throw new Error("down");
        const ms = Math.max(1, Math.round(performance.now() - started));
        setPing(ms);
        setLink("up");
        markSample(ms, `الخادم رد خلال ${ms} مللي ثانية`);
      } catch {
        setPing(null);
        setLink("down");
        markSample(null, "الخادم لم يرد");
      }
    }
    probe();
    const net = window.setInterval(() => void probe(), PULSE_MS);
    return () => {
      stop = true;
      window.clearInterval(clock);
      window.clearInterval(net);
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  const faults = [...new Set([
    ...(!online ? ["الإنترنت على هذا الهاتف منقطع"] : []),
    ...(link === "down" ? ["الخادم لا يرد الآن"] : []),
    ...(fault ? [fault] : []),
    ...(brief?.faults ?? []),
  ].filter((item) => !item.includes("Failed to fetch")))];
  const pendingPay = topUps.filter((row) => row.status === "PENDING" && !marks[row.id]).length + cardOrders.filter((row) => row.status === "PENDING").length;
  const roster = brief?.roster;
  const pendingApprovals = Number(brief?.pending ?? 0) || (brief?.members ?? []).filter((row) => row.fitness === "بانتظار الموافقة").length;
  const badges = { jobs: brief?.open ?? 0, pay: pendingPay, trash: brief?.trash?.length ?? 0, captains: pendingApprovals, customers: roster?.customers ?? 0 };
  const badgeTone = (id) => {
    if (id === "captains" && (roster?.ready ?? 0) > 0) return "bg-[#146c36] animate-pulse";
    if (id === "captains" && (roster?.captains ?? 0) > 0) return "bg-[#c62828]";
    if (id === "customers" && (roster?.customers ?? 0) > 0) return "bg-[#146c36]";
    return "bg-copper";
  };
  const names = useMemo(() => {
    const map = new Map();
    for (const member of brief?.members ?? []) map.set(String(member.phone).replace(/\s/g, ""), member.name);
    for (const user of brief?.activeUsers ?? []) map.set(String(user.phone).replace(/\s/g, ""), user.name);
    return map;
  }, [brief]);
  const jobs = (brief?.jobs ?? []).filter((job) => !gone.includes(job.id)).map((job) => ({ ...job, key: `${job.id}-${job.at}` }));
  const captains = (brief?.members ?? []).filter((row) => row.role === "كابتن").map((row) => ({ ...row, key: row.phone }));
  const customers = (brief?.members ?? []).filter((row) => row.role !== "كابتن").map((row) => ({ ...row, key: row.phone }));
  const statusFacet = { id: "status", label: "كل الحالات", get: (row) => row.status, options: Object.entries(STATUS).map(([id, label]) => ({ id, label })) };
  const cityFacet = { id: "city", label: "كل المحافظات", get: (row) => row.city, options: [...new Set(jobs.map((job) => job.city))].map((id) => ({ id, label: cityName(id) })) };
  const tradeFacet = { id: "trade", label: "كل الحرف", get: (row) => row.trade, options: [...new Set([...(jobs.map((job) => job.trade)), ...captains.map((row) => row.trade)].filter(Boolean))].map((id) => ({ id, label: tradeName(id) })) };
  const caption = beforeOf("today").caption;
  const selected = captains.find((row) => row.phone === person) ?? customers.find((row) => row.phone === person);
  const phoneOf = (row) => String(row.phone ?? "").replace(/\s/g, "");
  const duplicates = useMemo(() => {
    const count = new Map();
    for (const row of [...topUps, ...cardOrders]) {
      const ref = String(row.reference ?? "").trim();
      if (!ref) continue;
      count.set(ref, (count.get(ref) ?? 0) + 1);
    }
    return count;
  }, [topUps, cardOrders]);
  const review = [...topUps.map((row) => ({ ...row, kind: "receipt", key: `r-${row.id}` })), ...cardOrders.map((row) => ({ ...row, kind: "card", key: `c-${row.id}` }))]
    .sort((a, b) => Number(a.status !== "PENDING") - Number(b.status !== "PENDING") || b.createdAt - a.createdAt);

  function confirmBan(phone) {
    setAsk({
      title: "تأكيد الحظر",
      body: `سيُحظر ${phone} بالسبب المختار، وتُلغى طلباته المفتوحة. هذا هو إجراء الحظر الحالي كما هو.`,
      run: () => { setAsk(null); void block(phone); },
    });
  }
  function confirmLock(phone) {
    setAsk({
      title: "تأمين الحساب",
      body: `يُغلق ${phone} على كل الأجهزة. لا يعود إلا إذا سجّل من جديد ووافقت على استمارته.`,
      run: () => {
        setAsk(null);
        void ownerLockAccount({ data: { phone } })
          .then(() => { act(`أُمّن حساب ${phone}`); flash("أُمّن الحساب"); })
          .catch((reason) => flash(reason instanceof Error ? reason.message : "تعذر تأمين الحساب", true));
      },
    });
  }
  function confirmTrash(phone) {
    const label = trashDays === 7 ? "أسبوع" : trashDays === 60 ? "شهرين" : "شهر";
    setAsk({
      title: "نقل إلى السلة",
      body: `يختفي هذا السجل من اللوحة الآن، ويُحذف نهائياً بعد ${label}. سجل الأموال والطلبات يبقى.`,
      run: () => {
        setAsk(null);
        void trashMember({ data: { phone, days: trashDays } })
          .then(() => { act(`نُقل ${phone} إلى السلة`); flash("دخل السلة"); return load(true); })
          .catch((reason) => flash(reason instanceof Error ? reason.message : "ما انتقل للسلة", true));
      },
    });
  }
  function confirmNotice(phone) {
    setAsk({
      title: "إرسال مخالفة",
      body: "تصل رسالة بعنوان إدارة فريق حرفة: أنت مخالف، راجع سياسة رد الأموال وشروط الاستخدام.",
      run: () => {
        setAsk(null);
        void sendNotice({ data: { phone } })
          .then(() => { act(`أُرسلت مخالفة إلى ${phone}`); flash("وصلت الرسالة إلى رسائل الإدارة"); })
          .catch((reason) => flash(reason instanceof Error ? reason.message : "ما انرسلت الرسالة", true));
      },
    });
  }
  function confirmAccept(row) {
    if (row.kind !== "card") {
      setAsk({
        title: "لا حركة مالية",
        body: "هذا الوصل للعرض فقط. لا توجد دالة قبول تغيّر الرصيد له، لذلك لن يُضاف ولن يُخصم أي مبلغ.",
        run: () => setAsk(null),
      });
      return;
    }
    setAsk({
      title: "بيع البطاقة وزيادة الرصيد",
      body: `سيُضاف ${iqd(row.amount)} إلى ${row.phone} بإصدار البطاقة. هذا بيع بطاقة، ويبقى بجانب زين كاش.`,
      run: () => { setAsk(null); void showCard(row.id); },
    });
  }
  function confirmReject(row) {
    setAsk({
      title: "رفض الوصل",
      needsReason: true,
      body: "يُسجَّل الرفض في سجل هذه الجلسة فقط. الرصيد لا يتغيّر، لأن الرفض لا يمر على دالة الدفع.",
      run: (reason) => {
        setMarks((map) => ({ ...map, [row.id]: reason }));
        act(`رُفض وصل ${row.reference || row.id}: ${reason}`);
        setAsk(null);
        flash("سُجّل الرفض من دون حركة رصيد");
      },
    });
  }

  const panel = !brief ? (busy ? <Skeleton /> : null) : (
    <>
      {tab === "home" && (
        <div className="grid gap-3">
          <DeskCodes />
          <div className="rounded-[1.75rem] bg-white/10 px-4 py-3 ring-1 ring-white/10">
            <p className="text-xs font-bold text-gold">غرفة التحكم</p>
            <h2 className="text-lg font-bold">تشغيل حرفة الآن</h2>
          </div>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
            <Metric label="طلبات اليوم" value={num(brief.stats.today)} before={beforeOf("today").value} caption={caption} />
            <Metric label="الطلبات المفتوحة" value={num(brief.open)} before={beforeOf("open").value} caption={caption} />
            <Metric label="المكتملة" value={num(brief.done)} before={beforeOf("done").value} caption={caption} />
            <Metric label="الحرفيون النشطون" value={num(brief.crowd.active)} before={beforeOf("active").value} caption={caption} />
            <Metric label="وصولات معلّقة" value={num(pendingPay)} before={beforeOf("pending").value} caption={caption} />
            <Metric label="مجموع العمولات" value={iqd(brief.books.collected)} before={beforeOf("commission").value} caption={caption} />
          </div>
          <LiveStrip online={online} link={link} ping={ping} now={now} syncedAt={syncedAt} samples={samples} tape={tape} quiet={quiet} onToggle={() => { muted.current = !muted.current; setQuiet(muted.current); if (!muted.current) primeAudio(); }} />
          <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
            <h2 className="text-sm font-bold">لا أسماء وهمية في حرفة</h2>
            <p className="mt-2 text-sm leading-6">حُذف كل اسم غير حقيقي من التطبيق. الجدول يبقى فارغاً حتى يسجّل شخص حقيقي.</p>
            <ol className="mt-3 grid gap-1.5 text-sm leading-6">
              <li>1. افتح تبويب الحرفيون أو الزبائن.</li>
              <li>2. كل استمارة أو مستمسك أو تعديل يصل من نسخة الزبون أو الكابتن يبقى للفحص. وافق أو ارفض. لا يُعتمد وحده.</li>
              <li>3. بعد الموافقة يظهر الاسم ورقم الهاتف في الجدول ويستطيع استخدام التطبيق.</li>
              <li>4. إن لم توجد استمارة فلا تضف اسماً. انتظر التسجيل.</li>
              <li>5. زر «تأمين» يغلق كل أجهزة ذلك الحساب. لا يعود إلا بعد استمارة جديدة وموافقتك.</li>
              <li>6. الزبون يظهر باسمه أو كنيته. الكابتن لا يُقبل إلا باسمه الكامل وعمره وحرفته وعنوانه. نفس الرقم يقدر يغيّر صفته من زبون إلى كابتن أو العكس، بعد استمارة جديدة وموافقتك.</li>
            </ol>
          </section>
          <RaidList rows={raids} />
          <RoleDesk
            members={brief.members ?? []}
            onDone={(text, bad) => {
              flash(text, bad);
              if (!bad) void load(true);
            }}
          />
          <RevisionQueue />
          <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
            <h2 className="text-sm font-bold">الرسم البياني للطلبات</h2>
            <DemandChart brief={brief} />
          </section>
          <button type="button" onClick={() => setTab("activity")} className="h-11 rounded-2xl bg-paper text-sm font-bold text-ink ring-1 ring-line">سجل النشاط</button>
        </div>
      )}
      {tab === "jobs" && (
        <div className="grid gap-3">
          <Table
            title="الطلبات"
            rows={jobs}
            dated
            empty="لا توجد طلبات مطابقة."
            facets={[statusFacet, cityFacet, tradeFacet]}
            columns={[
              { id: "name", label: "الاسم", value: (row) => row.name, node: (row) => <span className="font-bold">{row.name}</span> },
              { id: "trade", label: "الحرفة", value: (row) => tradeName(row.trade) },
              { id: "city", label: "المحافظة", value: (row) => cityName(row.city) },
              { id: "status", label: "الحالة", value: (row) => STATUS[row.status] ?? row.status },
              { id: "quote", label: "المبلغ", value: (row) => row.quote ? iqd(row.quote) : "—", sort: (row) => Number(row.quote) || 0 },
              { id: "at", label: "الوقت", value: (row) => when(row.at), sort: (row) => row.at },
              { id: "act", label: " ", value: () => "", node: (row) => (
                <span className="flex gap-1">
                  <button type="button" disabled={hold === row.raw} onClick={() => confirmBan(row.raw)} className="h-8 rounded-lg bg-copper px-2 text-[11px] font-bold text-on-copper">{hold === row.raw ? "…" : "حظر"}</button>
                  <button type="button" onClick={() => setGone((ids) => [...ids, row.id])} className="h-8 rounded-lg bg-sand/10 px-2 text-[11px] font-bold" aria-label="إخفاء">×</button>
                </span>
              ) },
            ]}
          />
          <label className="no-print text-xs font-bold text-white">
            سبب الحظر
            <select value={why} onChange={(e) => setWhy(e.target.value)} className="ms-2 h-10 rounded-xl bg-white px-2 text-ink">
              {BAN_REASONS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
        </div>
      )}
      {tab === "captains" && (
        <>
          <DeskCodes />
          <RevisionQueue />
          <FileQueue
            files={files}
            busy={filesBusy}
            opening={opening}
            sheet={sheet}
            onShow={() => void revealFiles()}
            onHide={() => { setFiles(null); setSheet(null); }}
            onOpen={(phone) => void revealOne(phone)}
            onApprove={(phone) => void approveFile(phone)}
            onReject={(phone) => void rejectFile(phone)}
            onDrop={(phone) => void dropFile(phone)}
          />
          <Table
          title="الحرفيون"
          rows={captains}
          empty="لا يوجد حرفي مسجّل. لا تُضاف أسماء وهمية. انتظر الاستمارة ثم وافق عليها."
          facets={[tradeFacet, { id: "city", label: "كل المحافظات", get: (row) => row.city, options: [...new Set(captains.map((row) => row.city))].filter(Boolean).map((id) => ({ id, label: cityName(id) })) }]}
          columns={[
            { id: "name", label: "الاسم", value: (row) => row.name, node: (row) => <button type="button" className="font-bold text-sand underline" onClick={() => setPerson(row.phone)}>{row.name}{row.fitness === "بانتظار الموافقة" ? " · بانتظار الموافقة" : ""}</button> },
            { id: "phone", label: "الهاتف", value: (row) => row.phone },
            { id: "trade", label: "الحرفة", value: (row) => tradeName(row.trade) },
            { id: "city", label: "المحافظة", value: (row) => cityName(row.city) },
            { id: "age", label: "العمر", value: (row) => row.age ? String(row.age) : "—" },
            { id: "score", label: "التقييم", value: (row) => { const rank = (brief.ranks ?? []).find((item) => item.phone === row.phone); return rank ? `${rank.score} · ${rank.reviews}` : "—"; } },
            { id: "bin", label: " ", value: () => "", node: (row) => <span className="flex gap-1"><button type="button" onClick={() => confirmLock(row.phone)} className="h-8 rounded-lg bg-[#123a66] px-2 text-[11px] font-bold text-white">تأمين</button><button type="button" onClick={() => confirmTrash(row.phone)} className="h-8 rounded-lg bg-sand/10 px-2 text-[11px] font-bold">سلة</button></span> },
          ]}
        />
        </>
      )}
      {tab === "customers" && (
        <div className="grid gap-3">
          <DeskCodes />
        <Table
          title="الزبائن"
          rows={customers}
          empty="لا يوجد زبون مسجّل. لا تُضاف أسماء وهمية. انتظر الاستمارة ثم وافق عليها."
          facets={[{ id: "city", label: "كل المحافظات", get: (row) => row.city, options: [...new Set(customers.map((row) => row.city))].filter(Boolean).map((id) => ({ id, label: cityName(id) })) }]}
          columns={[
            { id: "name", label: "الاسم", value: (row) => row.name, node: (row) => <button type="button" className="font-bold text-sand underline" onClick={() => setPerson(row.phone)}>{row.name}{row.fitness === "بانتظار الموافقة" ? " · بانتظار الموافقة" : ""}</button> },
            { id: "phone", label: "الهاتف", value: (row) => row.phone, node: (row) => <span dir="ltr" className="font-bold">{row.phone}</span> },
            { id: "address", label: "العنوان", value: (row) => row.address || "—" },
            { id: "city", label: "المحافظة", value: (row) => cityName(row.city) },
            { id: "reach", label: "تواصل", value: () => "", node: (row) => <Reach phone={row.phone} /> },
            { id: "bin", label: " ", value: () => "", node: (row) => <span className="flex gap-1"><button type="button" onClick={() => confirmLock(row.phone)} className="h-8 rounded-lg bg-[#123a66] px-2 text-[11px] font-bold text-white">تأمين</button><button type="button" onClick={() => confirmTrash(row.phone)} className="h-8 rounded-lg bg-sand/10 px-2 text-[11px] font-bold">سلة</button></span> },
          ]}
        />
        </div>
      )}
      {tab === "pay" && (
        <div className="grid gap-3">
          <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
            <div className="flex items-center gap-3">
              <span className="grid size-12 place-items-center rounded-2xl bg-gold text-on-gold"><CreditCard className="size-6" /></span>
              <div>
                <h2 className="text-sm font-bold">الدفع الإلكتروني</h2>
                <p className="text-xs text-stone">الدفع مفتوح</p>
              </div>
            </div>
            <p className="mt-3 text-xs leading-5 text-stone">الدفع مفتوح. هدية ٥٠٬٠٠٠ تُستخدم إن وُجدت. تُحجز عمولة ١٠٪ عند بدء العمل وتُستقطع عند الإتمام. أجرة الزبون تبقى نقداً للكابتن.</p>
            <ZaincashTestPay />
            <ZaincashVerify />
            <div className="mt-3 grid grid-cols-2 gap-2">
              <select value={cardValue} onChange={(e) => setCardValue(Number(e.target.value))} className="h-11 rounded-xl bg-white px-2 text-sm font-bold text-ink ring-1 ring-line">
                {VOUCHER_AMOUNTS.map((amount) => <option key={amount} value={amount}>{iqd(amount)}</option>)}
              </select>
              <input value={cardCount} inputMode="numeric" onChange={(e) => setCardCount(Math.min(20, Math.max(1, Number(e.target.value) || 1)))} className="h-11 rounded-xl bg-white px-3 text-sm font-bold text-ink ring-1 ring-line" aria-label="عدد البطاقات" />
            </div>
            <button type="button" onClick={() => void printCards()} className="mt-2 h-11 w-full rounded-2xl bg-gold text-sm font-bold text-on-gold">طباعة رموز البطاقات</button>
            <p className="mt-2 text-xs leading-5 text-stone">بيع البطاقات يبقى بجانب زين كاش. الرمز يُشحن مرة واحدة على رقم المشتري.</p>
            <AsiaHawalaLine />
            <Link to="/refund" className="mt-3 block text-center text-xs font-bold text-copper underline">سياسة رد الأموال</Link>
            {printed.length > 0 && (
              <div className="mt-3 rounded-2xl bg-sand/10 p-3 text-xs leading-6" dir="ltr">
                {printed.map((code) => <p key={code} className="font-bold">{code}</p>)}
                <p className="mt-2 text-stone" dir="rtl">انسخها الآن. لن تُعرض مرة أخرى، وكل رمز يُشحن مرة واحدة.</p>
              </div>
            )}
            <p className="mt-3 text-xs text-stone">الصافي الظاهر {iqd(brief.books.net)} · العمولة المحصّلة {iqd(brief.books.collected)}</p>
          </section>
          <section className="grid gap-2">
            <h2 className="text-sm font-bold text-white">بانتظار المراجعة أولاً</h2>
            {review.length === 0 ? <Empty>لا توجد وصولات.</Empty> : review.map((row) => {
              const dup = (duplicates.get(String(row.reference ?? "").trim()) ?? 0) > 1;
              const local = marks[row.id];
              return (
                <article key={row.key} className="rounded-3xl bg-paper p-3 text-ink ring-1 ring-line">
                  <img src={row.image} alt="صورة الوصل" className="max-h-80 w-full rounded-2xl object-contain bg-sand/10" />
                  <p className="mt-2 text-sm font-bold">{names.get(phoneOf(row)) || "بدون اسم"} · {row.kind === "card" ? iqd(row.amount) : "مبلغ غير مرفق في السجل"}</p>
                  <p dir="ltr" className="text-xs font-bold">{row.phone} · {row.reference}</p>
                  <p className="text-[11px] text-stone">{when(row.createdAt)} · {local ? `مرفوض في الجلسة: ${local}` : row.status === "PENDING" ? "بانتظار المراجعة" : row.status}</p>
                  {dup && <p className="mt-1 rounded-xl bg-copper-soft px-2 py-1 text-xs font-bold text-copper">تنبيه: رقم العملية مكرر</p>}
                  {row.kind === "card" && row.status !== "PENDING" && <p dir="ltr" className="mt-1 font-bold">{row.code}</p>}
                  {(row.status === "PENDING" || row.kind === "receipt") && !local && (
                    <div className="no-print mt-2 grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => confirmAccept(row)} className="h-10 rounded-xl bg-palm text-xs font-bold text-white">قبول البطاقة</button>
                      <button type="button" onClick={() => confirmReject(row)} className="h-10 rounded-xl bg-copper text-xs font-bold text-on-copper">رفض مع سبب</button>
                    </div>
                  )}
                </article>
              );
            })}
          </section>
        </div>
      )}
      {tab === "mail" && (
        <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
          <h2 className="text-sm font-bold">رسائل المستخدمين</h2>
          <p className="mt-1 text-xs leading-6 text-stone">الوارد من الزبون أو الكابتن يظهر هنا. الرد يصل إليه تحت اتصل بنا وفي رسائل الإدارة. لا تُعرض رسالة حساب لغيره.</p>
          <div className="mt-3 grid gap-2">
            {supportRows.length === 0 ? <Empty>لا رسائل واردة بعد.</Empty> : supportRows.map((row) => (
              <article key={row.id} className={row.direction === "in" ? "rounded-2xl bg-[#10233d] px-3 py-2 text-white" : "rounded-2xl bg-[#146c36] px-3 py-2 text-white"}>
                <p className="text-sm font-bold">{row.direction === "in" ? "واردة" : "صادرة"} · {row.role === "captain" ? "كابتن" : "زبون"}</p>
                <p className="mt-1 text-xs leading-5">{row.body}</p>
                <p className="mt-1 text-[11px] text-white/70" dir="ltr">{row.phone} · {when(row.at)}</p>
                {row.direction === "in" && (
                  <button type="button" onClick={() => setReplyPhone(row.phone)} className="mt-2 h-9 rounded-xl bg-white px-3 text-xs font-bold text-[#10233d]">رد على هذا الرقم</button>
                )}
              </article>
            ))}
          </div>
          <input value={replyPhone} onChange={(e) => setReplyPhone(e.target.value.replace(/\D/g, "").slice(0, 11))} placeholder="رقم الرد 07xxxxxxxxx" dir="ltr" className="mt-3 h-11 w-full rounded-xl bg-white px-3 text-sm ring-1 ring-line" />
          <textarea value={replyBody} onChange={(e) => setReplyBody(e.target.value)} placeholder="رد فريق حرفة" className="mt-2 min-h-20 w-full rounded-xl bg-white px-3 py-2 text-sm ring-1 ring-line" />
          <button
            type="button"
            disabled={replyBusy}
            onClick={() => {
              setReplyBusy(true);
              void replySupport({ data: { phone: replyPhone, body: replyBody } })
                .then(() => {
                  flash("وصل الرد إلى المستخدم");
                  setReplyBody("");
                  return ownerSupport({ data: {} }).then(setSupportRows);
                })
                .catch((reason) => flash(reason instanceof Error ? reason.message : "ما انرسل الرد", true))
                .finally(() => setReplyBusy(false));
            }}
            className="mt-2 h-11 w-full rounded-2xl bg-[#146c36] text-sm font-bold text-white disabled:opacity-60"
          >
            {replyBusy ? "جاري الإرسال…" : "أرسل الرد"}
          </button>
          <h2 className="mt-6 text-sm font-bold">رسائل حرفة</h2>
          <p className="mt-1 text-xs leading-6 text-stone">تصل إشعاراً للمستخدم، ثم تُحفظ في رسائل الإدارة داخل الإعدادات.</p>
          <label className="mt-3 block text-xs font-bold">
            المستلم
            <select value={mailAudience} onChange={(e) => setMailAudience(e.target.value)} className="mt-1 h-11 w-full rounded-xl bg-white px-3 text-sm ring-1 ring-line">
              <option value="all">الزبائن والكباتن</option>
              <option value="customer">الزبائن فقط</option>
              <option value="captain">الكباتن فقط</option>
              <option value="one">رقم واحد</option>
            </select>
          </label>
          {mailAudience === "one" && (
            <input value={mailPhone} onChange={(e) => setMailPhone(e.target.value.replace(/\D/g, "").slice(0, 11))} placeholder="07xxxxxxxxx" dir="ltr" className="mt-2 h-11 w-full rounded-xl bg-white px-3 text-sm ring-1 ring-line" />
          )}
          <input value={mailTitle} onChange={(e) => setMailTitle(e.target.value)} placeholder="عنوان الرسالة" className="mt-2 h-11 w-full rounded-xl bg-white px-3 text-sm ring-1 ring-line" />
          <textarea value={mailBody} onChange={(e) => setMailBody(e.target.value)} placeholder="نص الرسالة" className="mt-2 min-h-24 w-full rounded-xl bg-white px-3 py-2 text-sm ring-1 ring-line" />
          <button
            type="button"
            disabled={mailBusy}
            onClick={() => {
              setMailBusy(true);
              void postMail({ data: { audience: mailAudience, phone: mailPhone, title: mailTitle, body: mailBody } })
                .then((row) => {
                  flash(`أُرسلت إلى ${row.sent}`);
                  setMailTitle("");
                  setMailBody("");
                  return ownerMail({ data: {} }).then(setMailRows);
                })
                .catch((reason) => flash(reason instanceof Error ? reason.message : "ما انرسلت الرسالة", true))
                .finally(() => setMailBusy(false));
            }}
            className="mt-3 h-11 w-full rounded-2xl bg-[#123a66] text-sm font-bold text-white disabled:opacity-60"
          >
            {mailBusy ? "جاري الإرسال…" : "أرسل من حرفة"}
          </button>
          <div className="mt-4 grid gap-2">
            {mailRows.length === 0 ? <Empty>لا رسائل بعد.</Empty> : mailRows.map((row) => (
              <article key={row.id} className="rounded-2xl bg-[#10233d] px-3 py-2 text-white">
                <p className="text-sm font-bold">{row.title}</p>
                <p className="mt-1 text-xs leading-5">{row.body}</p>
                <p className="mt-1 text-[11px] text-white/70" dir="ltr">{row.phone} · {when(row.at)}</p>
              </article>
            ))}
          </div>
        </section>
      )}
      {tab === "bans" && (
        <div className="grid gap-3">
          <label className="no-print text-xs font-bold text-white">
            سبب أي حظر جديد
            <select value={why} onChange={(e) => setWhy(e.target.value)} className="ms-2 h-10 rounded-xl bg-white px-2 text-ink">
              {BAN_REASONS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <Table
            title="الحظر"
            rows={(brief.bans ?? []).map((row) => ({ ...row, key: row.raw }))}
            empty="لا يوجد حظر."
            columns={[
              { id: "phone", label: "الهاتف", value: (row) => row.phone, node: (row) => <span dir="ltr" className="font-bold">{row.phone}</span> },
              { id: "reason", label: "السبب", value: (row) => row.reason },
              { id: "at", label: "الوقت", value: (row) => when(row.at), sort: (row) => row.at },
              { id: "act", label: " ", value: () => "", node: (row) => <button type="button" onClick={() => void unblock(row.raw)} className="h-8 rounded-lg bg-sand px-2 text-[11px] font-bold text-white">رفع</button> },
            ]}
          />
        </div>
      )}
      {tab === "trash" && (
        <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
          <h2 className="text-sm font-bold">سلة المهملات</h2>
          <p className="mt-1 text-xs leading-6 text-stone">ما تنقله يختفي من اللوحة فوراً، ثم يُحذف وحده. سجل الأموال لا يدخل السلة.</p>
          <label className="mt-3 block text-xs font-bold">
            مدة الإفراغ
            <select value={trashDays} onChange={(e) => setTrashDays(Number(e.target.value))} className="ms-2 h-10 rounded-xl bg-white px-2 text-ink ring-1 ring-line">
              <option value={7}>أسبوع</option>
              <option value={30}>شهر</option>
              <option value={60}>شهران</option>
            </select>
          </label>
          {(brief.trash ?? []).length === 0 ? <Empty>السلة فارغة.</Empty> : (brief.trash ?? []).map((row) => (
            <p key={row.id} className="border-b border-line py-2 text-sm">
              <span className="font-bold">{row.label}</span>
              <span dir="ltr" className="mx-1 font-bold">{row.phone}</span>
              <span className="text-stone">تُفرغ {when(row.purgeAt)}</span>
            </p>
          ))}
        </section>
      )}
      {tab === "activity" && (
        <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
          <h2 className="text-sm font-bold">سجل النشاط</h2>
          <p className="mt-1 text-xs text-stone">قراءة فقط. يعرض أفعال هذه الجلسة مع آخر قيود الحظر القادمة من السجل.</p>
          {[...log.map((row) => ({ ...row, key: `l-${row.at}-${row.what}` })), ...(brief.bans ?? []).map((row) => ({ at: row.at, what: `حظر سابق ${row.phone} · ${row.reason}`, key: `b-${row.raw}` }))]
            .sort((a, b) => b.at - a.at)
            .slice(0, 40)
            .map((row) => (
              <p key={row.key} className="border-b border-line py-2 text-sm last:border-0"><span className="font-bold">{when(row.at)}</span> · {row.what}</p>
            ))}
          {log.length === 0 && (brief.bans ?? []).length === 0 && <Empty>لا يوجد نشاط بعد.</Empty>}
        </section>
      )}
      {tab === "settings" && (
        <div className="grid gap-3">
          <LiveStrip online={online} link={link} ping={ping} now={now} syncedAt={syncedAt} samples={samples} tape={tape} quiet={quiet} onToggle={() => { muted.current = !muted.current; setQuiet(muted.current); if (!muted.current) primeAudio(); }} />
          <button type="button" onClick={() => setNight((value) => !value)} className="h-11 rounded-2xl bg-paper text-sm font-bold text-ink ring-1 ring-line">{night ? "الوضع الفاتح" : "الوضع الداكن"}</button>
          {[
            ["الدومين", brief.plant.domain, Globe],
            ["نسخة الزبون", brief.plant.customer, UserRound],
            ["نسخة الكابتن", brief.plant.captain, Wrench],
            ["لوحة فريق حرفة", brief.plant.owner, Shield],
            ["فيرسل", brief.plant.vercel ? "مربوط ويعمل" : brief.plant.env, Cloud],
            ["بيئة السيرفر", brief.plant.env, Server],
            ["منطقة فيرسل", brief.plant.region, MapPin],
            ["قاعدة البيانات", brief.plant.database, Database],
            ["الحماية", "https على www فقط", Lock],
          ].map(([title, value, Icon]) => <Drop key={title} title={title} value={value} icon={<Icon className="size-4" />} />)}
          <Drop title="ملخص اليوم" icon={<ChartColumn className="size-4" />}>
            <p className="text-sm">الصافي {iqd(brief.books.net)} · الدفع مفتوح · الإكمال {brief.stats.total ? `${num(Math.round(brief.done / brief.stats.total * 100))}%` : "0%"}</p>
          </Drop>
          <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
            <h2 className="text-sm font-bold">مستمسكات المستخدم</h2>
            <p className="mt-1 text-xs leading-5 text-stone">الصورة والمعلومات ومستمسكات المركبة تُحفظ هنا. لا تُعرض للزبون قبل موافقتك.</p>
            <FileQueue
              files={files}
              busy={filesBusy}
              opening={opening}
              sheet={sheet}
              onShow={() => void revealFiles()}
              onHide={() => { setFiles(null); setSheet(null); }}
              onOpen={(phone) => void revealOne(phone)}
              onApprove={(phone) => void approveFile(phone)}
              onReject={(phone) => void rejectFile(phone)}
              onDrop={(phone) => void dropFile(phone)}
              bare
            />
          </section>
          <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
            <h2 className="text-sm font-bold">بيانات المركبات</h2>
            {brief.files.length === 0 ? <Empty>لا توجد.</Empty> : brief.files.map((file) => (
              <p key={`${file.plate}-${file.phone}`} className="border-b border-line py-2 text-sm last:border-0">{file.kind} {file.model} · {file.plate}<span dir="ltr" className="mt-1 block text-xs">{file.phone}</span></p>
            ))}
          </section>
          <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
            <h2 className="text-sm font-bold">إعادة ضبط المصنع</h2>
            <p className="mt-1 text-xs leading-6 text-stone">لفريق حرفة فقط. يمسح البيانات السابقة وما بعدها للنطاق الذي تختاره، وينظّف التطبيق على أجهزة الزبون أو الكابتن عند فتحه. كلمة سر اللوحة تبقى.</p>
            <div className="mt-3 grid gap-2">
              <button type="button" onClick={() => setAsk({ title: "مسح الزبائن", body: "تُحذف حسابات الزبائن وطلباتهم ورسائلهم. الكباتن وكلمة سر اللوحة تبقى.", run: () => { setAsk(null); void factoryReset({ data: { scope: "customer" } }).then(() => { flash("مُسحت بيانات الزبائن ونُظّف التطبيق"); void load(true); }).catch((reason) => flash(reason instanceof Error ? reason.message : "تعذر المسح", true)); } })} className="h-11 rounded-2xl bg-[#123a66] text-sm font-bold text-white">مسح الزبائن</button>
              <button type="button" onClick={() => setAsk({ title: "مسح الكباتن", body: "تُحذف حسابات الكباتن وملفاتهم ومستمسكات المركبات. الزبائن وكلمة سر اللوحة تبقى.", run: () => { setAsk(null); void factoryReset({ data: { scope: "captain" } }).then(() => { flash("مُسحت بيانات الكباتن ونُظّف التطبيق"); void load(true); }).catch((reason) => flash(reason instanceof Error ? reason.message : "تعذر المسح", true)); } })} className="h-11 rounded-2xl bg-[#123a66] text-sm font-bold text-white">مسح الكباتن</button>
              <button type="button" onClick={() => setAsk({ title: "مسح اللوحة", body: "تُفرغ سلة اللوحة والإشعارات والحظر وسجل الأعطال. استمارات التسجيل والحسابات تبقى حتى توافق أو تمسح الزبائن والكباتن.", run: () => { setAsk(null); void factoryReset({ data: { scope: "panel" } }).then(() => { flash("مُسحت بيانات اللوحة"); void load(true); }).catch((reason) => flash(reason instanceof Error ? reason.message : "تعذر المسح", true)); } })} className="h-11 rounded-2xl bg-copper text-sm font-bold text-on-copper">مسح اللوحة</button>
            </div>
          </section>
          <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
            <h2 className="text-sm font-bold">برمجيات التطبيق</h2>
            <p className="mt-1 text-xs leading-5 text-stone">لفريق حرفة فقط. اكتب كلمة المرور قبل أن يظهر السورس. الزبون والكابتن لا يريانه.</p>
            {!codeFiles && (
              <form className="mt-3 grid gap-2" onSubmit={(e) => { e.preventDefault(); void openCode(); }}>
                <input value={sourcePass} onChange={(e) => setSourcePass(e.target.value)} type="password" autoComplete="current-password" inputMode="numeric" placeholder="كلمة المرور" className="h-12 rounded-xl bg-white px-3 text-ink outline-none ring-1 ring-line" />
                <button type="submit" disabled={codeBusy || sourcePass.replace(/\s/g, "").length < 4} className="h-11 rounded-2xl bg-[#1c1712] text-sm font-bold text-white disabled:opacity-50">{codeBusy ? "جارٍ الفتح…" : "فتح السورس"}</button>
              </form>
            )}
            {codeBusy && <p className="mt-2 text-xs text-copper">جارٍ الفتح…</p>}
            {codeText ? (
              <div className="mt-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-sm font-bold">{codeFiles?.find((file) => file.path === codePath)?.duty}</p>
                  <button type="button" onClick={() => { setCodeText(""); setCodePath(""); }} className="size-8 rounded-full bg-sand/10 font-bold">×</button>
                </div>
                <pre className="max-h-[28rem] overflow-auto rounded-2xl bg-sand/10 p-3 text-left text-[11px] leading-5" dir="ltr">{codeText}</pre>
              </div>
            ) : (
              <div className="mt-3 grid max-h-[28rem] gap-1 overflow-auto">
                {(codeFiles ?? []).map((file) => (
                  <button key={file.path} type="button" onClick={() => void openCode(file.path)} className={`rounded-xl px-3 py-2 text-right ${file.fault ? "animate-pulse bg-copper text-on-copper" : "bg-sand/5"}`}>
                    <span className="block text-sm font-bold">{file.duty}</span>
                    {file.fault && <span className="mt-1 block text-xs font-bold">خلل: {file.fault}</span>}
                    <span className="mt-1 block truncate text-[10px] opacity-70" dir="ltr">{file.path}</span>
                  </button>
                ))}
              </div>
            )}
          </section>
          <p className="px-1 text-xs leading-5 text-white/70">حرفة {brief.version} · {brief.trialOpen ? "التجربة مفتوحة" : "الدفع مفتوح"}</p>
        </div>
      )}
    </>
  );

  return (
    <main className={`owner-root owner-sheet min-h-dvh bg-sand text-white ${night ? "owner-night" : ""}`}>
      <div className="mx-auto grid min-h-dvh w-full max-w-6xl lg:grid-cols-[15rem_1fr]">
        <aside className="no-print hidden border-e border-white/10 bg-[#10233d] p-4 lg:block">
          <p className="text-[11px] font-bold tracking-[0.18em] text-gold">حرفة</p>
          <h1 className="mt-1 text-xl font-bold">فريق حرفة</h1>
          <p className="mt-1 text-xs text-white/60">الموافقة قبل الظهور للزبون</p>
          <Nav tab={tab} badges={badges} tone={badgeTone} onPick={(id) => setTab(id)} />
        </aside>
        <div className="min-w-0 px-3 py-4 pb-40 lg:pb-6">
          <header className="no-print mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[1.4rem] bg-[#10233d] px-3 py-3 ring-1 ring-white/10">
            <div>
              <p className="text-[11px] font-bold text-gold">حرفة</p>
              <h1 className="text-lg font-bold">{NAV.find((item) => item[0] === tab)?.[1] ?? "لوحة التحكم"}</h1>
            </div>
            <div className="flex items-center gap-2">
              <span className={`rounded-full px-3 py-1 text-xs font-bold ${faults.length ? "animate-pulse bg-copper" : brief ? "bg-palm" : "bg-white text-ink"}`}>{faults.length ? "عطل" : brief ? "حي" : "مقفل"}</span>
              {brief && (
                <button
                  type="button"
                  onClick={() => setPowerAsk((open) => !open)}
                  className={`rounded-full px-3 py-1 text-xs font-bold text-white ${brief.appOpen === false ? "bg-palm" : "bg-copper"}`}
                >
                  {brief.appOpen === false ? "تشغيل التطبيق" : "إطفاء التطبيق"}
                </button>
              )}
              <button type="button" onClick={() => setNight((value) => !value)} className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-white">{night ? "فاتح" : "داكن"}</button>
              {brief && <button type="button" onClick={() => { setSourcePass(""); setPowerPass(""); setPowerAsk(false); setCodeText(""); setCodeFiles(null); void ownerLogout(); setBrief(null); setSeen(""); setFiles(null); setPin(""); }} className="rounded-full bg-white px-3 py-1 text-xs font-bold text-ink">قفل</button>}
            </div>
          </header>
          {brief && powerAsk && (
            <form
              className="mb-3 grid gap-2 rounded-3xl bg-paper p-4 text-ink"
              onSubmit={(e) => {
                e.preventDefault();
                const next = brief.appOpen === false;
                void setAppPower({ data: { open: next, password: powerPass } })
                  .then((row) => {
                    setBrief((current) => (current ? { ...current, appOpen: row.open } : current));
                    setPowerPass("");
                    setPowerAsk(false);
                    flash(row.open ? "التطبيق يعمل" : "التطبيق مغلق");
                  })
                  .catch((reason) => flash(reason instanceof Error ? reason.message : "تعذر تغيير حالة التطبيق", true));
              }}
            >
              <p className="text-sm font-bold">{brief.appOpen === false ? "اكتب كلمة المرور لتشغيل التطبيق" : "اكتب كلمة المرور لإطفاء التطبيق"}</p>
              <input value={powerPass} onChange={(e) => setPowerPass(e.target.value)} type="password" autoComplete="current-password" inputMode="numeric" placeholder="كلمة المرور" className="h-12 rounded-xl bg-white px-3 text-ink outline-none ring-1 ring-line" />
              <button type="submit" disabled={powerPass.replace(/\s/g, "").length < 6} className="h-11 rounded-2xl bg-[#1c1712] text-sm font-bold text-white disabled:opacity-50">تأكيد</button>
            </form>
          )}
          {faults.length > 0 && (
            <div role="alert" className="mb-3 grid gap-2 rounded-3xl bg-copper px-4 py-3 text-white">
              <p className="text-sm font-bold">إنذار من التطبيق</p>
              {faults.map((item) => <p key={item} className="text-sm font-bold leading-6">{item}</p>)}
            </div>
          )}
          {brief && (
            <div className="mb-3 grid grid-cols-2 gap-2 lg:grid-cols-4">
              <button type="button" onClick={() => setTab("captains")} className="rounded-2xl bg-[#10233d] px-3 py-3 text-start ring-1 ring-white/10">
                <span className="block text-[11px] text-white/70">بانتظار الموافقة</span>
                <span className="mt-1 block text-xl font-bold">{num(pendingApprovals)}</span>
              </button>
              <button type="button" onClick={() => setTab("captains")} className="rounded-2xl bg-[#10233d] px-3 py-3 text-start ring-1 ring-white/10">
                <span className="block text-[11px] text-white/70">المزودون النشطون</span>
                <span className="mt-1 block text-xl font-bold">{num(brief.crowd?.active ?? 0)}</span>
              </button>
              <button type="button" onClick={() => setTab("jobs")} className="rounded-2xl bg-[#10233d] px-3 py-3 text-start ring-1 ring-white/10">
                <span className="block text-[11px] text-white/70">طلبات اليوم</span>
                <span className="mt-1 block text-xl font-bold">{num(brief.stats?.today ?? 0)}</span>
              </button>
              <button type="button" onClick={() => setTab("pay")} className="rounded-2xl bg-[#10233d] px-3 py-3 text-start ring-1 ring-white/10">
                <span className="block text-[11px] text-white/70">عمولة محصّلة</span>
                <span className="mt-1 block text-lg font-bold">{iqd(brief.books?.collected ?? 0)}</span>
              </button>
            </div>
          )}
          {!brief && !busy && (
            <form className="mx-auto mt-8 grid max-w-md gap-3 rounded-[1.75rem] bg-paper p-5 text-ink ring-1 ring-white/20" onSubmit={(e) => { e.preventDefault(); void load(); }}>
              <p className="text-xs font-bold text-[#7a5c0a]">دخول الإدارة</p>
              <h2 className="text-2xl font-bold">لوحة التحكم</h2>
              <p className="text-sm leading-6 text-stone">كلمة المرور ست أرقام فقط، لفريق حرفة. الجلسة تُقفل بعد ٢٠ دقيقة من التوقف، ولا تعمل إلا من هذا المتصفح.</p>
              <input value={pin} type="password" autoComplete="current-password" inputMode="numeric" autoCorrect="off" spellCheck={false} maxLength={6} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="كلمة المرور" className="h-12 rounded-xl bg-white px-3 text-ink outline-none ring-1 ring-line" />
              <button type="submit" disabled={busy} className="h-12 rounded-xl bg-[#10233d] font-bold text-white disabled:opacity-50">{busy ? "جاري الفتح…" : "افتح اللوحة"}</button>
              <button type="button" onClick={() => { navigator.clipboard?.writeText("https://harfaa.com/owner"); setNote("الرابط الآمن نُسخ. من مشاركة المتصفح اختر إضافة إلى الشاشة الرئيسية."); }} className="h-11 rounded-xl bg-gold text-sm font-bold text-on-gold">تثبيت الرابط على الهاتف</button>
              {note && <p className="text-sm">{note}</p>}
            </form>
          )}
          {panel}
        </div>
      </div>
      {brief && (
        <nav className="no-print fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 gap-1 border-t border-white/10 bg-sand px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:hidden">
          {NAV.map(([id, label, Icon]) => (
            <button key={id} type="button" onClick={() => setTab(id)} className={`relative grid h-14 place-items-center rounded-2xl px-1 text-[10px] font-bold leading-tight ${tab === id ? "bg-gold text-on-gold" : "text-white"}`}>
              <Icon className="size-4" />
              {label}
              {badges[id] > 0 && <span className={`absolute end-1 top-1 grid min-w-4 place-items-center rounded-full px-1 text-[10px] text-white ${badgeTone(id)}`}>{badges[id]}</span>}
            </button>
          ))}
        </nav>
      )}
      {selected && (
        <CaptainSheet
          person={selected}
          brief={brief}
          jobs={jobs.filter((job) => phoneOf(job) === phoneOf(selected) || job.raw === selected.phone)}
          receipts={review.filter((row) => phoneOf(row) === phoneOf(selected))}
          onClose={() => setPerson("")}
          onBan={() => confirmBan(selected.phone)}
          onTrash={() => confirmTrash(selected.phone)}
          onNotice={() => confirmNotice(selected.phone)}
        />
      )}
      <Confirm ask={ask} onClose={() => setAsk(null)} />
      <Toast kind={fault ? "bad" : "ok"} text={toast} onClose={() => setToast("")} />
    </main>
  );
}

function Nav({ tab, badges, tone, onPick }) {
  return (
    <div className="mt-5 grid gap-1">
      {NAV.map(([id, label, Icon]) => (
        <button key={id} type="button" onClick={() => onPick(id)} className={`flex h-11 items-center justify-between rounded-2xl px-3 text-sm font-bold ${tab === id ? "bg-gold text-on-gold" : "text-white hover:bg-white/10"}`}>
          <span className="flex items-center gap-2"><Icon className="size-4" />{label}</span>
          {badges[id] > 0 && <span className={`rounded-full px-2 text-[11px] text-white ${tone(id)}`}>{badges[id]}</span>}
        </button>
      ))}
      <button type="button" onClick={() => onPick("activity")} className={`mt-2 h-11 rounded-2xl px-3 text-start text-sm font-bold ${tab === "activity" ? "bg-gold text-on-gold" : "text-white/70"}`}>سجل النشاطات</button>
    </div>
  );
}

function CaptainSheet({ person, brief, jobs, receipts, onClose, onBan, onTrash, onNotice }) {
  const rank = (brief.ranks ?? []).find((row) => row.phone === person.phone);
  const banned = (brief.bans ?? []).some((row) => row.phone.replace(/\s/g, "") === person.phone.replace(/\s/g, ""));
  const shown = jobs.filter((job) => job.status === "done");
  const commission = shown.reduce((sum, job) => sum + Math.round((Number(job.quote) || 0) * Number(brief.feeRate) / 100), 0);
  const [file, setFile] = useState(null);
  useEffect(() => {
    let stop = false;
    void memberFile({ data: { phone: person.phone } }).then((row) => { if (!stop) setFile(row); }).catch(() => undefined);
    return () => { stop = true; };
  }, [person.phone]);
  const photo = file?.photo || "";
  return (
    <div className="no-print fixed inset-0 z-40 grid place-items-end bg-ink/50 p-3 sm:place-items-center" role="dialog" aria-modal="true">
      <article className="max-h-[88dvh] w-full max-w-lg overflow-auto rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            {photo ? <img src={photo} alt="" className="size-20 shrink-0 rounded-2xl object-cover ring-1 ring-line" /> : <span className="grid size-20 shrink-0 place-items-center rounded-2xl bg-sand/10 text-xs text-stone">بلا صورة</span>}
            <div className="min-w-0">
              <h2 className="text-lg font-bold">{file?.name || person.name}</h2>
              <p dir="ltr" className="text-sm font-bold text-sand">{person.phone}</p>
              <p className="text-xs text-stone">{person.role || "مستخدم"} · {tradeName(file?.trade || person.trade)} · {cityName(file?.city || person.city)}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="size-9 rounded-full bg-sand/10 font-bold" aria-label="إغلاق">×</button>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
          <p className="rounded-2xl bg-sand/5 p-2">العنوان: {file?.address || person.address || "غير مكتوب"}</p>
          <p className="rounded-2xl bg-sand/5 p-2">العمر: {file?.age || person.age || "غير مكتوب"}</p>
          <p className="col-span-2 rounded-2xl bg-sand/5 p-2">الحالة البدنية: {file?.fitness || person.fitness || "لا تنطبق"}</p>
          <p className="rounded-2xl bg-sand/5 p-2">التقييم: {rank ? `${rank.score} من ${rank.reviews}` : "لا تقييم"}</p>
          <p className={`rounded-2xl p-2 ${banned ? "bg-copper-soft text-copper" : "bg-palm-soft text-palm"}`}>{banned ? "محظور" : "غير محظور"}</p>
          <p className="col-span-2 rounded-2xl bg-sand/5 p-2">عمولة الطلبات الظاهرة: {iqd(commission)}</p>
        </div>
        <h3 className="mt-4 text-sm font-bold">سجل الطلبات الظاهرة</h3>
        {jobs.length === 0 ? <Empty>لا طلبات ظاهرة لهذا الرقم.</Empty> : jobs.map((job) => <p key={job.key} className="border-b border-line py-2 text-sm">{tradeName(job.trade)} · {STATUS[job.status] ?? job.status} · {job.quote ? iqd(job.quote) : "—"}</p>)}
        <h3 className="mt-4 text-sm font-bold">الوصولات</h3>
        {receipts.length === 0 ? <Empty>لا وصولات لهذا الرقم.</Empty> : receipts.map((row) => <p key={row.key} className="border-b border-line py-2 text-sm" dir="ltr">{row.reference} · {row.status}</p>)}
        <div className="mt-4 grid gap-2">
          <button type="button" onClick={onNotice} className="h-11 w-full rounded-2xl bg-[#123a66] text-sm font-bold text-white">أنت مخالف — إدارة فريق حرفة</button>
          <button type="button" onClick={onTrash} className="h-11 w-full rounded-2xl bg-sand/10 text-sm font-bold text-ink">نقل إلى السلة</button>
          <button type="button" onClick={onBan} className="h-11 w-full rounded-2xl bg-copper text-sm font-bold text-on-copper">حظر هذا الحساب</button>
        </div>
      </article>
    </div>
  );
}

function Reach({ phone }) {
  return (
    <span className="flex gap-2">
      <a href={telHref(phone)} className="rounded-lg bg-palm px-2 py-1 text-[11px] font-bold text-white">اتصال</a>
      <a href={waHref(phone, "مرحباً من إدارة حرفة")} className="rounded-lg bg-sand px-2 py-1 text-[11px] font-bold text-white">مراسلة</a>
    </span>
  );
}

function Drop({ title, value, icon, children }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="overflow-hidden rounded-2xl bg-paper text-ink">
      <button type="button" onClick={() => setOpen((value) => !value)} className="flex w-full items-center justify-between gap-3 px-3 py-3 text-start">
        <span className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-xl bg-gold text-on-gold">{icon}</span><span className="text-sm font-bold">{title}</span></span>
        <span>{open ? "−" : "+"}</span>
      </button>
      {open && <div className="border-t border-line px-4 py-3 text-sm font-bold" dir="auto">{value}{children}</div>}
    </div>
  );
}

function LiveStrip({ online, link, ping, now, syncedAt, samples, tape, quiet, onToggle }) {
  const clock = new Intl.DateTimeFormat("ar-IQ", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(now);
  const age = syncedAt ? Math.max(0, Math.round((now - syncedAt) / 1000)) : null;
  const known = samples.map((sample) => sample.ms).filter((ms) => ms != null);
  const latest = known.at(-1) ?? null;
  const load = !online || link === "down" ? 100 : latest == null ? 0 : Math.max(8, Math.min(100, Math.round(latest / 12)));
  const tone = load >= 70 ? "text-copper" : load >= 35 ? "text-gold-deep" : "text-palm";
  const peak = Math.max(80, ...known, 1);
  const points = samples.map((sample, index) => `${samples.length === 1 ? 170 : Math.round(index / (samples.length - 1) * 170)},${sample.ms == null ? 42 : Math.round(40 - sample.ms / peak * 34)}`);
  return (
    <section className={`rounded-3xl p-4 text-ink ring-1 ring-line ${!online || link === "down" ? "bg-copper-soft" : "bg-paper"}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-bold">الإنترنت والسيرفر</p>
          <p className="text-xs tabular-nums text-stone" dir="ltr">{clock}</p>
        </div>
        <button type="button" onClick={onToggle} className={`rounded-full px-3 py-1 text-xs font-bold text-white ${quiet ? "bg-copper" : "bg-palm"}`}>{quiet ? "الصوت مغلق" : "الصوت يعمل"}</button>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
        <p className="rounded-2xl bg-sand/5 p-2">الإنترنت<br />{online ? "متصل" : "منقطع"}</p>
        <p className="rounded-2xl bg-sand/5 p-2">السيرفر<br />{link === "up" ? `يرد · ${ping ?? latest ?? 0} مللي` : link === "wait" ? "يفحص" : "لا يرد"}</p>
      </div>
      <p className={`mt-3 text-xs font-bold ${tone}`}>تحميل السيرفر {num(load)}٪</p>
      <div className="relative mt-2 h-3 overflow-hidden rounded-full" dir="ltr" aria-label="مقياس تحميل السيرفر">
        <div className="absolute inset-0 flex"><div className="h-full w-[35%] bg-palm" /><div className="h-full w-[35%] bg-gold" /><div className="h-full w-[30%] bg-copper" /></div>
        <div className="absolute top-[-3px] h-5 w-1 rounded-full bg-ink" style={{ left: `calc(${load}% - 2px)` }} />
      </div>
      <svg viewBox="0 0 170 46" className="mt-2 h-12 w-full" role="img" aria-label="زمن استجابة السيرفر">
        <polyline points="0,40 170,40" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1" />
        {points.length > 1 && <polyline points={points.join(" ")} fill="none" stroke="currentColor" strokeWidth="2" />}
      </svg>
      <p className="text-[11px] text-stone">{age == null ? "بانتظار أول رد من السيرفر." : `آخر تحديث للسجل قبل ${age} ث`}</p>
      {tape[0] && <p className="text-xs font-bold">{tape[0].text}</p>}
    </section>
  );
}

function DemandChart({ brief }) {
  return (
    <Fragment>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center text-sm">
        <p className="rounded-2xl bg-sand/5 p-2">الكل<br />{num(brief.stats.total)}</p>
        <p className="rounded-2xl bg-sand/5 p-2">مقبول<br />{num(brief.stats.accepted)}</p>
        <p className="rounded-2xl bg-sand/5 p-2">ملغى<br />{num(brief.cancelled)}</p>
      </div>
      <Bars title="الحِرف" rows={brief.byTrade.map((row) => ({ label: tradeName(row.id), n: row.n }))} />
      <Bars title="المحافظات" rows={brief.byCity.map((row) => ({ label: cityName(row.id), n: row.n }))} />
      <Bars title="المناطق" rows={(brief.byArea ?? []).map((row) => ({ label: row.id, n: row.n }))} />
    </Fragment>
  );
}

function FileQueue({
  files,
  busy,
  opening,
  sheet,
  onShow,
  onHide,
  onOpen,
  onApprove,
  onReject,
  onDrop,
  bare = false,
}: {
  files: null | { phone: string; trade: string; name: string; chassis: string; summary: string; approved: boolean; rejected?: boolean }[];
  busy: boolean;
  opening: string;
  sheet: null | { phone: string; portrait: string; pdf: string; doc: string; docName: string };
  onShow: () => void;
  onHide: () => void;
  onOpen: (phone: string) => void;
  onApprove: (phone: string) => void;
  onReject: (phone: string) => void;
  onDrop: (phone: string) => void;
  bare?: boolean;
}) {
  return (
    <section className={bare ? "" : "rounded-3xl bg-paper p-4 text-ink ring-1 ring-line"}>
      {!bare && (
        <>
          <h2 className="text-sm font-bold">موافقة الصورة والمعلومات والمستمسكات</h2>
          <p className="mt-1 text-xs leading-5 text-stone">تُحفظ صورة الكابتن ومعلوماته ومستمسكات المركبة هنا، ولا تُعرض للزبون قبل الموافقة.</p>
        </>
      )}
      {files === null ? (
        <button type="button" disabled={busy} onClick={onShow} className="mt-3 h-12 w-full rounded-2xl bg-[#e6c15a] text-sm font-bold text-[#1c1712] disabled:opacity-50">{busy ? "جارٍ الفتح…" : "إظهار الملفات"}</button>
      ) : (
        <>
          <button type="button" onClick={onHide} className="mt-3 h-10 rounded-xl bg-white px-3 text-xs font-bold text-ink ring-1 ring-line">إخفاء</button>
          {files.length === 0 ? <Empty>لا توجد ملفات.</Empty> : files.map((file) => (
            <article key={file.phone} className="mt-3 rounded-2xl bg-sand/5 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="font-bold">{file.name}</p>
                <span className={file.approved ? "rounded-full bg-[#146c36] px-2 py-1 text-[11px] font-bold text-white" : file.rejected ? "rounded-full bg-[#9f1d1d] px-2 py-1 text-[11px] font-bold text-white" : "rounded-full bg-[#f0c014] px-2 py-1 text-[11px] font-bold text-[#1c1712]"}>
                  {file.approved ? "تمت الموافقة" : file.rejected ? "مرفوض" : "بانتظار الفحص"}
                </span>
              </div>
              <p dir="ltr" className="text-sm font-bold text-sand">{file.phone}</p>
              <p className="text-xs text-stone">{tradeName(file.trade)}{file.chassis ? ` · ${file.chassis}` : ""}</p>
              {file.summary && <p className="mt-1 text-xs leading-5 text-stone">{file.summary}</p>}
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button type="button" disabled={opening === file.phone} onClick={() => onOpen(file.phone)} className="h-10 rounded-xl bg-[#123a66] text-xs font-bold text-white disabled:opacity-50">
                  {opening === file.phone ? "جارٍ الفتح…" : "فتح المستمسك"}
                </button>
                {!file.approved && (
                  <button type="button" disabled={opening === file.phone} onClick={() => onApprove(file.phone)} className="h-10 rounded-xl bg-[#146c36] text-xs font-bold text-white disabled:opacity-50">
                    موافقة
                  </button>
                )}
                {!file.rejected && (
                  <button type="button" disabled={opening === file.phone} onClick={() => onReject(file.phone)} className="h-10 rounded-xl bg-[#9f1d1d] text-xs font-bold text-white disabled:opacity-50">
                    رفض
                  </button>
                )}
              </div>
              <button type="button" disabled={opening === file.phone} onClick={() => onDrop(file.phone)} className="mt-2 h-10 w-full rounded-xl bg-[#1c1712] text-xs font-bold text-white disabled:opacity-50">
                حذف نهائي
              </button>
              {sheet?.phone === file.phone && (
                <div className="mt-3 grid gap-2">
                  {sheet.portrait && <img src={sheet.portrait} alt="" className="h-28 w-20 rounded-xl object-cover" />}
                  {sheet.doc.startsWith("data:image/") && <img src={sheet.doc} alt={sheet.docName} className="max-h-80 w-full rounded-xl object-contain bg-white" />}
                  {sheet.doc.startsWith("data:application/pdf") && (
                    <button type="button" onClick={() => openSheet(sheet.doc, sheet.docName || "doc.pdf")} className="h-10 rounded-xl bg-white text-xs font-bold text-ink ring-1 ring-line">
                      فتح مستند المركبة
                    </button>
                  )}
                  {sheet.pdf && (
                    <button type="button" onClick={() => openSheet(sheet.pdf, `harfaa-${file.phone}.pdf`)} className="h-10 rounded-xl bg-[#1c1712] text-xs font-bold text-white">
                      فتح ملف الصورة والمعلومات
                    </button>
                  )}
                  {!sheet.portrait && !sheet.doc && !sheet.pdf && <p className="text-xs text-stone">الملف فارغ.</p>}
                </div>
              )}
            </article>
          ))}
        </>
      )}
    </section>
  );
}

function Bars({ title, rows }) {
  const peak = Math.max(1, ...rows.map((row) => row.n));
  return (
    <div className="mt-4">
      <p className="mb-2 text-xs font-bold text-stone">{title}</p>
      {rows.length === 0 ? <p className="text-sm text-stone">لا توجد طلبات بعد.</p> : rows.map((row) => (
        <div key={row.label} className="mb-2">
          <div className="mb-1 flex justify-between text-xs font-bold"><span>{row.label}</span><span>{num(row.n)}</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-sand/10"><div className="h-full rounded-full bg-gold" style={{ width: `${Math.max(8, Math.round(row.n / peak * 100))}%` }} /></div>
        </div>
      ))}
    </div>
  );
}

function Studio({ onNote, onFault }) {
  const brand = useBrand();
  const [busy, setBusy] = useState("");
  async function pick(kind, file) {
    if (!file) return;
    setBusy(kind);
    try {
      await setBrandMark({ data: { kind, image: await squareJpeg(file) } });
      await loadBrand();
      onNote(kind === "customer" ? "تغيرت صورة الزبون." : "تغيرت صورة الكابتن.");
      onFault("");
    } catch (reason) {
      onFault(reason instanceof Error ? reason.message : "ما تغيرت الصورة");
    } finally {
      setBusy("");
    }
  }
  return (
    <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
      <h2 className="text-sm font-bold">صورة التطبيق من الاستوديو</h2>
      <p className="mt-1 text-xs leading-5 text-stone">اختر صورة من الاستوديو. تصير أيقونة النسخة لكل المستخدمين.</p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Picker label="صورة الزبون" src={markSrc(false, brand)} busy={busy === "customer"} onPick={(file) => void pick("customer", file)} />
        <Picker label="صورة الكابتن" src={markSrc(true, brand)} busy={busy === "captain"} onPick={(file) => void pick("captain", file)} />
      </div>
    </section>
  );
}

function Picker({ label, src, busy, onPick }) {
  return (
    <label className="grid justify-items-center gap-2 rounded-2xl bg-sand/5 px-2 py-3 text-center text-xs font-bold">
      <img src={src} alt="" className="size-16 rounded-2xl object-cover" />
      {busy ? "جاري الحفظ…" : label}
      <input type="file" accept="image/*" className="hidden" onChange={(e) => onPick(e.target.files?.[0])} />
    </label>
  );
}
