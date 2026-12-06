import { useEffect, useRef, useState } from "react";
import { CITIES, TRADES, cityById, tradeById } from "@/data/catalog";
import { deviceKey } from "@/lib/device-key";
import { readProfileDraft, writeProfileDraft } from "@/lib/form-keep";
import { isRealPersonName } from "@/lib/real-name";
import { readMyRevision, submitProfile } from "@/lib/revision";
import { useApp } from "@/lib/store";

type Role = "captain" | "customer";

export function ProfileFile({ role }: { role: Role }) {
  const captain = useApp((s) => s.captain);
  const customerName = useApp((s) => s.customerName);
  const customerPhone = useApp((s) => s.phone);
  const cityId = useApp((s) => s.cityId);
  const homeLabel = useApp((s) => s.homeLabel);
  const setCity = useApp((s) => s.setCity);
  const phone = (role === "captain" ? captain?.phone : customerPhone) ?? "";
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(role === "captain" ? captain?.name ?? "" : customerName);
  const [tradeId, setTradeId] = useState(captain?.tradeId ?? "");
  const [city, setCityId] = useState(role === "captain" ? captain?.cityId || cityId : cityId);
  const [address, setAddress] = useState(role === "captain" ? captain?.area ?? "" : homeLabel);
  const [years, setYears] = useState(String(captain?.years ?? ""));
  const [age, setAge] = useState(captain?.age ? String(captain.age) : "");
  const [bio, setBio] = useState(captain?.bio ?? "");
  const [photo, setPhoto] = useState(captain?.photo ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  const profileArmed = useRef(false);

  useEffect(() => {
    const draft = readProfileDraft(role, phone);
    if (!draft) return;
    if (draft.name) setName(draft.name);
    if (draft.tradeId) setTradeId(draft.tradeId);
    if (draft.city) setCityId(draft.city);
    if (draft.address) setAddress(draft.address);
    if (draft.years) setYears(draft.years);
    if (draft.age) setAge(draft.age);
    if (draft.bio) setBio(draft.bio);
  }, [role, phone]);

  useEffect(() => {
    if (!/^07\d{9}$/.test(phone)) return;
    if (!profileArmed.current) {
      profileArmed.current = true;
      return;
    }
    writeProfileDraft({ role, phone, name, tradeId, city, address, years, age, bio });
  }, [role, phone, name, tradeId, city, address, years, age, bio]);

  useEffect(() => {
    if (!/^07\d{9}$/.test(phone)) return;
    let stop = false;
    const look = () => {
      void readMyRevision({ data: { phone, deviceKey: deviceKey(role) } })
        .then((row) => {
          if (stop) return;
          if (row.savedName && role === "captain" && isRealPersonName(row.savedName)) {
            const current = useApp.getState();
            if (current.captain && current.captain.name !== row.savedName) {
              current.setCaptain({ ...current.captain, name: row.savedName });
              setName(row.savedName);
            }
          }
          if (row.savedName && role === "customer" && useApp.getState().customerName !== row.savedName) {
            useApp.setState({ customerName: row.savedName });
            setName(row.savedName);
          }
          if (stop || !row.id) return;
          const seen = localStorage.getItem(`harfa-profile-${role}`) ?? "";
          if (row.status === "pending") {
            setPending(true);
            setNote("التعديل عند فريق حرفة. الملف الحالي لا يتغير قبل الموافقة.");
            return;
          }
          if (row.status === "rejected" && seen !== row.id) {
            setPending(false);
            setNote("رُفض التعديل. الملف بقي كما كان.");
            return;
          }
          if (row.status === "approved" && row.body && seen !== row.id) {
            localStorage.setItem(`harfa-profile-${role}`, row.id);
            const body = row.body;
            const current = useApp.getState();
            if (role === "captain" && current.captain) {
              current.setCaptain({
                ...current.captain,
                name: isRealPersonName(body.name) ? body.name : current.captain.name,
                tradeId: body.tradeId || current.captain.tradeId,
                cityId: body.cityId || current.captain.cityId,
                area: body.address || current.captain.area,
                years: body.years || current.captain.years,
                age: body.age ?? current.captain.age,
                bio: body.bio || current.captain.bio,
                photo: body.photo || current.captain.photo,
                fitness: body.bio.slice(0, 40) || current.captain.fitness,
              });
            }
            if (role === "customer") {
              useApp.setState({ customerName: body.name, cityId: body.cityId || current.cityId, homeLabel: body.address || current.homeLabel });
              if (body.cityId) setCity(body.cityId);
            }
            setPending(false);
            setNote("وافقت حرفة. حُفظ الملف.");
          }
        })
        .catch(() => undefined);
    };
    look();
    const timer = window.setInterval(look, 8000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [phone, role, setCity]);

  const title = role === "captain" ? "الملف الشخصي للكابتن" : "الملف الشخصي للزبون";
  const shownName = role === "captain" ? captain?.name : customerName;
  const shownTrade = tradeById(captain?.tradeId ?? "")?.name;
  const shownCity = cityById(role === "captain" ? captain?.cityId || cityId : cityId)?.name ?? "";

  function send() {
    setBusy(true);
    setNote("");
    void submitProfile({
      data: {
        phone,
        deviceKey: deviceKey(role),
        role,
        name,
        tradeId: role === "captain" ? tradeId : "",
        cityId: city,
        address,
        age: age ? Number(age) : null,
        years: years ? Number(years) : 0,
        bio,
        photo: photo.startsWith("data:image/jpeg") ? photo : "",
      },
    })
      .then(() => {
        if (role === "captain") {
          const current = useApp.getState().captain;
          if (current) {
            useApp.getState().setCaptain({
              ...current,
              name,
              tradeId,
              cityId: city,
              area: address,
              years: years ? Number(years) : current.years,
              age: age ? Number(age) : current.age,
              bio,
              photo: photo.startsWith("data:image/") ? photo : current.photo,
            });
          }
        } else {
          useApp.setState({ customerName: name, cityId: city || useApp.getState().cityId, homeLabel: address });
          if (city) setCity(city);
        }
        setPending(false);
        setOpen(false);
        setNote("اعتُمدت معلوماتك الجديدة وحُذفت السابقة.");
      })
      .catch((reason) => setNote(reason instanceof Error ? reason.message : "تعذر إرسال الملف."))
      .finally(() => setBusy(false));
  }

  if (!/^07\d{9}$/.test(phone)) return null;

  const face = role === "captain" ? (photo || captain?.photo || "") : "";

  return (
    <details className="rounded-2xl bg-[#e7f1fa] text-ink">
      <summary className="flex cursor-pointer list-none items-center gap-3 p-3 [&::-webkit-details-marker]:hidden">
        <label className="relative shrink-0 cursor-pointer" onClick={(e) => e.stopPropagation()}>
          <Face src={face} />
          {role === "captain" && (
            <input
              type="file"
              accept="image/*"
              className="absolute inset-0 cursor-pointer opacity-0"
              onChange={(e) => {
                const file = e.target.files?.[0];
                void shrinkFace(file)
                  .then((shot) => {
                    if (!shot) return;
                    setPhoto(shot);
                    const current = useApp.getState().captain;
                    if (current) useApp.getState().setCaptain({ ...current, photo: shot });
                    setOpen(true);
                    setNote("ظهرت صورتك. أرسل التعديل حتى يراها الزبون بعد موافقة حرفة.");
                  })
                  .catch((reason) => setNote(reason instanceof Error ? reason.message : "تعذر فتح الصورة."));
              }}
            />
          )}
        </label>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-bold">{shownName || title}</span>
          <span className="block truncate text-sm text-stone">
            {role === "captain" ? `${shownTrade || "حرفة"} · ` : ""}
            <span dir="ltr">{phone}</span>
          </span>
        </span>
        <span className="text-lg text-stone">▾</span>
      </summary>
      <div className="grid gap-2 px-3 pb-3">
        <ul className="grid gap-1 text-sm">
          <li><span className="text-stone">المحافظة: </span><span className="font-bold">{shownCity || "—"}</span></li>
          <li><span className="text-stone">العنوان: </span><span className="font-bold">{(role === "captain" ? captain?.area : homeLabel) || "—"}</span></li>
          {role === "captain" && <li><span className="text-stone">الخبرة: </span><span className="font-bold">{captain?.years ? `${captain.years} سنة` : "—"}</span></li>}
          {role === "captain" && captain?.bio && <li><span className="text-stone">نبذة: </span><span className="font-bold">{captain.bio}</span></li>}
        </ul>
        <button type="button" onClick={() => setOpen((value) => !value)} className="h-11 w-full rounded-xl bg-[#123a66] text-sm font-bold text-white">
          {open ? "إغلاق التعديل" : "تعديل الملف"}
        </button>
        {open && (
          <div className="grid gap-2">
            {role === "captain" && (
              <label className="grid gap-1 text-sm font-bold">
                صورة الكابتن. يراها الزبون
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    void shrinkFace(file).then(setPhoto).catch(() => setNote("تعذر فتح الصورة."));
                  }}
                  className="text-sm font-normal"
                />
                {photo.startsWith("data:image/") && <img src={photo} alt="" className="size-20 rounded-full object-cover" />}
              </label>
            )}
            <label className="grid gap-1 text-sm font-bold">
              الاسم
              <input value={name} onChange={(e) => setName(e.target.value)} className="h-12 rounded-xl bg-white px-3 font-normal" />
            </label>
            {role === "captain" && (
              <label className="grid gap-1 text-sm font-bold">
                الحرفة
                <select value={tradeId} onChange={(e) => setTradeId(e.target.value)} className="h-12 rounded-xl bg-white px-3 font-normal">
                  <option value="">اختر الحرفة</option>
                  {TRADES.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
            )}
            <label className="grid gap-1 text-sm font-bold">
              المحافظة
              <select value={city} onChange={(e) => setCityId(e.target.value)} className="h-12 rounded-xl bg-white px-3 font-normal">
                {CITIES.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-bold">
              العنوان
              <input value={address} onChange={(e) => setAddress(e.target.value)} className="h-12 rounded-xl bg-white px-3 font-normal" />
            </label>
            {role === "captain" && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <label className="grid gap-1 text-sm font-bold">
                    سنوات الخبرة
                    <input inputMode="numeric" value={years} onChange={(e) => setYears(e.target.value.replace(/\D/g, "").slice(0, 2))} className="h-12 rounded-xl bg-white px-3 font-normal" />
                  </label>
                  <label className="grid gap-1 text-sm font-bold">
                    العمر
                    <input inputMode="numeric" value={age} onChange={(e) => setAge(e.target.value.replace(/\D/g, "").slice(0, 2))} className="h-12 rounded-xl bg-white px-3 font-normal" />
                  </label>
                </div>
                <label className="grid gap-1 text-sm font-bold">
                  نبذة عن العمل
                  <textarea value={bio} onChange={(e) => setBio(e.target.value.slice(0, 180))} rows={3} className="rounded-xl bg-white px-3 py-2 font-normal" />
                </label>
              </>
            )}
            <button type="button" disabled={busy || pending} onClick={send} className="h-12 rounded-xl bg-[#146c36] text-sm font-bold text-white disabled:opacity-50">
              {busy ? "جارٍ الإرسال…" : "إرسال التعديل لموافقة حرفة"}
            </button>
            <p className="text-xs leading-5 text-stone">لا يُحفظ التعديل، ولا تظهر الصورة للزبون، إلا بعد موافقة فريق حرفة.</p>
          </div>
        )}
        {note && <p className="text-sm font-bold text-[#123a66]">{note}</p>}
      </div>
    </details>
  );
}

function Face({ src }: { src: string }) {
  if (src.startsWith("data:image/")) return <img src={src} alt="" className="size-14 shrink-0 rounded-full object-cover ring-2 ring-[#123a66]" />;
  return <span className="grid size-14 shrink-0 place-items-center rounded-full bg-[#123a66] text-[11px] font-bold text-white">صورة</span>;
}

async function shrinkFace(file: File | undefined) {
  if (!file) return "";
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("لم تُقرأ الصورة."));
    reader.readAsDataURL(file);
  });
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("لم تُفتح الصورة."));
    image.src = data;
  });
  const max = 280;
  const scale = Math.min(1, max / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
  const shot = canvas.toDataURL("image/jpeg", 0.62);
  if (shot.length > 90_000) throw new Error("الصورة كبيرة. اختر صورة أوضح وأصغر.");
  return shot;
}
