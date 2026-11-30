import * as Dialog from "@radix-ui/react-dialog";
import { Link, useNavigate } from "@tanstack/react-router";
import { GateExit } from "@/components/exit-mark";
import { useEffect, useState, type FormEvent } from "react";
import { CITIES } from "@/data/catalog";
import { TRIAL_NOTICE, TRIAL_UNTIL_NOTE, noticeVisible } from "@/lib/app-admin";
import { confirmAccess, deskStatus, requestAccessCode } from "@/lib/access";
import { deviceKey } from "@/lib/device-key";
import { isIraqiPhone, rememberedCaptainPhone } from "@/lib/phone";
import { useApp } from "@/lib/store";
import { notice } from "@/lib/notice";

export function useRegistered() {
  const phone = useApp((s) => s.phone);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (useApp.persist.hasHydrated()) setReady(true);
    return useApp.persist.onFinishHydration(() => setReady(true));
  }, []);
  return ready && isIraqiPhone(phone);
}

const JOIN_KEY = "harfaa-join-customer";

function readJoin() {
  try {
    const row = JSON.parse(localStorage.getItem(JOIN_KEY) || "null") as { phone?: string; name?: string; cityId?: string; place?: string } | null;
    const phone = String(row?.phone ?? "").replace(/\s/g, "");
    const name = String(row?.name ?? "").trim();
    if (!isIraqiPhone(phone) || name.length < 2) return null;
    return { phone, name, cityId: String(row?.cityId || "baghdad"), place: String(row?.place || "") };
  } catch {
    return null;
  }
}

