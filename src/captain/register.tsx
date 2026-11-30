import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { CITIES, TRADES, cityById, tradeById } from "@/data/catalog";
import { yearsLabel } from "@/lib/format";
import { TermsNote } from "@/components/register-dialog";
import { confirmAccess, deskStatus, requestAccessCode, resumeAccess } from "@/lib/access";
import { deviceKey, rememberCaptainKey } from "@/lib/device-key";
import { isIraqiPhone } from "@/lib/phone";
import { useApp } from "@/lib/store";

const FITNESS = ["يتحمل العمل الشاق", "يتحمل العمل المتوسط", "عمل خفيف فقط"];
const JOIN_KEY = "harfaa-join-captain";

type PendingJoin = {
  phone: string;
  name: string;
  tradeId: string;
  cityId: string;
  area: string;
  years: number;
  age: number;
  fitness: string;
};

function readJoin(): PendingJoin | null {
  try {
    const row = JSON.parse(localStorage.getItem(JOIN_KEY) || "null") as Partial<PendingJoin> | null;
    const phone = String(row?.phone ?? "").replace(/\s/g, "");
    const name = String(row?.name ?? "").trim();
    if (!isIraqiPhone(phone) || name.split(/\s+/).length < 2) return null;
    return {
      phone,
      name,
      tradeId: String(row?.tradeId || TRADES[0]?.id || "blacksmith"),
      cityId: String(row?.cityId || "baghdad"),
      area: String(row?.area || ""),
      years: Number(row?.years) || 1,
      age: Number(row?.age) || 18,
      fitness: String(row?.fitness || FITNESS[0]),
    };
  } catch {
    return null;
  }
}

