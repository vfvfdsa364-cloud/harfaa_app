import { useEffect, useRef, useState, type FormEvent } from "react";
import { needsVehicle, tradeById } from "@/data/catalog";
import { jpegToPdf } from "@/lib/pdf-sheet";
import { captainDeviceKey } from "@/lib/device-key";
import { readPapersDraft, writePapersDraft } from "@/lib/form-keep";
import { saveVehiclePaper } from "@/lib/vehicle";
import { saveRevision } from "@/lib/revision";
import { useApp, type CaptainProfile } from "@/lib/store";
import { deliveryTrade, passengerTrade } from "@/lib/order-status";

const KINDS = ["سيارة", "باص", "كوستر", "بيك أب", "شاحنة", "تريلة", "تنكر", "قلاب", "حفارة", "شفل", "بلدوزر", "كرين", "كريدر", "حادلة", "رافعة", "باكر", "بوم"];
const LICENSES = ["خصوصي", "عمومي", "شاحنات", "معدات ثقيلة"];

const DELIVERY_SERVICES = [
  { id: "drop", title: "توصيل طلبات", detail: "من المحل إلى البيت داخل المدينة" },
  { id: "amanah", title: "توصيل أمانة", detail: "يد بيد. لا تُفتح ولا تُترك عند الباب" },
  { id: "ship", title: "توصيل بين المحافظات", detail: "شحنة لمحافظة أخرى باتفاق مسبق" },
];

const TAXI_SERVICES = [
  { id: "city", title: "تكسي", detail: "مشاوير داخل المدينة" },
  { id: "airport", title: "توصيل مطار", detail: "استقبال وتوديع مع الحقائب" },
  { id: "line", title: "خط ثابت", detail: "ذهاب وإياب يومي" },
  { id: "rush", title: "مشوار مستعجل", detail: "أقرب سائق متاح الآن" },
];

