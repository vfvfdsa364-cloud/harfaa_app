import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  BadgeCheck,
  Briefcase,
  Camera,
  Check,
  ClipboardList,
  Clock3,
  Copy,
  Eye,
  EyeOff,
  MapPin,
  Phone,
  ShieldCheck,
  Star,
  UserRound,
  Wallet,
} from "lucide-react";
import { useEffect, useState, type ChangeEvent } from "react";
import { HarfaaShieldSealIcon } from "@/components/artisan-icons";
import { OfficialNationalIdSection } from "@/components/official-id-notice";
import { SupportChatCard } from "@/components/support-chat-card";
import { CITIES, TRADES, cityById, tradeById } from "@/data/catalog";
import { AppMark, squareJpeg } from "@/lib/brand";
import { cn } from "@/lib/cn";
import { captainDeviceKey, deviceKey } from "@/lib/device-key";
import { readMyHarfaaCode } from "@/lib/harfaa-code";
import { iqd, yearsLabel } from "@/lib/format";
import { isIraqiPhone } from "@/lib/phone";
import {
  maskNationalId,
  normalizeDigits,
  type CaptainIdentityStatus,
} from "@/lib/captain-identity";
import {
  readCaptainIdentityProfile,
  submitCaptainIdentityProfile,
  type CaptainIdentityRecord,
} from "@/lib/profile-support";
import { submitProfile } from "@/lib/revision";
import { useApp } from "@/lib/store";

function statusMeta(status: CaptainIdentityStatus | "NONE") {
  switch (status) {
    case "AUTO_APPROVED":
      return {
        label: "مقبولة تلقائياً ✓",
        tone: "bg-[#146c36] text-white",
        desc: "جميع معلوماتك صريحة وصحيحة، قُبلت الاستمارة تلقائياً ووصلت للوحة الإدارة.",
      };
    case "APPROVED":
      return {
        label: "معتمدة نهائياً ✓",
        tone: "bg-[#146c36] text-white",
        desc: "تم فحص استمارتك والموافقة النهائية عليها من فريق حرفة.",
      };
    case "NEEDS_REVIEW":
      return {
        label: "بانتظار الفحص والموافقة النهائية",
        tone: "bg-[#C89612] text-[#10233d]",
        desc: "وصلت الاستمارة إلى لوحة الإدارة للفحص لوجود نقص أو ملاحظة تحتاج مراجعة.",
      };
    case "REJECTED":
      return {
        label: "مرفوضة — تحتاج تصحيح",
        tone: "bg-[#9f1d1d] text-white",
        desc: "يرجى تصحيح الملاحظات أدناه وإعادة إرسال الاستمارة.",
      };
    default:
      return {
        label: "غير مرسلة بعد",
        tone: "bg-white/15 text-white",
        desc: "أكمل الاسم الصريح والرقم الوطني لتوثيق ملفك وإرساله للوحة.",
      };
  }
}

function InfoTile({
  label,
  value,
  dir,
}: {
  label: string;
  value: string;
  dir?: "ltr" | "rtl";
}) {
  return (
    <div className="rounded-2xl bg-sand/50 px-3.5 py-2.5 ring-1 ring-line/60">
      <p className="text-[11px] font-medium text-stone">{label}</p>
      <p dir={dir} className="mt-0.5 truncate text-sm font-bold text-ink">
        {value || "—"}
      </p>
    </div>
  );
}

export function UserProfilePanel({ embedded = false }: { embedded?: boolean }) {
  const role = useApp((s) => s.role);
  const captain = useApp((s) => s.captain);
  const setCaptain = useApp((s) => s.setCaptain);
  const customerName = useApp((s) => s.customerName);
  const phone = useApp((s) => s.phone);
  const cityId = useApp((s) => s.cityId);
  const homeLabel = useApp((s) => s.homeLabel);
  const customerWallet = useApp((s) => s.customerWallet);
  const openGate = useApp((s) => s.openGate);
  const register = useApp((s) => s.register);
  const setCity = useApp((s) => s.setCity);

  const isCaptain = role === "captain" && Boolean(captain?.phone);

  return (
    <div className={cn("harfaa-fade-up grid gap-4", !embedded && "mx-auto max-w-2xl pb-6")}>
      {isCaptain && captain ? (
        <CaptainProfileView captain={captain} onUpdateCaptain={setCaptain} embedded={embedded} />
      ) : (
        <CustomerProfileView
          customerName={customerName}
          phone={phone}
          cityId={cityId}
          homeLabel={homeLabel}
          customerWallet={customerWallet}
          onOpenGate={() => openGate(null)}
          onRegister={register}
          onSetCity={setCity}
          embedded={embedded}
        />
      )}
      <p className="flex items-center justify-center gap-1.5 pt-1 text-xs text-stone">
        <HarfaaShieldSealIcon className="size-4 text-[#146c36]" />
        <span>منظومة حرفة محمية باتصال مشفر وتدقيق خادم مستمر</span>
      </p>
    </div>
  );
}