export function CaptainRegister() {
  const captain = useApp((s) => s.captain);
  const setCaptain = useApp((s) => s.setCaptain);
  const [fullName, setFullName] = useState(captain?.name ?? "");
  const [phone, setPhone] = useState(captain?.phone ?? "");
  const [tradeId, setTradeId] = useState(captain?.tradeId ?? TRADES[0]?.id ?? "blacksmith");
  const [years, setYears] = useState(String(captain?.years ?? 5));
  const [age, setAge] = useState(captain?.age ? String(captain.age) : "");
  const [fitness, setFitness] = useState(captain?.fitness ?? FITNESS[0]);
  const [photo] = useState(captain?.photo ?? "");
  const [cityId, setCityId] = useState(captain?.cityId ?? "baghdad");
  const [address, setAddress] = useState(captain?.area ?? "");
  const [waiting, setWaiting] = useState(false);
  const [sending, setSending] = useState(false);
  const [againAt, setAgainAt] = useState(0);
  const [, setClock] = useState(0);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [welcome, setWelcome] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const editing = Boolean(captain);
  const areas = CITIES.find((city) => city.id === cityId)?.areas ?? [];
  const trade = tradeById(tradeId);
  const city = cityById(cityId);
  const finishing = useRef(false);

  function openCaptain(clean: string, name: string, saved?: PendingJoin) {
    const experience = Number(saved?.years ?? years);
    const yearsOld = Number(saved?.age ?? age);
    setCaptain({
      name,
      phone: clean,
      tradeId: saved?.tradeId || tradeId,
      cityId: saved?.cityId || cityId,
      area: (saved?.area || address).trim(),
      price: captain?.price ?? 25000,
      years: Math.min(40, Math.round(experience)),
      bio: captain?.bio ?? "",
      available: captain?.available ?? true,
      offer: captain?.offer ?? 0,
      rating: captain?.rating ?? 0,
      ratingCount: captain?.ratingCount ?? 0,
      age: Math.round(yearsOld),
      fitness: saved?.fitness || fitness,
      photo,
      revision: (captain?.revision ?? 0) + 1,
    });
    try { localStorage.removeItem(JOIN_KEY); } catch { /* الواجهة تبقى مفتوحة */ }
    setError("");
    setWaiting(false);
    setSaved(true);
    setWelcome(true);
  }

  async function complete(clean: string, token: string, name: string, saved?: PendingJoin) {
    if (finishing.current || useApp.getState().captain) return;
    finishing.current = true;
    const key = deviceKey("captain");
    rememberCaptainKey(key);
    openCaptain(clean, name, saved);
    try {
      await confirmAccess({ data: { phone: clean, code: token, deviceKey: key, purpose: "captain" } });
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "تعذر إتمام التسجيل.";
      if (!message.includes("قيد التنفيذ") && !message.includes("انتهت مهلة") && !message.includes("تعذر تأكيد")) setError(message);
    }
  }

  useEffect(() => {
    if (!welcome) return;
    const timer = window.setTimeout(() => setWelcome(false), 3000);
    return () => window.clearTimeout(timer);
  }, [welcome]);

  useEffect(() => {
    if (editing) return;
    let stop = false;
    const claim = () => {
      if (stop || useApp.getState().captain) return;
      const pending = readJoin();
      const clean = pending?.phone || phone.replace(/\s/g, "");
      const name = pending?.name || fullName.trim();
      if (!isIraqiPhone(clean) || name.split(/\s+/).length < 2) return;
      void deskStatus({ data: { phone: clean, purpose: "captain", deviceKey: deviceKey("captain") } })
        .then((row) => {
          if (stop || useApp.getState().captain) return;
          if (row.state === "rejected") {
            setWaiting(false);
            setAgainAt(0);
            setError("رفض فريق حرفة الاستمارة. صحّح البيانات وأعد الإرسال.");
            return;
          }
          if (row.state === "pending") {
            setWaiting(true);
            setAgainAt(Number(row.retryAt) || 0);
            return;
          }
          if (row.state === "wait") {
            setWaiting(false);
            setAgainAt(0);
            return;
          }
          if (row.state !== "approved" || !("code" in row) || !row.code) return;
          void complete(clean, row.code, name, pending ?? undefined);
        })
        .catch(() => undefined);
    };
    claim();
    const timer = window.setInterval(claim, 3000);
    const onVis = () => {
      if (document.visibilityState === "visible") claim();
    };
    const onMsg = (event: MessageEvent) => {
      const type = event.data?.type;
      if (type === "harfaa-pull" || type === "harfaa-open") claim();
    };
    document.addEventListener("visibilitychange", onVis);
    navigator.serviceWorker?.addEventListener("message", onMsg);
    return () => {
      stop = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
      navigator.serviceWorker?.removeEventListener("message", onMsg);
    };
  }, [editing, phone, fullName]);

  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [waiting]);

  const canResend = waiting && againAt > 0 && Date.now() >= againAt;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const name = fullName.trim();
    const clean = phone.replace(/\s/g, "");
    const experience = Number(years);
    const yearsOld = Number(age);
    if (name.split(/\s+/).length < 2) {
      setError("اكتب الاسم الكامل، اسمين على الأقل. فريق حرفة يراه في اللوحة.");
      setSaved(false);
      return;
    }
    if (!isIraqiPhone(clean)) {
      setError("رقم الهاتف عراقي من 11 خانة ويبدأ بـ 07.");
      setSaved(false);
      return;
    }
    if (!Number.isFinite(experience) || experience < 1) {
      setError("اكتب سنوات الخبرة.");
      setSaved(false);
      return;
    }
    if (!Number.isFinite(yearsOld) || yearsOld < 18 || yearsOld > 80) {
      setError("اكتب العمر بين 18 و 80.");
      setSaved(false);
      return;
    }
    if (!FITNESS.includes(fitness)) {
      setError("اختر الحالة البدنية.");
      setSaved(false);
      return;
    }
    if (address.trim().length < 2) {
      setError("اكتب عنوانك: الحي أو الشارع.");
      setSaved(false);
      return;
    }
    if (!accepted) {
      setError("وافق على شروط الاستخدام أولاً.");
      setSaved(false);
      return;
    }
    const first = !captain;
    if (!first) {
      void resumeAccess({ data: { phone: clean, deviceKey: deviceKey("captain") } }).catch(() => undefined);
    }
    if (first) {
      const pending: PendingJoin = {
        phone: clean,
        name,
        tradeId,
        cityId,
        area: address.trim(),
        years: Math.round(experience),
        age: Math.round(yearsOld),
        fitness,
      };
      try { localStorage.setItem(JOIN_KEY, JSON.stringify(pending)); } catch { /* المتابعة على النموذج */ }
      setError("");
      setSaved(false);
      setSending(true);
      try {
        const row = await deskStatus({ data: { phone: clean, purpose: "captain", deviceKey: deviceKey("captain") } });
        if (row.state === "approved" && "code" in row && row.code) {
          await complete(clean, row.code, name);
          return;
        }
        const cityName = city?.name ?? "";
        const dossier = `${trade?.name ?? tradeId} · العمر ${Math.round(yearsOld)} · خبرة ${Math.round(experience)} سنة · ${fitness} · ${address.trim()} · ${cityName}`;
        const sent = await Promise.race([
          requestAccessCode({ data: { phone: clean, purpose: "captain", name, address: dossier, deviceKey: deviceKey("captain") } }),
          new Promise<never>((_, reject) => {
            window.setTimeout(() => reject(new Error("تأخر الإرسال. الاستمارة قد تكون وصلت. حدّث لوحة الفريق، أو اضغط سجّل ككابتن مرة أخرى.")), 12000);
          }),
        ]);
        if (sent.state === "active") {
          setWaiting(false);
          openCaptain(clean, name);
          return;
        }
        if (sent.state === "approved") {
          const again = await deskStatus({ data: { phone: clean, purpose: "captain", deviceKey: deviceKey("captain") } });
          if (again.state === "approved" && "code" in again && again.code) {
            await complete(clean, again.code, name);
            return;
          }
        }
        setAgainAt(Number(sent.retryAt) || Date.now() + 15 * 60 * 1000);
        setWaiting(true);
      } catch (reason) {
        setWaiting(false);
        setAgainAt(0);
        setError(reason instanceof Error ? reason.message : "تعذر إرسال الطلب.");
      } finally {
        setSending(false);
      }
      return;
    }
    setCaptain({
      name,
      phone: clean,
      tradeId,
      cityId,
      area: address.trim(),
      price: captain?.price ?? 25000,
      years: Math.min(40, Math.round(experience)),
      bio: captain?.bio ?? "",
      available: captain?.available ?? true,
      offer: captain?.offer ?? 0,
      rating: captain?.rating ?? 0,
      ratingCount: captain?.ratingCount ?? 0,
      age: Math.round(yearsOld),
      fitness,
      photo,
      revision: (captain?.revision ?? 0) + 1,
    });
    setError("");
    setSaved(true);
    if (first) setWelcome(true);
  }

  return (
    <form onSubmit={submit} className="mt-3 grid gap-3">
      {welcome && (
        <div className="fixed inset-x-3 top-3 z-[70] rounded-2xl bg-[#123a66] px-4 py-3 text-white shadow-lg ring-1 ring-white/20">
          <p className="text-sm font-bold">شكراً لك من فريق حرفة</p>
          <p className="mt-1 text-xs leading-5 text-white/90">مكافأتك جاهزة. اقبل العمل المناسب، التزم بالموعد، وأنجزه بإتقان.</p>
        </div>
      )}
      {saved && city && trade && (
        <p className="text-sm text-palm">
          تم الحفظ: {nameOf(fullName)} · {trade.name} · {yearsLabel(Math.min(40, Math.round(Number(years) || 1)))} · {address.trim()}، {city.name}
        </p>
      )}
      <label className="grid gap-1.5 text-sm font-medium">
        الاسم الكامل
        <span className="text-xs font-normal text-stone">إلزامي كما في الهوية. يظهر لفريق حرفة. نفس رقم الزبون مقبول إذا حددت الحرفة، والاستمارة تُفحص قبل الاعتماد.</span>
        <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="الاسم الثلاثي" className="h-12 rounded-xl bg-sand px-3 font-normal outline-none ring-1 ring-line" />
      </label>
      <label className="grid gap-1.5 text-sm font-medium">
        رقم الهاتف
        <input value={phone} inputMode="tel" onChange={(e) => setPhone(e.target.value)} placeholder="07xxxxxxxxx" className="h-12 rounded-xl bg-sand px-3 font-normal outline-none ring-1 ring-line" />
      </label>
      <label className="grid gap-1.5 text-sm font-medium">
        الحرفة
        <select value={tradeId} onChange={(e) => setTradeId(e.target.value)} className="h-12 rounded-xl bg-sand px-3 font-normal">
          {TRADES.map((item) => (
            <option key={item.id} value={item.id}>{item.name}</option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1.5 text-sm font-medium">
          العمر
          <input value={age} inputMode="numeric" onChange={(e) => setAge(e.target.value)} placeholder="30" className="h-12 rounded-xl bg-sand px-3 font-normal outline-none ring-1 ring-line" />
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          الخبرة بالسنوات
          <input value={years} inputMode="numeric" onChange={(e) => setYears(e.target.value)} placeholder="5" className="h-12 rounded-xl bg-sand px-3 font-normal outline-none ring-1 ring-line" />
        </label>
      </div>
      <label className="grid gap-1.5 text-sm font-medium">
        الحالة البدنية حسب مشقة العمل
        <select value={fitness} onChange={(e) => setFitness(e.target.value)} className="h-12 rounded-xl bg-sand px-3 font-normal">
          {FITNESS.map((item) => <option key={item}>{item}</option>)}
        </select>
      </label>
      <div className="grid gap-1.5 text-sm font-medium">
        العنوان
        <select
          value={cityId}
          onChange={(e) => {
            const next = e.target.value;
            setCityId(next);
            setAddress(CITIES.find((city) => city.id === next)?.areas[0] ?? "");
          }}
          className="h-12 rounded-xl bg-sand px-3 font-normal"
          aria-label="المحافظة"
        >
          {CITIES.map((item) => (
            <option key={item.id} value={item.id}>{item.name}</option>
          ))}
        </select>
        <select value={areas.includes(address) ? address : (areas[0] ?? "")} onChange={(e) => setAddress(e.target.value)} className="h-12 rounded-xl bg-sand px-3 font-normal" aria-label="المنطقة">
          {areas.map((item) => (
            <option key={item} value={item}>{item}</option>
          ))}
        </select>
      </div>
      {error && <p role="alert" className="text-sm font-medium text-copper-deep">{error}</p>}
      <TermsNote />
      <label className="flex items-center gap-2 text-sm font-bold leading-6">
        <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="size-5 shrink-0" />
        <span>
          أوافق على جميع <Link to="/terms" className="text-[#123a66] underline">شروط الاستخدام</Link>
        </span>
      </label>
      {editing ? null : waiting && <p className="text-sm font-bold leading-6 text-[#123a66]">طلبك قيد الموافقة</p>}
      <button type="submit" disabled={sending} className="h-12 rounded-xl bg-copper font-semibold text-on-copper disabled:opacity-70">
        {captain ? "حفظ التعديل" : sending ? "جاري الإرسال…" : "سجّل ككابتن"}
      </button>
    </form>
  );
}

function nameOf(value: string) {
  return value.trim() || "الكابتن";
}