export function RegisterDialog() {
  const open = useApp((s) => s.gateOpen);
  const pendingTrade = useApp((s) => s.pendingTrade);
  const closeGate = useApp((s) => s.closeGate);
  const register = useApp((s) => s.register);
  const savedName = useApp((s) => s.customerName);
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [cityId, setCityId] = useState("baghdad");
  const [area, setArea] = useState(CITIES[0]?.areas[0] ?? "");
  const [error, setError] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [sending, setSending] = useState(false);
  const [againAt, setAgainAt] = useState(0);
  const [, setClock] = useState(0);
  const areas = CITIES.find((city) => city.id === cityId)?.areas ?? [];

  useEffect(() => {
    if (!open) return;
    setName(savedName);
    setPhone("");
    setEmail("");
    setCityId(useApp.getState().cityId || "baghdad");
    setArea(CITIES.find((city) => city.id === (useApp.getState().cityId || "baghdad"))?.areas[0] ?? "");
    setError("");
    setAccepted(false);
    setWaiting(false);
    setAgainAt(0);
  }, [open, savedName]);

  async function finish(token: string) {
    const customerName = name.trim();
    const clean = phone.replace(/\s/g, "");
    if (customerName.length < 2) {
      setError("اكتب الاسم أو الكنية.");
      return;
    }
    if (!isIraqiPhone(clean)) {
      setError("رقم الهاتف عراقي من 11 خانة ويبدأ بـ 07.");
      return;
    }
    if (clean === rememberedCaptainPhone() || clean === (useApp.getState().captain?.phone || "").replace(/\s/g, "")) {
      setError("هذا رقم الكابتن. أدخل رقماً آخر لنسخة الزبون.");
      return;
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("البريد غير صحيح، أو اتركه فارغاً.");
      return;
    }
    if (!areas.includes(area)) {
      setError("اختر المحافظة والحي.");
      return;
    }
    if (!accepted) {
      setError("وافق على شروط الاستخدام أولاً.");
      return;
    }
    if (!/^\d{6}$/.test(token)) {
      setError("تعذر إتمام الموافقة. أعد إرسال الطلب.");
      return;
    }
    register(customerName, clean, `${CITIES.find((city) => city.id === cityId)?.name ?? ""} · ${area} · ${email.trim().toLowerCase()}`);
    useApp.getState().setCity(cityId);
    try { localStorage.removeItem(JOIN_KEY); } catch { /* تبقى الواجهة مفتوحة */ }
    notice("تمت الموافقة على انضمامك لعائلة حرفة بنجاح", "ok");
    if (pendingTrade) {
      void navigate({ to: "/c/$id", params: { id: pendingTrade } });
    }
    try {
      await confirmAccess({ data: { phone: clean, code: token, deviceKey: deviceKey("customer"), purpose: "customer" } });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر إتمام التحقق.");
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const clean = phone.replace(/\s/g, "");
    if (name.trim().length < 2) {
      setError("اكتب الاسم أو الكنية.");
      return;
    }
    if (!isIraqiPhone(clean)) {
      setError("رقم الهاتف عراقي من 11 خانة ويبدأ بـ 07.");
      return;
    }
    if (clean === rememberedCaptainPhone() || clean === (useApp.getState().captain?.phone || "").replace(/\s/g, "")) {
      setError("هذا رقم الكابتن. أدخل رقماً آخر لنسخة الزبون.");
      return;
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("البريد غير صحيح، أو اتركه فارغاً.");
      return;
    }
    if (!areas.includes(area)) {
      setError("اختر المحافظة والحي.");
      return;
    }
    if (!accepted) {
      setError("وافق على شروط الاستخدام أولاً.");
      return;
    }
    const place = `${CITIES.find((city) => city.id === cityId)?.name ?? ""} · ${area}`;
    try {
      localStorage.setItem(JOIN_KEY, JSON.stringify({ phone: clean, name: name.trim(), cityId, place }));
    } catch { /* المتابعة على الذاكرة الحالية */ }
    setError("");
    setSending(true);
    void requestAccessCode({
      data: { phone: clean, purpose: "customer", name: name.trim(), email: email.trim().toLowerCase(), address: place, deviceKey: deviceKey("customer") },
    }).then((row) => {
      if (row.state === "active" || row.state === "approved") {
        setWaiting(false);
        if (row.state === "approved" && "code" in row && row.code) {
          void finish(String(row.code));
          return;
        }
        register(name.trim(), clean, place);
        return;
      }
      setAgainAt(Number(row.retryAt) || Date.now() + 15 * 60 * 1000);
      setWaiting(true);
    }).catch((reason) => {
      setWaiting(false);
      setAgainAt(0);
      setError(reason instanceof Error ? reason.message : "تعذر إرسال الطلب.");
    }).finally(() => setSending(false));
  }

  useEffect(() => {
    let stop = false;
    const claim = () => {
      if (stop || isIraqiPhone(useApp.getState().phone)) return;
      const pending = readJoin();
      const clean = pending?.phone || phone.replace(/\s/g, "");
      const customerName = pending?.name || name.trim();
      if (!isIraqiPhone(clean) || customerName.length < 2) return;
      void deskStatus({ data: { phone: clean, purpose: "customer", deviceKey: deviceKey("customer") } })
        .then((row) => {
          if (stop || isIraqiPhone(useApp.getState().phone)) return;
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
          if (isIraqiPhone(useApp.getState().phone)) return;
          register(customerName, clean, pending?.place || "");
          if (pending?.cityId) useApp.getState().setCity(pending.cityId);
          try { localStorage.removeItem(JOIN_KEY); } catch { /* ignore */ }
          notice("تمت الموافقة على انضمامك لعائلة حرفة بنجاح", "ok");
          void confirmAccess({ data: { phone: clean, code: row.code, deviceKey: deviceKey("customer"), purpose: "customer" } }).catch(() => undefined);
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
  }, [phone, name, register]);

  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [waiting]);

  const canResend = waiting && againAt > 0 && Date.now() >= againAt;

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && closeGate()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content className="sheet-max fixed inset-x-0 bottom-0 z-50 overflow-y-auto rounded-t-3xl bg-paper p-5 text-ink shadow-xl sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-full sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl">
          <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-line sm:hidden" />
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="text-lg font-bold">سجّل كزبون</Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-stone">
                اكتب اسمك ورقم هاتفك. بعد موافقة فريق حرفة تُغلق هذه النافذة وينفتح التطبيق.
              </Dialog.Description>
            </div>
            <GateExit />
          </div>
          <form onSubmit={submit} className="grid gap-3">
            <label className="grid gap-1.5 text-sm font-medium">
              الاسم أو الكنية
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="اسمك أو كنيتك"
                className="h-12 rounded-xl bg-sand px-3 font-normal outline-none ring-1 ring-line"
              />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              رقم الهاتف
              <input
                value={phone}
                inputMode="tel"
                onChange={(e) => setPhone(e.target.value)}
                placeholder="07xxxxxxxxx"
                className="h-12 rounded-xl bg-sand px-3 font-normal outline-none ring-1 ring-line"
              />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              البريد الإلكتروني
              <span className="text-xs font-normal text-stone">اختياري</span>
              <input
                value={email}
                type="email"
                inputMode="email"
                autoComplete="email"
                dir="ltr"
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@email.com"
                className="h-12 rounded-xl bg-sand px-3 font-normal outline-none ring-1 ring-line"
              />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              العنوان
              <select
                value={cityId}
                onChange={(e) => {
                  const next = e.target.value;
                  setCityId(next);
                  setArea(CITIES.find((city) => city.id === next)?.areas[0] ?? "");
                }}
                className="h-12 rounded-xl bg-sand px-3 font-normal"
                aria-label="المحافظة"
              >
                {CITIES.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
              <select value={areas.includes(area) ? area : (areas[0] ?? "")} onChange={(e) => setArea(e.target.value)} className="h-12 rounded-xl bg-sand px-3 font-normal" aria-label="الحي">
                {areas.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </label>
            <TermsNote />
            <label className="flex items-center gap-2 text-sm font-bold leading-6">
              <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="size-5 shrink-0" />
              <span>
                أوافق على جميع <Link to="/terms" className="text-[#123a66] underline">شروط الاستخدام</Link>
              </span>
            </label>
            {error && <p role="alert" className="text-sm font-medium text-copper-deep">{error}</p>}
            <button
              type="submit"
              className="h-12 rounded-xl bg-[#123a66] font-semibold text-white disabled:opacity-70"
              disabled={sending || (waiting && !canResend)}
            >
              {waiting && !canResend ? "طلبك قيد الموافقة" : canResend ? "أعد الإرسال" : "سجّل كزبون"}
            </button>
            {waiting && <p className="text-sm font-bold leading-6 text-[#123a66]">طلبك قيد الموافقة</p>}
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function TermsNote() {
  const registeredAt = useApp((s) => s.registeredAt);
  if (!noticeVisible(registeredAt)) return null;
  return (
    <p className="rounded-xl bg-[#123a66] px-3 py-2 text-xs font-bold leading-6 text-white">
      {TRIAL_NOTICE}
      <span className="mt-1 block font-semibold text-white/80">{TRIAL_UNTIL_NOTE}</span>
    </p>
  );
}

export function RegisterCard() {
  const openGate = useApp((s) => s.openGate);
  return (
    <div className="mx-auto max-w-md rounded-3xl bg-paper p-5 ring-1 ring-line">
      <h1 className="text-xl font-bold">الأيقونات مقفلة</h1>
      <p className="mt-2 text-sm text-stone">سجّل رقم هاتفك وبريدك حتى يصلك الحرفيون وتُفتح المهن.</p>
      <button type="button" onClick={() => openGate()} className="mt-4 h-12 w-full rounded-xl bg-copper font-semibold text-on-copper">
        سجّل كزبون
      </button>
    </div>
  );
}
