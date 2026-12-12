import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { CheckCircle2, Copy, IdCard, Loader2, ShieldAlert, Upload } from "lucide-react";
import { TRADES, cityById, tradeById } from "@/data/catalog";
import { yearsLabel } from "@/lib/format";
import { TermsNote } from "@/components/register-dialog";
import { FormAlert } from "@/components/form-alert";
import { confirmAccess, deskByDevice, deskStatus, requestAccessCode } from "@/lib/access";
import { normalizeDigits, validateIraqiNationalId } from "@/lib/captain-identity";
import { deviceKey, rememberCaptainKey } from "@/lib/device-key";
import { readCaptainDraft, writeCaptainDraft } from "@/lib/form-keep";
import { toIraqiPhone } from "@/lib/phone";
import { assertRealPersonName } from "@/lib/real-name";
import { useApp } from "@/lib/store";
import {
  MAX_RESIDENT_IMAGE_BYTES,
  NationalityVerificationFields,
  createInitialResidentState,
  releaseResidentPreviews,
  uploadPendingResidentFiles,
  validateResidentFields,
  type ResidentFormState,
} from "@/components/nationality-verification-fields";

const FITNESS = ["يتحمل العمل الشاق", "يتحمل العمل المتوسط", "عمل خفيف فقط"];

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
  const [cityId] = useState(captain?.cityId || "baghdad");
  const address = captain?.area ?? "";
  const [waiting, setWaiting] = useState(false);
  const [sending, setSending] = useState(false);
  const [againAt, setAgainAt] = useState(0);
  const [, setClock] = useState(0);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [welcome, setWelcome] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [residentState, setResidentState] = useState<ResidentFormState>(createInitialResidentState);
  const [captainNationalId, setCaptainNationalId] = useState("");
  const [nidFile, setNidFile] = useState<File | null>(null);
  const [nidPreview, setNidPreview] = useState("");
  const [nidImagePath, setNidImagePath] = useState("");
  const [nidUploading, setNidUploading] = useState(false);
  const [nidError, setNidError] = useState("");
  const [skipNationalId, setSkipNationalId] = useState(false);
  const [captainHarfaaCode, setCaptainHarfaaCode] = useState("");
  const [copiedCode, setCopiedCode] = useState(false);
  const editing = Boolean(captain);
  const trade = tradeById(tradeId);
  const city = cityById(cityId);
  const finishing = useRef(false);
  const draftArmed = useRef(false);
  const residentRef = useRef(residentState);
  const nidPreviewRef = useRef(nidPreview);
  const lastPhoneNidRef = useRef(toIraqiPhone(phone) || "");
  residentRef.current = residentState;
  nidPreviewRef.current = nidPreview;

  useEffect(() => {
    return () => {
      releaseResidentPreviews(residentRef.current);
      if (nidPreviewRef.current.startsWith("blob:")) {
        URL.revokeObjectURL(nidPreviewRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const clean = toIraqiPhone(phone) || "";
    if (lastPhoneNidRef.current && lastPhoneNidRef.current !== clean) {
      setNidImagePath("");
    }
    lastPhoneNidRef.current = clean;
  }, [phone]);

  useEffect(() => {
    if (captain) return;
    const draft = readCaptainDraft();
    if (draft) {
      if (draft.fullName) setFullName(draft.fullName);
      if (draft.phone) setPhone(draft.phone);
      if (draft.tradeId) setTradeId(draft.tradeId);
      if (draft.years) setYears(draft.years);
      if (draft.age) setAge(draft.age);
      if (draft.fitness) setFitness(draft.fitness);
      if (draft.accepted) setAccepted(true);
    }
  }, [captain]);

  useEffect(() => {
    if (!draftArmed.current) {
      draftArmed.current = true;
      return;
    }
    if (captain) return;
    writeCaptainDraft({ fullName, phone, tradeId, years, age, fitness, accepted });
  }, [fullName, phone, tradeId, years, age, fitness, accepted, captain]);

  useEffect(() => {
    const flush = () => {
      if (useApp.getState().captain) return;
      writeCaptainDraft({ fullName, phone, tradeId, years, age, fitness, accepted });
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [fullName, phone, tradeId, years, age, fitness, accepted]);

  function openCaptain(clean: string, name: string, tradeOverride?: string) {
    const experience = Number(years);
    const yearsOld = Number(age);
    setCaptain({
      name,
      phone: clean,
      tradeId: tradeOverride || tradeId,
      cityId,
      area: address.trim(),
      price: captain?.price ?? 25000,
      years: Number.isFinite(experience) ? Math.min(40, Math.round(experience)) : 0,
      bio: captain?.bio ?? "",
      available: captain?.available ?? true,
      offer: captain?.offer ?? 0,
      rating: captain?.rating ?? 0,
      ratingCount: captain?.ratingCount ?? 0,
      age: Number.isFinite(yearsOld) ? Math.round(yearsOld) : 0,
      fitness,
      photo,
      revision: (captain?.revision ?? 0) + 1,
    });
    setError("");
    setWaiting(false);
    setSaved(true);
    setWelcome(true);
  }

  async function complete(clean: string, token: string, name: string, tradeOverride?: string) {
    if (finishing.current) return;
    finishing.current = true;
    try {
      const key = deviceKey("captain");
      const confirmed = await confirmAccess({ data: { phone: clean, code: token, deviceKey: key, purpose: "captain" } });
      if ("harfaaCode" in confirmed && typeof confirmed.harfaaCode === "string" && confirmed.harfaaCode) {
        setCaptainHarfaaCode(confirmed.harfaaCode);
      }
      rememberCaptainKey(key);
      openCaptain(clean, name, tradeOverride);
    } catch (reason) {
      finishing.current = false;
      const message = reason instanceof Error ? reason.message : "تعذر إتمام التسجيل.";
      if (message.includes("قيد التنفيذ") || message.includes("انتهت مهلة") || message.includes("تعذر تأكيد")) {
        setWaiting(true);
        setError("");
        return;
      }
      setError(message);
      setSaved(false);
    }
  }

  useEffect(() => {
    if (captain) return;
    let stop = false;
    const tradeOf = (text: string) => TRADES.find((item) => text.startsWith(item.name))?.id;
    void deskByDevice({ data: { deviceKey: deviceKey("captain"), purpose: "captain" } })
      .then((row) => {
        if (stop || row.state === "none") return;
        if (row.phone) setPhone(row.phone);
        if (row.name) setFullName(row.name);
        if ("harfaaCode" in row && typeof row.harfaaCode === "string" && row.harfaaCode) {
          setCaptainHarfaaCode(row.harfaaCode);
        }
        if ("nationalityType" in row && row.nationalityType === "foreign") {
          setResidentState((prev) => ({ ...prev, nationalityType: "foreign" }));
        }
        if (row.state === "rejected") {
          const reason = "rejectionReason" in row && typeof row.rejectionReason === "string" ? row.rejectionReason : "";
          setError(
            reason
              ? `رفضت الإدارة طلب توثيق الإقامة: ${reason}. صحّح البيانات وأعد الإرسال.`
              : "رفض فريق حرفة الاستمارة. صحّح البيانات وأعد الإرسال.",
          );
          return;
        }
        if (row.state === "pending") {
          setWaiting(true);
          return;
        }
        if (row.state === "approved" && row.code && row.phone) {
          void complete(row.phone, row.code, row.name || "كابتن", tradeOf(row.address || ""));
        }
      })
      .catch(() => undefined);
    return () => {
      stop = true;
    };
  }, [captain]);

  useEffect(() => {
    if (!welcome) return;
    const timer = window.setTimeout(() => setWelcome(false), 3000);
    return () => window.clearTimeout(timer);
  }, [welcome]);

  useEffect(() => {
    if (!waiting || editing) return;
    let stop = false;
    const tick = () => {
      const clean = toIraqiPhone(phone);
      if (!clean) return;
      void deskStatus({ data: { phone: clean, purpose: "captain", deviceKey: deviceKey("captain") } })
        .then((row) => {
          if (stop) return;
          if ("harfaaCode" in row && typeof row.harfaaCode === "string" && row.harfaaCode) {
            setCaptainHarfaaCode(row.harfaaCode);
          }
          if (row.state === "rejected") {
            stop = true;
            setWaiting(false);
            const reason = "rejectionReason" in row && typeof row.rejectionReason === "string" ? row.rejectionReason : "";
            setError(
              reason
                ? `رفضت الإدارة طلب توثيق الإقامة: ${reason}. صحّح البيانات وأعد الإرسال.`
                : "رفض فريق حرفة الاستمارة. صحّح البيانات وأعد الإرسال.",
            );
            return;
          }
          if (row.state !== "approved" || !("code" in row) || !row.code) return;
          const name = fullName.trim() || "كابتن";
          void complete(clean, row.code, name);
        })
        .catch(() => undefined);
    };
    tick();
    const timer = window.setInterval(tick, 3000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [waiting, editing, phone, fullName, years, age, tradeId, cityId, address, fitness, photo, accepted]);

  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [waiting]);

  const canResend = waiting && againAt > 0 && Date.now() >= againAt;
  const hasReadyCaptainId =
    residentState.nationalityType === "iraqi" &&
    !skipNationalId &&
    validateIraqiNationalId(captainNationalId).ok &&
    Boolean(nidImagePath || nidFile);

  async function uploadCaptainNationalIdImage(cleanPhone: string, key: string, file: File): Promise<string> {
    const body = new FormData();
    body.set("phone", cleanPhone);
    body.set("deviceKey", key);
    body.set("slot", "national_id");
    body.set("file", file);
    const res = await fetch("/api/verification-upload", {
      method: "POST",
      body,
      credentials: "same-origin",
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      storagePath?: string;
      error?: string;
    };
    if (!res.ok || !json.ok || !json.storagePath) {
      throw new Error(json.error || "تعذر رفع صورة البطاقة الوطنية.");
    }
    return json.storagePath;
  }

  function handleCaptainNidFilePick(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    event.target.value = "";
    if (!picked) return;
    setNidError("");
    const mime = (picked.type || "").toLowerCase();
    const validType =
      mime === "image/jpeg" ||
      mime === "image/jpg" ||
      mime === "image/png" ||
      mime === "image/webp" ||
      (!mime && /\.(jpe?g|png|webp)$/i.test(picked.name));
    if (!validType) {
      setNidError("يُسمح فقط بصور بصيغة JPG أو PNG أو WEBP.");
      return;
    }
    if (picked.size <= 0 || picked.size > MAX_RESIDENT_IMAGE_BYTES) {
      setNidError("حجم صورة البطاقة الوطنية يتجاوز 5MB.");
      return;
    }
    const nextPreview = URL.createObjectURL(picked);
    setNidPreview((old) => {
      if (old.startsWith("blob:")) URL.revokeObjectURL(old);
      return nextPreview;
    });
    setNidFile(picked);
    setNidImagePath("");
    setSkipNationalId(false);

    const cleanPhone = toIraqiPhone(phone);
    if (cleanPhone) {
      const key = deviceKey("captain");
      setNidUploading(true);
      void uploadCaptainNationalIdImage(cleanPhone, key, picked)
        .then((storagePath) => {
          setNidImagePath(storagePath);
          setNidError("");
        })
        .catch((reason) => {
          setNidError(reason instanceof Error ? reason.message : "تعذر رفع صورة البطاقة الوطنية.");
        })
        .finally(() => {
          setNidUploading(false);
        });
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const name = fullName.trim();
    const clean = toIraqiPhone(phone);
    const experience = Number(years);
    const yearsOld = Number(age);
    if (name.length < 2) {
      setError("اكتب الاسم. فريق حرفة يراه في اللوحة.");
      setSaved(false);
      return;
    }
    try {
      assertRealPersonName(name);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "اكتب الاسم الحقيقي.");
      setSaved(false);
      return;
    }
    if (!clean) {
      setError("رقم الهاتف عراقي من 11 خانة ويبدأ بـ 07.");
      setSaved(false);
      return;
    }
    if (!trade) {
      setError("اختر الحرفة.");
      setSaved(false);
      return;
    }
    if (!Number.isFinite(yearsOld) || yearsOld < 18 || yearsOld > 80) {
      setError("اكتب العمر بين 18 و 80.");
      setSaved(false);
      return;
    }
    if (!accepted) {
      setError("وافق على شروط الاستخدام أولاً.");
      setSaved(false);
      return;
    }
    const first = !captain;
    const dossier = [trade?.name || tradeId, `العمر ${Math.round(yearsOld)}`, Number.isFinite(experience) && experience > 0 ? `خبرة ${Math.round(experience)} سنة` : "", fitness, "بغداد"].filter(Boolean).join(" · ");
    if (!first) {
      setError("");
      setSaved(false);
      setSending(true);
      try {
        await requestAccessCode({ data: { phone: clean, purpose: "captain", name, address: dossier, deviceKey: deviceKey("captain"), revise: true } });
        setCaptain({
          name,
          phone: clean,
          tradeId,
          cityId,
          area: address.trim(),
          price: captain?.price ?? 25000,
          years: Number.isFinite(experience) ? Math.min(40, Math.round(experience)) : 0,
          bio: captain?.bio ?? "",
          available: captain?.available ?? true,
          offer: captain?.offer ?? 0,
          rating: captain?.rating ?? 0,
          ratingCount: captain?.ratingCount ?? 0,
          age: Number.isFinite(yearsOld) ? Math.round(yearsOld) : 0,
          fitness,
          photo,
          revision: (captain?.revision ?? 0) + 1,
        });
        setSaved(true);
      } catch (reason) {
        setSaved(false);
        setError(reason instanceof Error ? reason.message : "تعذر إرسال التعديل.");
      } finally {
        setSending(false);
      }
      return;
    }
      const residentError = first ? validateResidentFields(residentState) : null;
      if (residentError) {
        setError(residentError);
        setSaved(false);
        return;
      }
      let cleanCaptainNationalId = "";
      if (residentState.nationalityType === "iraqi" && !skipNationalId) {
        const nidCheck = validateIraqiNationalId(captainNationalId);
        if (!nidCheck.ok) {
          setError(`${nidCheck.issue} أرفق الرقم الوطني ليفتح حساب الكابتن فوراً، أو فعّل خيار التسجيل بدون رقم وطني بانتظار موافقة فريق حرفة.`);
          setSaved(false);
          return;
        }
        if (!nidImagePath && !nidFile) {
          setError("يرجى إرفاق صورة البطاقة الوطنية (JPG أو PNG أو WEBP) ليفتح حساب الكابتن فوراً، أو اختر الإرسال بانتظار سماح فريق حرفة.");
          setSaved(false);
          return;
        }
        if (nidError) {
          setError(nidError);
          setSaved(false);
          return;
        }
        cleanCaptainNationalId = nidCheck.clean;
      }
      setError("");
      setSaved(false);
      setSending(true);
      try {
        const key = deviceKey("captain");
        let residentPayload:
          | {
              passportNumber: string;
              residencyExpiryDate: string;
              passportImagePath: string;
              residencyImagePath: string;
              selfieWithPassportPath: string;
            }
          | undefined;
        let captainIdImage = "";
        if (residentState.nationalityType === "foreign") {
          residentPayload = await uploadPendingResidentFiles({
            phone: clean,
            deviceKey: key,
            state: residentState,
            setState: setResidentState,
          });
        } else if (!skipNationalId && cleanCaptainNationalId) {
          captainIdImage = nidImagePath;
          if (!captainIdImage && nidFile) {
            setNidUploading(true);
            try {
              captainIdImage = await uploadCaptainNationalIdImage(clean, key, nidFile);
              setNidImagePath(captainIdImage);
            } finally {
              setNidUploading(false);
            }
          }
        }
        setWaiting(true);
        try {
          const row = await deskStatus({ data: { phone: clean, purpose: "captain", deviceKey: key } });
          if (row.state === "approved" && "code" in row && row.code) {
            await complete(clean, row.code, name);
            return;
          }
        } catch {
          /* الرقم العراقي يكفي لفتح مسار المصادقة */
        }
        const sent = await requestAccessCode({
          data: {
            phone: clean,
            purpose: "captain",
            name,
            address: dossier,
            deviceKey: key,
            nationalityType: residentState.nationalityType,
            captainNationalId: cleanCaptainNationalId,
            captainNationalIdImagePath: captainIdImage,
            resident: residentPayload,
          },
        });
        if ("harfaaCode" in sent && typeof sent.harfaaCode === "string" && sent.harfaaCode) {
          setCaptainHarfaaCode(sent.harfaaCode);
        }
        if (sent.state === "active") {
          setWaiting(false);
          openCaptain(clean, name);
          return;
        }
        if (sent.state === "approved") {
          const again = await deskStatus({ data: { phone: clean, purpose: "captain", deviceKey: key } });
          if ("harfaaCode" in again && typeof again.harfaaCode === "string" && again.harfaaCode) {
            setCaptainHarfaaCode(again.harfaaCode);
          }
          if (again.state === "approved" && "code" in again && again.code) {
            await complete(clean, again.code, name);
            return;
          }
        }
        setAgainAt(Number(sent.retryAt) || Date.now() + 15 * 60 * 1000);
      } catch (reason) {
        setWaiting(false);
        setAgainAt(0);
        setError(reason instanceof Error ? reason.message : "تعذر إرسال الطلب.");
      } finally {
        setSending(false);
      }
      return;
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
          {captain ? "أُرسل التعديل إلى لوحة فريق حرفة. يمكن الموافقة عليه كإعادة إرسال." : `تم الحفظ: ${nameOf(fullName)} · ${trade.name} · ${yearsLabel(Math.min(40, Math.round(Number(years) || 1)))}`}
        </p>
      )}
      <label className="grid gap-1.5 text-sm font-medium">
        الاسم الكامل
        <span className="text-xs font-normal text-stone">إلزامي كما في الهوية. رقم واحد لحساب الكابتن، واسم واحد. إذا اكتملت الاستمارة يُفتح التطبيق، ويراجعها فريق حرفة بعد الفتح.</span>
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
      {!editing && (
        <>
          <NationalityVerificationFields
            state={residentState}
            setState={setResidentState}
            phone={phone}
            deviceKey={deviceKey("captain")}
            disabled={sending}
          />
          {residentState.nationalityType === "iraqi" && (
            <section className="grid gap-3 rounded-2xl bg-sand/70 p-3 ring-1 ring-line">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <IdCard className="size-4 text-[#123a66]" />
                  <span className="text-sm font-bold text-ink">الرقم الوطني ورمز التعريف للكابتن</span>
                </div>
                <span className="rounded-full bg-[#123a66] px-2.5 py-0.5 text-[11px] font-bold text-white">
                  مطلوب لفتح الحساب فوراً
                </span>
              </div>
              <div className="flex items-start gap-2 rounded-xl bg-[#10233d] px-3 py-2 text-xs leading-5 text-white">
                <ShieldAlert className="mt-0.5 size-4 shrink-0 text-[#f0c014]" />
                <p>
                  هذا الإجراء خاص بالكابتن فقط: يجب إرفاق الرقم الوطني وصورة البطاقة الوطنية لكي يفتح حساب الكابتن فوراً، ويُصدر لك رمز تعريف خاص إلى جانب الرقم الوطني ليتمكن فريق حرفة من تمييز حسابك.
                </p>
              </div>

              {!skipNationalId && (
                <>
                  <label className="grid gap-1 text-xs font-bold">
                    <span>الرقم الوطني (١٢ رقماً)</span>
                    <input
                      value={captainNationalId}
                      onChange={(e) => setCaptainNationalId(normalizeDigits(e.target.value).slice(0, 12))}
                      inputMode="numeric"
                      dir="ltr"
                      disabled={sending}
                      placeholder="199512345678"
                      className="h-11 rounded-xl bg-paper px-3 font-mono text-sm font-bold tracking-widest outline-none ring-1 ring-line focus:ring-[#123a66]"
                    />
                  </label>

                  <label className="grid gap-2 rounded-2xl bg-paper p-3 ring-1 ring-line transition hover:ring-[#123a66]">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-ink">صورة البطاقة الوطنية الموحدة</p>
                        <p className="mt-0.5 text-[11px] leading-4 text-stone">
                          JPG أو PNG أو WEBP بحد أقصى 5MB — محفوظة في خزنة سرية مشفّرة
                        </p>
                      </div>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                          nidUploading
                            ? "bg-[#123a66] text-white"
                            : nidImagePath
                              ? "bg-[#146c36] text-white"
                              : nidFile
                                ? "bg-[#f0c014] text-[#1c1712]"
                                : "bg-sand text-ink"
                        }`}
                      >
                        {nidUploading ? (
                          <>
                            <Loader2 className="size-3 animate-spin" />
                            يرفع
                          </>
                        ) : nidImagePath ? (
                          <>
                            <CheckCircle2 className="size-3" />
                            مؤمّن
                          </>
                        ) : (
                          <>
                            <Upload className="size-3" />
                            رفع الصورة
                          </>
                        )}
                      </span>
                    </div>
                    {nidPreview && (
                      <div className="flex items-center gap-3 rounded-xl bg-sand/60 p-2">
                        <img
                          src={nidPreview}
                          alt="صورة البطاقة الوطنية"
                          className="size-12 shrink-0 rounded-lg object-cover ring-1 ring-line"
                        />
                        <p className="truncate text-[11px] font-bold text-ink">
                          {nidFile?.name || "صورة البطاقة الوطنية"}
                        </p>
                      </div>
                    )}
                    {nidError && <p className="text-xs font-bold text-[#9f1d1d]">{nidError}</p>}
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                      disabled={sending || nidUploading}
                      onChange={handleCaptainNidFilePick}
                      className="sr-only"
                    />
                  </label>
                </>
              )}

              <label className="flex items-start gap-2 rounded-xl bg-paper/80 px-3 py-2 text-xs font-semibold leading-5 text-ink ring-1 ring-line">
                <input
                  type="checkbox"
                  checked={skipNationalId}
                  disabled={sending}
                  onChange={(e) => setSkipNationalId(e.target.checked)}
                  className="mt-0.5 size-4 shrink-0"
                />
                <span>
                  إرسال الطلب بدون رقم وطني الآن (يبقى حساب الكابتن مغلقاً بانتظار سماح فريق حرفة أو تجاهل الموافقة)
                </span>
              </label>
            </section>
          )}
        </>
      )}
      <p className="text-xs leading-5 text-[#3d6b52]">النطاق العراق. لا يُطلب حي أو مدينة. الطلب يصل بموقع الهاتف ورقمه.</p>
      <FormAlert text={error} />
      <TermsNote />
      <label className="flex items-center gap-2 text-sm font-bold leading-6">
        <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="size-5 shrink-0" />
        <span>
          أوافق على جميع <Link to="/terms" className="text-[#123a66] underline">شروط الاستخدام</Link>
        </span>
      </label>
      {captainHarfaaCode && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#10233d] px-3.5 py-2.5 text-white">
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-[#f0c014]">رمز التعريف الخاص بالكابتن (إلى جانب الرقم الوطني)</p>
            <p dir="ltr" className="mt-0.5 font-mono text-sm font-extrabold tracking-wider">
              {captainHarfaaCode}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(captainHarfaaCode);
              setCopiedCode(true);
              window.setTimeout(() => setCopiedCode(false), 1800);
            }}
            className="inline-flex h-8 items-center gap-1 rounded-xl bg-white/15 px-2.5 text-xs font-bold text-white"
          >
            <Copy className="size-3.5" />
            <span>{copiedCode ? "تم النسخ" : "نسخ"}</span>
          </button>
        </div>
      )}
      {editing ? null : waiting && (
        <p className="rounded-xl bg-[#123a66]/10 px-3 py-2 text-sm font-semibold leading-6 text-[#123a66]">
          {residentState.nationalityType === "foreign"
            ? "تم استلام طلبك ووثائق الإقامة. حسابك قيد المراجعة ولن يتمكن من استقبال أو تنفيذ الطلبات حتى موافقة الإدارة."
            : "حساب الكابتن قيد المراجعة ولن يفتح حتى ترفق الرقم الوطني أعلاه، أو يسمح فريق حرفة بذلك أو يتجاهل الموافقة."}
        </p>
      )}
      <button
        type="submit"
        disabled={sending || nidUploading || (waiting && !canResend && !hasReadyCaptainId && !captain)}
        className="h-12 rounded-xl bg-copper font-semibold text-on-copper disabled:opacity-70"
      >
        {captain
          ? "حفظ التعديل"
          : sending
            ? "جارٍ حفظ الطلب والوثائق…"
            : waiting && hasReadyCaptainId
              ? "إرفاق الرقم الوطني وفتح الحساب فوراً"
              : waiting && !canResend
                ? residentState.nationalityType === "foreign"
                  ? "قيد المراجعة"
                  : "بانتظار الرقم الوطني أو سماح الفريق"
                : canResend
                  ? "أعد الإرسال"
                  : skipNationalId
                    ? "إرسال الطلب (بانتظار سماح الفريق)"
                    : "إرفاق الرقم الوطني وفتح الحساب فوراً"}
      </button>
    </form>
  );
}

function nameOf(value: string) {
  return value.trim() || "الكابتن";
}