function CaptainProfileView({
  captain,
  onUpdateCaptain,
  embedded = false,
}: {
  captain: NonNullable<ReturnType<typeof useApp.getState>["captain"]>;
  onUpdateCaptain: (next: NonNullable<ReturnType<typeof useApp.getState>["captain"]>) => void;
  embedded?: boolean;
}) {
  const [record, setRecord] = useState<CaptainIdentityRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showId, setShowId] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [harfaaCode, setHarfaaCode] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);

  const [fullName, setFullName] = useState(captain.name || "");
  const [nationalId, setNationalId] = useState("");
  const [tradeId, setTradeId] = useState(captain.tradeId || "");
  const [cityId, setCityId] = useState(captain.cityId || "");
  const [address, setAddress] = useState(captain.area || "");
  const [age, setAge] = useState(captain.age ? String(captain.age) : "");
  const [years, setYears] = useState(String(captain.years || 0));
  const [bio, setBio] = useState(captain.bio || "");
  const [photo, setPhoto] = useState(captain.photo || "");

  useEffect(() => {
    let stop = false;
    async function load() {
      setLoading(true);
      try {
        const key = await captainDeviceKey(captain.phone).catch(() => deviceKey("captain"));
        const [data, codeRow] = await Promise.all([
          readCaptainIdentityProfile({
            data: { phone: captain.phone, deviceKey: key },
          }),
          readMyHarfaaCode({
            data: { phone: captain.phone, role: "captain", deviceKey: key },
          }).catch(() => null),
        ]);
        if (stop) return;
        setRecord(data);
        if (data.harfaaCode) setHarfaaCode(data.harfaaCode);
        else if (codeRow?.code) setHarfaaCode(codeRow.code);
        if (data.fullName) setFullName(data.fullName);
        if (data.nationalId) setNationalId(data.nationalId);
        if (data.tradeId) setTradeId(data.tradeId);
        if (data.cityId) setCityId(data.cityId);
        if (data.address) setAddress(data.address);
        if (data.age != null) setAge(String(data.age));
        if (data.years) setYears(String(data.years));
        if (data.bio) setBio(data.bio);
        if (data.photo) setPhoto(data.photo);
      } catch {
        const key = await captainDeviceKey(captain.phone).catch(() => deviceKey("captain"));
        void readMyHarfaaCode({
          data: { phone: captain.phone, role: "captain", deviceKey: key },
        })
          .then((res) => {
            if (!stop && res.code) setHarfaaCode(res.code);
          })
          .catch(() => undefined);
      } finally {
        if (!stop) setLoading(false);
      }
    }
    void load();
    return () => {
      stop = true;
    };
  }, [captain.phone]);

  async function onPickPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const next = await squareJpeg(file);
      setPhoto(next);
    } catch {
      setFeedback({ kind: "err", text: "تعذر تجهيز الصورة. جرّب صورة أخرى." });
    }
  }

  async function handleSubmit() {
    setSaving(true);
    setFeedback(null);
    try {
      const key = await captainDeviceKey(captain.phone).catch(() => deviceKey("captain"));
      const res = await submitCaptainIdentityProfile({
        data: {
          phone: captain.phone,
          deviceKey: key,
          fullName,
          nationalId: normalizeDigits(nationalId),
          tradeId,
          cityId,
          address,
          age: age.trim() ? Number(age) : null,
          years: Number(years) || 0,
          bio,
          photo,
        },
      });
      setRecord(res.record);
      if (res.status === "AUTO_APPROVED") {
        onUpdateCaptain({
          ...captain,
          name: res.record.fullName || captain.name,
          tradeId: res.record.tradeId || captain.tradeId,
          cityId: res.record.cityId || captain.cityId,
          area: res.record.address || captain.area,
          age: res.record.age ?? captain.age,
          years: res.record.years ?? captain.years,
          bio: res.record.bio || captain.bio,
          photo: res.record.photo || captain.photo,
        });
        setFeedback({
          kind: "ok",
          text: "تم قبول الاستمارة تلقائياً وحفظ معلوماتك الصريحة وإرسالها إلى لوحة الإدارة.",
        });
      } else {
        setFeedback({
          kind: "warn",
          text: "وصلت الاستمارة إلى لوحة الإدارة للفحص والموافقة النهائية لوجود ملاحظات تحتاج مراجعة أو إكمال.",
        });
      }
    } catch (reason) {
      setFeedback({
        kind: "err",
        text: reason instanceof Error ? reason.message : "تعذر إرسال الاستمارة حالياً.",
      });
    } finally {
      setSaving(false);
    }
  }

  const badge = statusMeta(record?.status ?? "NONE");
  const trade = tradeById(tradeId || captain.tradeId);
  const city = cityById(cityId || captain.cityId);

  return (
    <>
      <header className="overflow-hidden rounded-[1.5rem] bg-[#1c1712] p-4 text-[#fff8f4] shadow-md">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3.5">
            {photo?.startsWith("data:image/") ? (
              <img src={photo} alt="" className="size-16 shrink-0 rounded-2xl object-cover ring-2 ring-white/25" />
            ) : (
              <AppMark captain className="size-16 shrink-0 rounded-2xl object-cover ring-2 ring-white/25" />
            )}
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-bold text-[#f0c014]">
                <Briefcase className="size-3" />
                ملف الكابتن الشخصي
              </span>
              {embedded ? (
                <h2 className="mt-1 truncate text-xl font-bold">{fullName || captain.name}</h2>
              ) : (
                <h1 className="mt-1 truncate text-xl font-bold">{fullName || captain.name}</h1>
              )}
              <p dir="ltr" className="text-xs text-white/75">
                {captain.phone}
              </p>
              {harfaaCode && (
                <p className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-[#f0c014]/20 px-2 py-0.5 text-[11px] font-bold text-[#f0c014]">
                  <span>رمز التعريف:</span>
                  <span dir="ltr" className="font-mono tracking-wider">{harfaaCode}</span>
                </p>
              )}
            </div>
          </div>
          <span className={cn("shrink-0 rounded-full px-3 py-1 text-[11px] font-bold", badge.tone)}>
            {badge.label}
          </span>
        </div>

        <p className="mt-3 rounded-xl bg-white/10 px-3 py-2 text-xs leading-5 text-white/85">
          {badge.desc}
        </p>

        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-white/5 px-2 py-2">
            <p className="text-[11px] text-white/60">التقييم</p>
            <p className="mt-0.5 flex items-center justify-center gap-1 text-sm font-bold tabular-nums">
              <Star className="size-3.5 fill-[#f0c014] text-[#f0c014]" />
              {captain.rating > 0 ? captain.rating.toFixed(1) : "جديد"}
            </p>
          </div>
          <div className="rounded-xl bg-white/5 px-2 py-2">
            <p className="text-[11px] text-white/60">الخبرة</p>
            <p className="mt-0.5 text-sm font-bold">{yearsLabel(Number(years) || captain.years)}</p>
          </div>
          <div className="rounded-xl bg-white/5 px-2 py-2">
            <p className="text-[11px] text-white/60">الأجرة الأساسية</p>
            <p className="mt-0.5 text-sm font-bold tabular-nums">{iqd(captain.price)}</p>
          </div>
        </div>
      </header>

      <OfficialNationalIdSection
        phone={captain.phone}
        role="captain"
        initialNationalId={nationalId}
        harfaaCode={harfaaCode}
      />

      <section className="rounded-[1.5rem] bg-paper p-4 text-ink shadow-sm ring-1 ring-line">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-bold">معلوماتي الكاملة</h3>
          <Link to="/captain/earn" className="text-xs font-bold text-[#146c36] underline">
            محفظة الكابتن والأرباح
          </Link>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <InfoTile label="الاسم الصريح" value={fullName || captain.name} />
          <InfoTile label="رقم الهاتف" value={captain.phone} dir="ltr" />
          <InfoTile label="رمز الكابتن" value={record?.publicCode || "—"} dir="ltr" />
          <InfoTile label="الحرفة" value={trade?.name ?? "غير محددة"} />
          <InfoTile label="المحافظة" value={city?.name ?? "غير محددة"} />
          <InfoTile label="العنوان التفصيلي" value={address || captain.area || "—"} />
          <InfoTile label="العمر" value={age ? `${age} سنة` : "—"} />
        </div>

        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#10233d] px-3.5 py-2.5 text-white">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[#f0c014]">
                رمز التعريف الخاص بالكابتن
              </p>
              <p dir="ltr" className="mt-0.5 font-mono text-sm font-extrabold tracking-wider">
                {harfaaCode || "جارٍ التوليد…"}
              </p>
            </div>
            {harfaaCode && (
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(harfaaCode);
                  setCopiedCode(true);
                  window.setTimeout(() => setCopiedCode(false), 1800);
                }}
                className="harfaa-tap inline-flex h-9 items-center gap-1 rounded-xl bg-white/15 px-2.5 text-xs font-bold text-white"
              >
                {copiedCode ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                <span>{copiedCode ? "نُسخ" : "نسخ"}</span>
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#123a66]/5 px-3.5 py-2.5 ring-1 ring-[#123a66]/15">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[#123a66]">
                الرقم الوطني (سري — يظهر لك ولإدارة حرفة فقط)
              </p>
              <p dir="ltr" className="mt-0.5 text-sm font-bold tracking-wider text-ink">
                {nationalId
                  ? showId
                    ? normalizeDigits(nationalId)
                    : maskNationalId(nationalId)
                  : "لم يُدخل بعد"}
              </p>
            </div>
            {nationalId && (
              <button
                type="button"
                onClick={() => setShowId((v) => !v)}
                className="harfaa-tap inline-flex h-9 items-center gap-1 rounded-xl bg-white px-2.5 text-xs font-bold text-[#123a66] ring-1 ring-line"
              >
                {showId ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                <span>{showId ? "إخفاء" : "عرض"}</span>
              </button>
            )}
          </div>
        </div>
        {record?.fileState === "soon" && (
          <p className="mt-2 text-xs font-bold text-[#5c4100]">ملف الهوية ينتهي خلال أسبوعين. أكّد بياناتك لتجديده.</p>
        )}
        {record?.fileState === "expired" && (
          <p className="mt-2 text-xs font-bold text-[#9f1d1d]">ملف الهوية منتهٍ. لا تصلك طلبات جديدة حتى التجديد، والطلبات الجارية تكمل.</p>
        )}
      </section>

      <section className="rounded-[1.5rem] bg-paper p-4 text-ink shadow-sm ring-1 ring-line">
        <div className="flex items-start gap-2.5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#146c36]/10 text-[#146c36]">
            <ShieldCheck className="size-5" />
          </span>
          <div>
            <h3 className="text-base font-bold">استمارة الهوية والمعلومات الصريحة (للكابتن فقط)</h3>
            <p className="mt-0.5 text-xs leading-5 text-stone">
              تصل هذه الاستمارة إلى لوحة المالك. إذا كانت جميع المعلومات صحيحة وصريحة يقبلها النظام تلقائياً، أما إذا فيها نقص أو خلل فتُفحص من الإدارة قبل الموافقة النهائية.
            </p>
          </div>
        </div>

        {loading && <p className="mt-3 text-xs text-stone">جاري تحميل حالة الاستمارة…</p>}

        {record?.ownerNote && (
          <div className="mt-3 rounded-2xl bg-[#123a66]/10 p-3 text-xs leading-5 text-[#123a66]">
            <p className="font-bold">ملاحظة فريق حرفة:</p>
            <p className="mt-0.5">{record.ownerNote}</p>
          </div>
        )}

        {record && record.issues.length > 0 && record.status !== "APPROVED" && (
          <div className="mt-3 rounded-2xl bg-[#C89612]/15 p-3 text-xs leading-5 text-[#5c4100] ring-1 ring-[#C89612]/40">
            <p className="flex items-center gap-1.5 font-bold">
              <AlertTriangle className="size-4 shrink-0" />
              ملاحظات تحتاج مراجعة أو إكمال:
            </p>
            <ul className="mt-1.5 list-disc space-y-1 ps-5">
              {record.issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-4 grid gap-3">
          <label className="grid gap-1 text-xs font-bold">
            <span>الاسم الصريح الكامل (ثلاثي أو رباعي)</span>
            <input
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="مثال: علي حسن كريم العراقي"
              className="h-11 rounded-xl bg-sand/50 px-3 text-sm font-medium outline-none ring-1 ring-line focus:ring-[#146c36]"
            />
          </label>

          <label className="grid gap-1 text-xs font-bold">
            <span>الرقم الوطني (١٢ رقماً — البطاقة الوطنية الموحدة)</span>
            <input
              value={nationalId}
              onChange={(e) => setNationalId(normalizeDigits(e.target.value).slice(0, 12))}
              inputMode="numeric"
              dir="ltr"
              readOnly={Boolean(record?.hasForm && normalizeDigits(nationalId).length === 12)}
              placeholder="199512345678"
              className="h-11 rounded-xl bg-sand/50 px-3 text-sm font-bold tracking-widest outline-none ring-1 ring-line focus:ring-[#146c36] read-only:opacity-80"
            />
            <span className="text-[11px] font-normal text-stone">
              {record?.hasForm && normalizeDigits(nationalId).length === 12
                ? "الرقم والرمز ثابتان. التعديل من المالك مع سبب مسجّل."
                : "محفوظ بسرية تامة — لا يظهر للزبائن نهائياً."}
            </span>
          </label>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="grid gap-1 text-xs font-bold">
              <span>الحرفة</span>
              <select
                value={tradeId}
                onChange={(e) => setTradeId(e.target.value)}
                className="h-11 rounded-xl bg-sand/50 px-2.5 text-sm font-medium outline-none ring-1 ring-line"
              >
                <option value="">اختر الحرفة</option>
                {TRADES.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="grid gap-1 text-xs font-bold">
              <span>المحافظة</span>
              <select
                value={cityId}
                onChange={(e) => setCityId(e.target.value)}
                className="h-11 rounded-xl bg-sand/50 px-2.5 text-sm font-medium outline-none ring-1 ring-line"
              >
                <option value="">اختر المحافظة</option>
                {CITIES.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="grid gap-1 text-xs font-bold">
            <span>العنوان التفصيلي (المنطقة والحي)</span>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="مثال: الكرادة داخل - قرب ساحة كهرمانة"
              className="h-11 rounded-xl bg-sand/50 px-3 text-sm font-medium outline-none ring-1 ring-line focus:ring-[#146c36]"
            />
          </label>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="grid gap-1 text-xs font-bold">
              <span>العمر (بالسنوات)</span>
              <input
                value={age}
                onChange={(e) => setAge(normalizeDigits(e.target.value).slice(0, 2))}
                inputMode="numeric"
                placeholder="مثال: 30"
                className="h-11 rounded-xl bg-sand/50 px-3 text-sm font-medium outline-none ring-1 ring-line"
              />
            </label>

            <label className="grid gap-1 text-xs font-bold">
              <span>سنوات الخبرة</span>
              <input
                value={years}
                onChange={(e) => setYears(normalizeDigits(e.target.value).slice(0, 2))}
                inputMode="numeric"
                placeholder="مثال: 5"
                className="h-11 rounded-xl bg-sand/50 px-3 text-sm font-medium outline-none ring-1 ring-line"
              />
            </label>
          </div>

          <label className="grid gap-1 text-xs font-bold">
            <span>نبذة مختصرة عن عملك</span>
            <textarea
              value={bio}
              onChange={(e) => setBio(e.target.value.slice(0, 260))}
              rows={2}
              placeholder="اكتب نبذة بسيطة عن خبرتك ونوع الأعمال التي تقدمها"
              className="rounded-xl bg-sand/50 px-3 py-2 text-sm font-medium outline-none ring-1 ring-line"
            />
          </label>

          <div className="flex items-center justify-between gap-3 rounded-2xl bg-sand/40 px-3.5 py-2.5 ring-1 ring-line/70">
            <div className="flex items-center gap-2.5">
              <Camera className="size-4 text-[#123a66]" />
              <span className="text-xs font-bold">تحديث الصورة الشخصية (اختياري)</span>
            </div>
            <label className="harfaa-tap cursor-pointer rounded-xl bg-[#123a66] px-3 py-1.5 text-xs font-bold text-white">
              اختر صورة
              <input
                type="file"
                accept="image/*"
                onChange={(e) => void onPickPhoto(e)}
                className="hidden"
              />
            </label>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSubmit()}
            className="harfaa-tap mt-1 inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#146c36] text-sm font-bold text-white shadow-sm disabled:opacity-50"
          >
            {record?.status === "AUTO_APPROVED" || record?.status === "APPROVED" ? (
              <BadgeCheck className="size-5" />
            ) : (
              <Clock3 className="size-5" />
            )}
            <span>{saving ? "جاري فحص وإرسال الاستمارة…" : "حفظ وإرسال الاستمارة إلى اللوحة"}</span>
          </button>

          {feedback && (
            <p
              className={cn(
                "rounded-2xl px-3.5 py-2.5 text-xs font-bold leading-5",
                feedback.kind === "ok"
                  ? "bg-[#146c36]/10 text-[#146c36]"
                  : feedback.kind === "warn"
                    ? "bg-[#C89612]/20 text-[#5c4100]"
                    : "bg-[#9f1d1d]/10 text-[#9f1d1d]",
              )}
            >
              {feedback.text}
            </p>
          )}
        </div>
      </section>

      <SupportChatCard
        role="captain"
        phone={captain.phone}
        senderName={fullName || captain.name}
      />
    </>
  );
}

function CustomerProfileView({
  customerName,
  phone,
  cityId,
  homeLabel,
  customerWallet,
  onOpenGate,
  onRegister,
  onSetCity,
  embedded = false,
}: {
  customerName: string;
  phone: string;
  cityId: string;
  homeLabel: string;
  customerWallet: number;
  onOpenGate: () => void;
  onRegister: (name: string, phone: string, address?: string) => void;
  onSetCity: (id: string) => void;
  embedded?: boolean;
}) {
  const registered = isIraqiPhone(phone);
  const city = cityById(cityId);
  const [editing, setEditing] = useState(false);
  const [nameInput, setNameInput] = useState(customerName || "");
  const [cityInput, setCityInput] = useState(cityId || "baghdad");
  const [addressInput, setAddressInput] = useState(homeLabel || "");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [customerCode, setCustomerCode] = useState("");
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    if (!registered) {
      setCustomerCode("");
      return;
    }
    let stop = false;
    void readMyHarfaaCode({
      data: { phone, role: "customer", deviceKey: deviceKey("customer") },
    })
      .then((res) => {
        if (!stop && res.code) setCustomerCode(res.code);
      })
      .catch(() => undefined);
    return () => {
      stop = true;
    };
  }, [registered, phone]);

  async function saveCustomer() {
    const cleanName = nameInput.trim();
    if (cleanName.length < 2) {
      setMsg("اكتب اسمك بشكل واضح أولاً.");
      return;
    }
    setSaving(true);
    setMsg("");
    try {
      onSetCity(cityInput);
      if (registered) {
        onRegister(cleanName, phone, addressInput.trim());
        await submitProfile({
          data: {
            phone,
            role: "customer",
            name: cleanName,
            cityId: cityInput,
            address: addressInput.trim(),
            deviceKey: deviceKey("customer"),
          },
        }).catch(() => undefined);
      }
      setEditing(false);
      setMsg("تم حفظ معلومات ملفك الشخصي بنجاح.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <header className="overflow-hidden rounded-[1.5rem] bg-[#123a66] p-4 text-white shadow-md">
        <div className="flex items-center gap-3.5">
          <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-white/15 ring-2 ring-white/25">
            <UserRound className="size-7 text-white" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold text-white/80">ملف الزبون الشخصي</p>
            {embedded ? (
              <h2 className="mt-0.5 truncate text-xl font-bold">{customerName || "ضيف حرفة"}</h2>
            ) : (
              <h1 className="mt-0.5 truncate text-xl font-bold">{customerName || "ضيف حرفة"}</h1>
            )}
            <p dir="ltr" className="text-xs text-white/80">
              {registered ? phone : "لم يُسجل رقم هاتف بعد"}
            </p>
          </div>
        </div>
        {!registered && (
          <button
            type="button"
            onClick={onOpenGate}
            className="harfaa-tap mt-3.5 h-11 w-full rounded-xl bg-white text-sm font-bold text-[#123a66]"
          >
            تسجيل رقم الهاتف لإكمال الملف الشخصي
          </button>
        )}
      </header>

      <section className="rounded-[1.5rem] bg-paper p-4 text-ink shadow-sm ring-1 ring-line">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-bold">معلوماتي الشخصية</h3>
          {registered && (
            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              className="harfaa-tap rounded-xl bg-sand px-3 py-1.5 text-xs font-bold text-[#123a66] ring-1 ring-line"
            >
              {editing ? "إغلاق" : "تعديل"}
            </button>
          )}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <InfoTile label="الاسم" value={customerName || "—"} />
          <InfoTile label="رقم الهاتف" value={registered ? phone : "—"} dir="ltr" />
          <InfoTile label="المحافظة" value={city?.name ?? "بغداد"} />
          <InfoTile label="العنوان المحفوظ" value={homeLabel || "غير محدد"} />
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <Link
            to="/wallet"
            className="harfaa-tap flex items-center justify-center gap-2 rounded-2xl bg-[#146c36] px-3 py-3 text-xs font-bold text-white"
          >
            <Wallet className="size-4" />
            <span>محفظتي الرقمية</span>
          </Link>
          <Link
            to="/requests"
            className="harfaa-tap flex items-center justify-center gap-2 rounded-2xl bg-sand px-3 py-3 text-xs font-bold text-ink ring-1 ring-line"
          >
            <ClipboardList className="size-4" />
            <span>طلباتي ({customerWallet > 0 ? iqd(customerWallet) : "السجل"})</span>
          </Link>
        </div>

        {editing && registered && (
          <div className="harfaa-fade-up mt-3 grid gap-2.5 border-t border-line pt-3">
            <label className="grid gap-1 text-xs font-bold">
              <span>الاسم</span>
              <input
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                className="h-11 rounded-xl bg-sand/50 px-3 text-sm outline-none ring-1 ring-line"
              />
            </label>
            <label className="grid gap-1 text-xs font-bold">
              <span>المحافظة</span>
              <select
                value={cityInput}
                onChange={(e) => setCityInput(e.target.value)}
                className="h-11 rounded-xl bg-sand/50 px-3 text-sm outline-none ring-1 ring-line"
              >
                {CITIES.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-xs font-bold">
              <span>العنوان أو المنطقة</span>
              <input
                value={addressInput}
                onChange={(e) => setAddressInput(e.target.value)}
                placeholder="مثال: المنصور - شارع ١٤ رمضان"
                className="h-11 rounded-xl bg-sand/50 px-3 text-sm outline-none ring-1 ring-line"
              />
            </label>
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveCustomer()}
              className="harfaa-tap h-11 rounded-xl bg-[#123a66] text-sm font-bold text-white disabled:opacity-50"
            >
              {saving ? "جاري الحفظ…" : "حفظ التغييرات"}
            </button>
          </div>
        )}

        {msg && (
          <p className="harfaa-chip-in mt-2.5 rounded-xl bg-[#146c36]/10 px-3 py-2 text-xs font-bold text-[#146c36]">
            {msg}
          </p>
        )}
      </section>

      <section className="rounded-[1.5rem] bg-[#10233d] p-4 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-bold text-[#f0c014]">رمز التعريف الخاص بالزبون</p>
            <h3 className="mt-0.5 text-sm font-bold">معرّف حسابك لدى فريق حرفة</h3>
          </div>
          {registered && customerCode && (
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(customerCode);
                setCopiedCode(true);
                window.setTimeout(() => setCopiedCode(false), 1800);
              }}
              className="harfaa-tap inline-flex h-9 items-center gap-1 rounded-xl bg-white/15 px-3 text-xs font-bold text-white"
            >
              {copiedCode ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              <span>{copiedCode ? "تم النسخ" : "نسخ الرمز"}</span>
            </button>
          )}
        </div>
        <div className="mt-2.5 rounded-2xl bg-white/10 px-3.5 py-2.5">
          <p dir="ltr" className="font-mono text-base font-extrabold tracking-widest text-[#f0c014]">
            {registered ? customerCode || "جارٍ إصدار الرمز…" : "يُصدر تلقائياً فور تسجيل رقم الهاتف"}
          </p>
        </div>
        <p className="mt-2 text-xs leading-5 text-white/80">
          هذا الرمز خاص بالزبون لتتعرف إدارة حرفة على جمهور التطبيق بسهولة، ولا يُطلب من الزبون رفع رقم وطني أو بطاقة هوية.
        </p>
      </section>

      <SupportChatCard
        role="customer"
        phone={phone}
        senderName={customerName}
        onRegister={onOpenGate}
      />

      <div className="flex items-center justify-center gap-4 text-xs text-stone">
        <span className="inline-flex items-center gap-1">
          <Phone className="size-3.5" />
          بياناتك محفوظة بسرية
        </span>
        <span className="inline-flex items-center gap-1">
          <MapPin className="size-3.5" />
          {city?.name ?? "بغداد"}
        </span>
      </div>
    </>
  );
}