export function VehiclePapers({ captain }: { captain: CaptainProfile }) {
  const setCaptain = useApp((s) => s.setCaptain);
  const saved = captain.vehicle;
  const vehicle = needsVehicle(captain.tradeId);
  const taxi = captain.tradeId === "car-taxi";
  const trade = tradeById(captain.tradeId);
  const offerDelivery = passengerTrade(captain.tradeId) || deliveryTrade(captain.tradeId);
  const services = [
    ...(taxi
      ? TAXI_SERVICES
      : [
          { id: "main", title: trade?.name ?? "الخدمة", detail: trade?.hint ?? "حسب المهنة المسجّلة" },
          { id: "near", title: "داخل المدينة", detail: "مشوار أو نقلة قريبة" },
          { id: "far", title: "بين المحافظات", detail: "مسافة أطول باتفاق مسبق" },
        ]),
    ...(offerDelivery ? DELIVERY_SERVICES : []),
  ];
  const [service, setService] = useState(services[0]?.id ?? "main");
  const [kind, setKind] = useState(saved?.kind ?? (taxi ? "سيارة" : KINDS[0]));
  const [make, setMake] = useState(saved?.make ?? "");
  const [model, setModel] = useState(saved?.model ?? "");
  const [year, setYear] = useState(saved?.year ?? "");
  const [color, setColor] = useState(saved?.color ?? "");
  const [plate, setPlate] = useState(saved?.plate ?? "");
  const [load, setLoad] = useState(saved?.load ?? "");
  const [licenseClass, setLicenseClass] = useState(saved?.licenseClass ?? (taxi ? "عمومي" : LICENSES[0]));
  const [chassis, setChassis] = useState(saved?.chassis ?? "");
  const [holder, setHolder] = useState<"owner" | "driver">(saved?.holder ?? "owner");
  const [docName, setDocName] = useState(saved?.docName ?? "");
  const [docData, setDocData] = useState("");
  const [portrait, setPortrait] = useState("");
  const [license, setLicense] = useState("");
  const [proof, setProof] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [armed, setArmed] = useState(saved?.service ?? "");
  const papersArmed = useRef(false);
  const chosen = services.find((item) => item.id === service) ?? services[0];
  const setNationwide = useApp((s) => s.setNationwide);
  const setSearchKm = useApp((s) => s.setSearchKm);

  useEffect(() => {
    const draft = readPapersDraft(captain.phone);
    if (!draft) return;
    if (!make && draft.make) setMake(draft.make);
    if (!model && draft.model) setModel(draft.model);
    if (!year && draft.year) setYear(draft.year);
    if (!color && draft.color) setColor(draft.color);
    if (!plate && draft.plate) setPlate(draft.plate);
    if (!load && draft.load) setLoad(draft.load);
    if (draft.kind) setKind(draft.kind);
    if (draft.service) setService(draft.service);
    if (draft.licenseClass) setLicenseClass(draft.licenseClass);
    if (draft.chassis) setChassis(draft.chassis);
    if (draft.holder) setHolder(draft.holder);
    if (draft.docName) setDocName(draft.docName);
  }, [captain.phone]);

  useEffect(() => {
    if (!papersArmed.current) {
      papersArmed.current = true;
      return;
    }
    writePapersDraft({
      phone: captain.phone,
      service,
      kind,
      make,
      model,
      year,
      color,
      plate,
      load,
      licenseClass,
      chassis,
      holder,
      docName,
    });
  }, [captain.phone, service, kind, make, model, year, color, plate, load, licenseClass, chassis, holder, docName]);

  function activate(nextService = service, nextKind = kind, nextMake = make) {
    const city = nextService === "near" || nextService === "drop" || nextService === "amanah";
    setNationwide(!city);
    setSearchKm(city ? 30 : 50);
    setService(nextService);
    setKind(nextKind);
    setCaptain({
      ...captain,
      vehicle: {
        kind: nextKind,
        make: nextMake.trim(),
        model: model.trim(),
        year: year.trim(),
        color: color.trim(),
        plate: plate.trim(),
        load: load.trim(),
        licenseClass,
        chassis: chassis.replace(/\s/g, "").toUpperCase(),
        holder,
        docName,
        sentAt: saved?.sentAt ?? 0,
        service: nextService,
      },
    });
    setArmed(nextService);
    setError("");
  }

  if (!vehicle) {
    return (
      <form onSubmit={submit} className="grid min-w-0 gap-3 border-t border-line/50 py-3.5">
        <p className="font-bold">الصورة الشخصية</p>
        <Upload label="صورة الوجه" hint="واضحة، وتُحفظ للإدارة فقط" filled={Boolean(portrait)} onPick={(file) => void shrinkImage(file, 640).then(setPortrait).catch(() => setError("تعذر فتح الصورة."))} />
        {error && <p role="alert" className="text-sm font-medium text-[#9f1d1d]">{error}</p>}
        {sent && <p className="text-sm font-semibold text-[#146c36]">رُفعت الصورة والمعلومات إلى الإدارة. بانتظار الموافقة.</p>}
        <button type="submit" disabled={busy} className="h-12 rounded-2xl bg-[#146c36] text-sm font-bold text-white disabled:opacity-50">{busy ? "جارٍ الإرسال…" : "إرسال"}</button>
      </form>
    );
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError("");
    if (file.type && !/^image\/|^application\/pdf$/.test(file.type) && !/\.(jpe?g|png|webp|heic|pdf)$/i.test(file.name)) {
      setError("ارفع صورة أو ملف PDF.");
      return;
    }
    if (file.type.startsWith("image/")) {
      setDocData(await shrinkImage(file, 1280));
      setDocName(file.name);
      return;
    }
    if (file.size > 900_000) {
      setError("ملف PDF كبير. صوّر المستند بصورة أصغر.");
      return;
    }
    setDocData(await readFile(file));
    setDocName(file.name);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (vehicle) {
      if (make.trim().length < 2 || model.trim().length < 2 || color.trim().length < 2 || plate.trim().length < 2) {
        setError("اكتب الشركة والموديل واللون ورقم اللوحة.");
        return;
      }
      if (!/^(19|20)\d{2}$/.test(year.trim())) {
        setError("اكتب سنة الصنع بأربعة أرقام.");
        return;
      }
      if (load.trim().length < 1) {
        setError("اكتب الحمولة أو عدد المقاعد.");
        return;
      }
      if (!/^[A-Z0-9]{6,20}$/i.test(chassis.replace(/\s/g, ""))) {
        setError("رقم الشاصي إلزامي، من 6 إلى 20 حرفاً أو رقماً.");
        return;
      }
    }
    const cleanChassis = chassis.replace(/\s/g, "").toUpperCase();
    if (!portrait) {
      setError("أرفق صورة شخصية واضحة.");
      return;
    }
    if (vehicle && !docData) {
      setError("ارفع صورة السنوية.");
      return;
    }
    if (vehicle && !license) {
      setError("ارفع صورة إجازة السوق.");
      return;
    }
    if (vehicle && !agreed) {
      setError("اقرأ العقد ووافق عليه قبل التأكيد.");
      return;
    }
    const updating = Boolean(saved?.sentAt);
    if (vehicle && updating && !proof.startsWith("data:image/")) {
      setError("تعديل المركبة أو بياناتها بعد أول مرة يحتاج صورة وثيقة رسمية.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (vehicle && updating) {
        await saveRevision({
          data: {
            phone: captain.phone,
            kind: "vehicle",
            summary: `تحديث مركبة: ${plate.trim() || kind} · ${captain.name}`,
            proof,
          },
        });
      }
      const summary = [
        `الاسم: ${captain.name}`,
        `الهاتف: ${captain.phone}`,
        `المهنة: ${trade?.name ?? captain.tradeId}`,
        `الخدمة: ${chosen?.title ?? ""} — ${chosen?.detail ?? ""}`,
        `الخبرة: ${captain.years} سنوات`,
        `العنوان: ${captain.area}`,
        vehicle ? `المركبة: ${kind} ${make.trim()} ${model.trim()} ${year.trim()} ${color.trim()}` : "",
        vehicle ? `الحمولة أو المقاعد: ${load.trim()}` : "",
        vehicle ? `اللوحة: ${plate.trim()}` : "",
        vehicle ? `الشاصي: ${cleanChassis}` : "",
        vehicle ? `فئة الإجازة: ${licenseClass}` : "",
        vehicle ? `الصفة: ${holder === "driver" ? "سائق بعقد" : "المالك"}` : "",
        "وافق على العقد الإلكتروني.",
      ].filter(Boolean).join("\n");
      const sheet = await dossierJpeg({ lines: summary.split("\n"), portrait, license });
      const pdf = jpegToPdf(sheet.url, sheet.width, sheet.height);
      const key = await captainDeviceKey(captain.phone);
      await saveVehiclePaper({
        data: {
          phone: captain.phone,
          tradeId: captain.tradeId,
          kind: vehicle ? kind : "",
          model: vehicle ? model.trim() : "",
          color: vehicle ? color.trim() : "",
          plate: vehicle ? plate.trim() : "",
          chassis: vehicle ? cleanChassis : "",
          holder: vehicle ? holder : "",
          docName: vehicle ? docName : "",
          docData: vehicle ? docData : "",
          portrait,
          pdf,
          summary,
          deviceKey: key,
        },
      });
      setCaptain({
        ...captain,
        vehicle: vehicle
          ? { kind, make: make.trim(), model: model.trim(), year: year.trim(), color: color.trim(), plate: plate.trim(), load: load.trim(), licenseClass, chassis: cleanChassis, holder, docName, sentAt: Date.now() }
          : captain.vehicle,
        papersAt: Date.now(),
      });
      setSent(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "لم يُرسل الملف. أعد المحاولة.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid min-w-0 gap-3 border-t border-line/50 py-3.5">
      <div className="flex items-center justify-between gap-3">
        <span className={`flex size-14 items-center justify-center rounded-full border-4 text-xs font-bold ${taxi ? "border-[#e0a100] text-[#e0a100]" : "border-[#146c36] text-[#146c36]"}`}>
          فتح
        </span>
        <div className="min-w-0 text-end">
          <p className="font-bold">{taxi ? "الاشتراك كسائق تكسي" : "مستمسكات المركبة"}</p>
          <p className="text-xs text-stone">{taxi ? "نظام مشاوير. الأجرة تُتفق داخل التطبيق." : trade?.name}</p>
        </div>
      </div>

          <p className="text-sm font-bold">نوع الخدمة. اضغط الخانة حتى تفتح وترفع الملفات.</p>
          <div className="grid gap-2">
            {services.map((item) => {
              const on = service === item.id;
              const delivery = item.id === "drop" || item.id === "amanah" || item.id === "ship";
              return (
                <div key={item.id} className="grid gap-2">
                  {item.id === "drop" ? <p className="text-sm font-bold">خدمات التوصيل</p> : null}
                  <button
                    type="button"
                    onClick={() => activate(item.id)}
                    className={`rounded-2xl px-3 py-3 text-start text-[#10233d] ring-1 ${on ? (delivery ? "bg-[#e7f1fa] ring-[#123a66]" : taxi ? "bg-[#fff6d8] ring-[#e0a100]" : "bg-[#e7f6ee] ring-[#146c36]") : "bg-white ring-line"}`}
                  >
                    <span className="block font-bold text-[#10233d]">{item.title}</span>
                    <span className="block text-xs text-[#3d5166]">{on ? "الخانة مفتوحة. املأ الحقول وارفع الملفات ثم أرسل." : item.detail}</span>
                  </button>
                  {on && (
                    <div className="grid gap-3 rounded-2xl bg-white p-3 ring-1 ring-[#146c36]">
                      {vehicle && (
                        <>
                          {!taxi && (
                            <label className="grid min-w-0 gap-1.5 text-sm font-medium">
                              نوع المركبة أو المعدة
                              <select value={kind} onChange={(e) => activate(service, e.target.value)} className="h-12 rounded-2xl bg-sand px-3 font-normal text-[#10233d] ring-1 ring-line">
                                {KINDS.map((item) => (
                                  <option key={item}>{item}</option>
                                ))}
                              </select>
                            </label>
                          )}
                          <Field label="الشركة المصنعة" value={make} onChange={setMake} placeholder="مثال: تويوتا أو كاتربيلر" />
                          <Field label="الموديل" value={model} onChange={setModel} placeholder="مثال: كامري أو 320" />
                          <Field label="سنة الصنع" value={year} onChange={setYear} placeholder="2020" />
                          <Field label="اللون" value={color} onChange={setColor} placeholder="أبيض" />
                          <Field label="رقم اللوحة" value={plate} onChange={setPlate} placeholder="بغداد 12345" />
                          <Field label={/حفار|شفل|بلدوزر|كرين|شاحن|تريل|قلاب|تنكر|كريدر|حادل|رافع|باكر|بوم/.test(kind) ? "الحمولة بالطن" : "عدد المقاعد"} value={load} onChange={setLoad} placeholder={/حفار|شفل|بلدوزر|كرين|شاحن|تريل|قلاب|تنكر|كريدر|حادل|رافع|باكر|بوم/.test(kind) ? "مثال: 20 طن" : "مثال: 4"} />
                          <label className="grid min-w-0 gap-1.5 text-sm font-medium">
                            فئة إجازة السوق
                            <select value={licenseClass} onChange={(e) => setLicenseClass(e.target.value)} className="h-12 rounded-2xl bg-sand px-3 font-normal text-[#10233d] ring-1 ring-line">
                              {LICENSES.map((item) => (
                                <option key={item}>{item}</option>
                              ))}
                            </select>
                          </label>
                          <Field label="رقم الشاصي" value={chassis} onChange={setChassis} placeholder="إلزامي، لا يُعرض للزبون" />
                          <div className="grid grid-cols-2 gap-2">
                            <button type="button" onClick={() => setHolder("owner")} className={holder === "owner" ? "h-12 rounded-2xl bg-[#146c36] text-sm font-bold text-white" : "h-12 rounded-2xl bg-sand text-sm font-bold text-ink ring-1 ring-line"}>المالك</button>
                            <button type="button" onClick={() => setHolder("driver")} className={holder === "driver" ? "h-12 rounded-2xl bg-[#123a66] text-sm font-bold text-white" : "h-12 rounded-2xl bg-sand text-sm font-bold text-ink ring-1 ring-line"}>سائق بعقد</button>
                          </div>
                        </>
                      )}
                      <Upload label="الصورة الشخصية" hint="صورة واضحة للوجه" filled={Boolean(portrait)} onPick={(file) => void shrinkImage(file, 640).then(setPortrait).catch(() => setError("تعذر فتح الصورة."))} />
                      {portrait && <img src={portrait} alt="" className="mx-auto size-20 rounded-full object-cover ring-2 ring-[#e0a100]" />}
                      {vehicle && (
                        <>
                          <Upload label="صورة السنوية" hint={holder === "driver" ? "عقد العمل أو الوكالة" : "سنوية المركبة أو المعدة"} filled={Boolean(docData)} onPick={(file) => void onFile(file)} />
                          <Upload label="صورة إجازة السوق" hint="إجازة قيادة سارية" filled={Boolean(license)} onPick={(file) => void shrinkImage(file, 1280).then(setLicense).catch(() => setError("تعذر فتح الإجازة."))} />
                        </>
                      )}
                      {vehicle && saved?.sentAt ? (
                        <label className="grid gap-1 text-sm font-medium">
                          وثيقة رسمية تثبت التعديل
                          <span className="text-xs font-normal text-stone">تُطلب بعد أول تسجيل للمركبة فقط.</span>
                          <input type="file" accept="image/*,application/pdf" className="text-sm" onChange={(e) => void shrinkImage(e.target.files?.[0], 1000).then(setProof).catch(() => setError("تعذر فتح الوثيقة."))} />
                        </label>
                      ) : null}
                      <label className="flex items-center justify-between gap-3 rounded-2xl bg-[#fff6d8] px-3 py-3 text-sm font-bold text-[#8a6400]">
                        <span>قرأت العقد ووافقت. الملفات تذهب إلى الإدارة.</span>
                        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="size-5" />
                      </label>
                      {sent && <p className="text-sm font-semibold text-[#146c36]">وصلت الملفات إلى الإدارة. بانتظار الموافقة.</p>}
                      {error && <p role="alert" className="text-sm font-medium text-[#9f1d1d]">{error}</p>}
                      <button type="submit" disabled={busy} className={`h-12 rounded-2xl text-sm font-bold text-white disabled:opacity-50 ${taxi ? "bg-[#e0a100]" : "bg-[#146c36]"}`}>
                        {busy ? "جارٍ الإرسال…" : "إرسال الملفات إلى الإدارة"}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
    </form>
  );
}

function Upload({ label, hint, filled, onPick }: { label: string; hint: string; filled: boolean; onPick: (file: File | undefined) => void }) {
  return (
    <label className="grid min-h-24 cursor-pointer justify-items-center gap-1 rounded-2xl border border-dashed border-[#123a66] bg-[#f4f7fb] px-3 py-4 text-center text-[#10233d]">
      <span className="text-sm font-bold">{label}</span>
      <span className="text-xs text-stone">{filled ? "تم التحميل. اضغط للتبديل." : hint}</span>
      <input type="file" accept="image/*,application/pdf" className="mt-2 block w-full text-xs" onChange={(e) => onPick(e.target.files?.[0])} />
    </label>
  );
}

function Field({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (value: string) => void; placeholder: string }) {
  return (
    <label className="grid min-w-0 gap-1.5 text-sm font-medium">
      {label}
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="h-12 rounded-2xl bg-white px-3 font-normal text-[#10233d] outline-none ring-1 ring-line placeholder:text-[#5c6b7a]" />
    </label>
  );
}

function readFile(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("لم يُقرأ الملف."));
    reader.readAsDataURL(file);
  });
}

async function shrinkImage(file: File | undefined, max: number) {
  if (!file) return "";
  const data = await readFile(file);
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("لم تُفتح الصورة."));
    image.src = data;
  });
  const scale = Math.min(1, max / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.72);
}

async function dossierJpeg({ lines, portrait, license }: { lines: string[]; portrait: string; license: string }) {
  const canvas = document.createElement("canvas");
  canvas.width = 900;
  canvas.height = 1200;
  const pen = canvas.getContext("2d");
  if (!pen) throw new Error("تعذر إنشاء الملف.");
  pen.fillStyle = "#f7f4ee";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = "#146c36";
  pen.fillRect(0, 0, canvas.width, 120);
  pen.fillStyle = "#ffffff";
  pen.font = "700 42px sans-serif";
  pen.direction = "rtl";
  pen.textAlign = "right";
  pen.fillText("حرفة — ملف الكابتن الرسمي", 860, 74);
  const photo = await loadImage(portrait);
  pen.drawImage(photo, 60, 160, 220, 260);
  if (license) {
    const card = await loadImage(license);
    pen.drawImage(card, 60, 440, 220, 140);
  }
  pen.fillStyle = "#10233d";
  pen.font = "600 32px sans-serif";
  lines.forEach((line, index) => {
    pen.fillText(line, 860, 200 + index * 48);
  });
  pen.font = "500 26px sans-serif";
  pen.fillText("فترة التجربة مجانية. لا تحويل مالي إلى الإدارة.", 860, 1080);
  pen.fillText("الملف محفوظ لدى إدارة التطبيق فقط.", 860, 1130);
  return { url: canvas.toDataURL("image/jpeg", 0.8), width: canvas.width, height: canvas.height };
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const photo = new Image();
    photo.onload = () => resolve(photo);
    photo.onerror = () => reject(new Error("الصورة غير صالحة."));
    photo.src = src;
  });
}
