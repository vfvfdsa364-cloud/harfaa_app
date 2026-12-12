import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, FileImage, Loader2, ShieldAlert, Upload } from "lucide-react";
import { toIraqiPhone } from "@/lib/phone";

export type ResidentSlot = "passport" | "residency" | "selfie";
export type NationalityChoice = "iraqi" | "foreign";

export const MAX_RESIDENT_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
const ALLOWED_EXTENSIONS = /\.(jpe?g|png|webp)$/i;
const SAFE_DIRECT_UPLOAD_BYTES = 4_000_000;

export type ResidentSlotUpload = {
  file: File | null;
  previewUrl: string;
  storagePath: string;
  uploading: boolean;
  error: string;
  sizeBytes: number;
};

export type ResidentFormState = {
  nationalityType: NationalityChoice;
  passportNumber: string;
  residencyExpiryDate: string;
  slots: Record<ResidentSlot, ResidentSlotUpload>;
};

const emptySlot = (): ResidentSlotUpload => ({
  file: null,
  previewUrl: "",
  storagePath: "",
  uploading: false,
  error: "",
  sizeBytes: 0,
});

export function createInitialResidentState(): ResidentFormState {
  return {
    nationalityType: "iraqi",
    passportNumber: "",
    residencyExpiryDate: "",
    slots: {
      passport: emptySlot(),
      residency: emptySlot(),
      selfie: emptySlot(),
    },
  };
}

export function releaseResidentPreviews(state: ResidentFormState) {
  (["passport", "residency", "selfie"] as ResidentSlot[]).forEach((slot) => {
    const url = state.slots[slot].previewUrl;
    if (url.startsWith("blob:")) URL.revokeObjectURL(url);
  });
}

export function baghdadTodayIsoBrowser(): string {
  const now = new Date(Date.now() + 3 * 60 * 60 * 1000);
  return now.toISOString().slice(0, 10);
}

export function baghdadTomorrowIsoBrowser(): string {
  const tomorrow = new Date(Date.now() + (3 + 24) * 60 * 60 * 1000);
  return tomorrow.toISOString().slice(0, 10);
}

export function validateResidentFields(state: ResidentFormState): string | null {
  if (state.nationalityType !== "foreign") return null;

  const cleanedPassport = state.passportNumber.trim().toUpperCase().replace(/[\s-]+/g, "");
  if (!/^[A-Z0-9]{5,20}$/.test(cleanedPassport)) {
    return "رقم الجواز غير صالح (أدخل 5 إلى 20 حرفاً أو رقماً بالإنجليزية).";
  }

  const expiry = state.residencyExpiryDate.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiry)) {
    return "أدخل تاريخ انتهاء الإقامة أو الفيزا.";
  }
  if (expiry <= baghdadTodayIsoBrowser()) {
    return "تاريخ انتهاء الإقامة أو الفيزا منتهٍ. يجب أن تكون الإقامة نافذة.";
  }

  const slotMeta: Array<{ slot: ResidentSlot; label: string }> = [
    { slot: "passport", label: "صورة صفحة البيانات في جواز السفر" },
    { slot: "residency", label: "صورة الإقامة النافذة أو سمة الدخول" },
    { slot: "selfie", label: "صورة السيلفي وأنت تحمل الجواز" },
  ];
  for (const item of slotMeta) {
    const entry = state.slots[item.slot];
    if (!entry.storagePath && !entry.file) {
      return `يرجى إرفاق ${item.label}.`;
    }
    if (entry.error) {
      return entry.error;
    }
  }
  return null;
}

async function prepareUploadBlob(file: File): Promise<{ blob: Blob; filename: string }> {
  if (file.size <= SAFE_DIRECT_UPLOAD_BYTES) {
    return { blob: file, filename: file.name || "document.jpg" };
  }
  // Smoothly downscale large 4MB-5MB mobile camera images to fit safely below serverless request limits
  if (typeof document === "undefined") {
    return { blob: file, filename: file.name || "document.jpg" };
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("تعذر قراءة الصورة."));
      el.src = url;
    });
    const maxEdge = 1920;
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 1200) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1200) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { blob: file, filename: file.name || "document.jpg" };
    ctx.drawImage(img, 0, 0, width, height);
    const compressed = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((out) => resolve(out), "image/jpeg", 0.86),
    );
    if (compressed && compressed.size > 0 && compressed.size < file.size) {
      return { blob: compressed, filename: "document.jpg" };
    }
    return { blob: file, filename: file.name || "document.jpg" };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function uploadResidentSlotFile(params: {
  phone: string;
  deviceKey: string;
  slot: ResidentSlot;
  file: File;
}): Promise<string> {
  const prepared = await prepareUploadBlob(params.file);
  const body = new FormData();
  body.append("phone", params.phone);
  body.append("deviceKey", params.deviceKey);
  body.append("slot", params.slot);
  body.append("file", prepared.blob, prepared.filename);

  const response = await fetch("/api/verification-upload", {
    method: "POST",
    body,
  });
  const payload = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    storagePath?: string;
    error?: string;
  };
  if (!response.ok || !payload.ok || !payload.storagePath) {
    throw new Error(payload.error || "تعذر رفع الصورة. أعد المحاولة.");
  }
  return payload.storagePath;
}

export async function uploadPendingResidentFiles(params: {
  phone: string;
  deviceKey: string;
  state: ResidentFormState;
  setState: React.Dispatch<React.SetStateAction<ResidentFormState>>;
}): Promise<{
  passportNumber: string;
  residencyExpiryDate: string;
  passportImagePath: string;
  residencyImagePath: string;
  selfieWithPassportPath: string;
}> {
  const order: ResidentSlot[] = ["passport", "residency", "selfie"];
  const paths: Record<ResidentSlot, string> = {
    passport: params.state.slots.passport.storagePath,
    residency: params.state.slots.residency.storagePath,
    selfie: params.state.slots.selfie.storagePath,
  };

  for (const slot of order) {
    const current = params.state.slots[slot];
    if (paths[slot]) continue;
    if (!current.file) {
      throw new Error("يرجى إرفاق جميع صور التوثيق الثلاث أولاً.");
    }
    params.setState((prev) => ({
      ...prev,
      slots: {
        ...prev.slots,
        [slot]: { ...prev.slots[slot], uploading: true, error: "" },
      },
    }));
    try {
      const storagePath = await uploadResidentSlotFile({
        phone: params.phone,
        deviceKey: params.deviceKey,
        slot,
        file: current.file,
      });
      paths[slot] = storagePath;
      params.setState((prev) => ({
        ...prev,
        slots: {
          ...prev.slots,
          [slot]: { ...prev.slots[slot], storagePath, uploading: false, error: "" },
        },
      }));
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "تعذر رفع الصورة.";
      params.setState((prev) => ({
        ...prev,
        slots: {
          ...prev.slots,
          [slot]: { ...prev.slots[slot], uploading: false, error: message },
        },
      }));
      throw new Error(message);
    }
  }

  return {
    passportNumber: params.state.passportNumber.trim().toUpperCase().replace(/[\s-]+/g, ""),
    residencyExpiryDate: params.state.residencyExpiryDate.trim(),
    passportImagePath: paths.passport,
    residencyImagePath: paths.residency,
    selfieWithPassportPath: paths.selfie,
  };
}

const SLOT_CONFIG: Array<{
  slot: ResidentSlot;
  title: string;
  hint: string;
}> = [
  {
    slot: "passport",
    title: "1. صورة صفحة البيانات في جواز السفر",
    hint: "يجب أن تكون المعلومات والصورة والرقم واضحة بدون قص",
  },
  {
    slot: "residency",
    title: "2. صورة الإقامة النافذة أو سمة الدخول",
    hint: "البطاقة أو السمة السارية المفعول داخل العراق",
  },
  {
    slot: "selfie",
    title: "3. صورة سيلفي واضحة وأنت تحمل الجواز",
    hint: "الوجه مع صفحة بيانات الجواز مفتوحة في نفس الصورة",
  },
];

export function NationalityVerificationFields({
  state,
  setState,
  phone,
  deviceKey,
  disabled = false,
}: {
  state: ResidentFormState;
  setState: React.Dispatch<React.SetStateAction<ResidentFormState>>;
  phone: string;
  deviceKey: string;
  disabled?: boolean;
}) {
  const minExpiry = useMemo(() => baghdadTomorrowIsoBrowser(), []);
  const [dateWarning, setDateWarning] = useState("");
  const lastPhoneRef = useRef(toIraqiPhone(phone) || "");

  // Reset stored vault paths if the user edits their phone number so paths stay bound to the active phone
  useEffect(() => {
    const clean = toIraqiPhone(phone) || "";
    if (lastPhoneRef.current && lastPhoneRef.current !== clean) {
      setState((prev) => ({
        ...prev,
        slots: {
          passport: { ...prev.slots.passport, storagePath: "" },
          residency: { ...prev.slots.residency, storagePath: "" },
          selfie: { ...prev.slots.selfie, storagePath: "" },
        },
      }));
    }
    lastPhoneRef.current = clean;
  }, [phone, setState]);

  function pickNationality(choice: NationalityChoice) {
    if (disabled) return;
    setState((prev) => ({ ...prev, nationalityType: choice }));
  }

  function handleDateChange(value: string) {
    setState((prev) => ({ ...prev, residencyExpiryDate: value }));
    if (value && value <= baghdadTodayIsoBrowser()) {
      setDateWarning("تاريخ الإقامة منتهٍ ولا يمكن قبوله. اختر تاريخاً مستقبلياً سارياً.");
    } else {
      setDateWarning("");
    }
  }

  function handleFilePick(slot: ResidentSlot, file: File | undefined) {
    if (!file) return;
    const mime = (file.type || "").toLowerCase();
    const validType = (mime && ALLOWED_MIME_TYPES.has(mime)) || (!mime && ALLOWED_EXTENSIONS.test(file.name));
    if (!validType) {
      setState((prev) => ({
        ...prev,
        slots: {
          ...prev.slots,
          [slot]: {
            ...prev.slots[slot],
            error: "يُسمح فقط بصور بصيغة JPG أو PNG أو WEBP.",
          },
        },
      }));
      return;
    }
    if (file.size <= 0 || file.size > MAX_RESIDENT_IMAGE_BYTES) {
      setState((prev) => ({
        ...prev,
        slots: {
          ...prev.slots,
          [slot]: {
            ...prev.slots[slot],
            error: "حجم الصورة يتجاوز الحد الأقصى (5MB لكل صورة).",
          },
        },
      }));
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    setState((prev) => {
      const oldPreview = prev.slots[slot].previewUrl;
      if (oldPreview.startsWith("blob:")) URL.revokeObjectURL(oldPreview);
      return {
        ...prev,
        slots: {
          ...prev.slots,
          [slot]: {
            file,
            previewUrl,
            storagePath: "",
            uploading: false,
            error: "",
            sizeBytes: file.size,
          },
        },
      };
    });

    // Eagerly upload to the locked vault if a valid Iraqi phone is already entered
    const cleanPhone = toIraqiPhone(phone);
    if (cleanPhone && deviceKey) {
      setState((prev) => ({
        ...prev,
        slots: {
          ...prev.slots,
          [slot]: { ...prev.slots[slot], uploading: true, error: "" },
        },
      }));
      void uploadResidentSlotFile({
        phone: cleanPhone,
        deviceKey,
        slot,
        file,
      })
        .then((storagePath) => {
          setState((prev) => {
            if (prev.slots[slot].file !== file) return prev;
            return {
              ...prev,
              slots: {
                ...prev.slots,
                [slot]: { ...prev.slots[slot], storagePath, uploading: false, error: "" },
              },
            };
          });
        })
        .catch((reason) => {
          const message = reason instanceof Error ? reason.message : "تعذر رفع الصورة.";
          setState((prev) => {
            if (prev.slots[slot].file !== file) return prev;
            return {
              ...prev,
              slots: {
                ...prev.slots,
                [slot]: { ...prev.slots[slot], uploading: false, error: message },
              },
            };
          });
        });
    }
  }

  return (
    <div className="grid gap-3 rounded-2xl bg-sand/70 p-3 ring-1 ring-line">
      <div className="grid gap-1.5">
        <span className="text-sm font-bold text-ink">الجنسية</span>
        <div role="radiogroup" aria-label="الجنسية" className="grid grid-cols-2 gap-2">
          <button
            type="button"
            role="radio"
            aria-checked={state.nationalityType === "iraqi"}
            disabled={disabled}
            onClick={() => pickNationality("iraqi")}
            className={`h-11 rounded-xl text-sm font-bold transition ring-1 ${
              state.nationalityType === "iraqi"
                ? "bg-[#123a66] text-white ring-[#123a66]"
                : "bg-paper text-ink ring-line"
            }`}
          >
            عراقي
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={state.nationalityType === "foreign"}
            disabled={disabled}
            onClick={() => pickNationality("foreign")}
            className={`h-11 rounded-xl text-sm font-bold transition ring-1 ${
              state.nationalityType === "foreign"
                ? "bg-[#123a66] text-white ring-[#123a66]"
                : "bg-paper text-ink ring-line"
            }`}
          >
            مقيم أو أجنبي
          </button>
        </div>
      </div>

      {state.nationalityType === "foreign" && (
        <div className="grid gap-3 border-t border-line pt-3">
          <div className="flex items-start gap-2 rounded-xl bg-[#10233d] px-3 py-2.5 text-xs leading-5 text-white">
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-[#f0c014]" />
            <p>
              يُحفظ رقم الجواز والصور في خزنة خاصة مشفّرة. يبقى الحساب <strong>قيد المراجعة</strong> ولا يستقبل أو يرسل الطلبات حتى موافقة الإدارة.
            </p>
          </div>

          <label className="grid gap-1.5 text-sm font-medium">
            رقم جواز السفر
            <input
              value={state.passportNumber}
              dir="ltr"
              autoComplete="off"
              disabled={disabled}
              onChange={(e) =>
                setState((prev) => ({
                  ...prev,
                  passportNumber: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 24),
                }))
              }
              placeholder="A12345678"
              className="h-12 rounded-xl bg-paper px-3 font-mono text-sm uppercase outline-none ring-1 ring-line"
            />
          </label>

          <label className="grid gap-1.5 text-sm font-medium">
            تاريخ انتهاء الإقامة أو الفيزا
            <input
              type="date"
              dir="ltr"
              min={minExpiry}
              disabled={disabled}
              value={state.residencyExpiryDate}
              onChange={(e) => handleDateChange(e.target.value)}
              className="h-12 rounded-xl bg-paper px-3 font-normal tabular-nums outline-none ring-1 ring-line"
            />
            {dateWarning && <span className="text-xs font-bold text-[#9f1d1d]">{dateWarning}</span>}
          </label>

          <div className="grid gap-2.5">
            <p className="text-xs font-bold text-stone">
              الوثائق المطلوبة (صور JPG أو PNG أو WEBP · حد أقصى 5MB لكل صورة)
            </p>
            {SLOT_CONFIG.map((cfg) => {
              const entry = state.slots[cfg.slot];
              return (
                <label
                  key={cfg.slot}
                  className="grid gap-2 rounded-2xl bg-paper p-3 ring-1 ring-line transition hover:ring-[#123a66]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-ink">{cfg.title}</p>
                      <p className="mt-0.5 text-[11px] leading-4 text-stone">{cfg.hint}</p>
                    </div>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                        entry.uploading
                          ? "bg-[#123a66] text-white"
                          : entry.storagePath
                            ? "bg-[#146c36] text-white"
                            : entry.file
                              ? "bg-[#f0c014] text-[#1c1712]"
                              : "bg-sand text-ink"
                      }`}
                    >
                      {entry.uploading ? (
                        <>
                          <Loader2 className="size-3 animate-spin" />
                          يرفع
                        </>
                      ) : entry.storagePath ? (
                        <>
                          <CheckCircle2 className="size-3" />
                          مؤمّن
                        </>
                      ) : entry.file ? (
                        <>
                          <FileImage className="size-3" />
                          جاهز
                        </>
                      ) : (
                        <>
                          <Upload className="size-3" />
                          رفع صورة
                        </>
                      )}
                    </span>
                  </div>

                  {entry.previewUrl && (
                    <div className="flex items-center gap-3 rounded-xl bg-sand/60 p-2">
                      <img
                        src={entry.previewUrl}
                        alt={cfg.title}
                        className="size-14 shrink-0 rounded-lg object-cover ring-1 ring-line"
                      />
                      <div className="min-w-0 text-[11px] text-stone">
                        <p className="truncate font-bold text-ink">{entry.file?.name || "صورة مختارة"}</p>
                        <p dir="ltr" className="tabular-nums">
                          {Math.max(1, Math.round(entry.sizeBytes / 1024))} KB
                        </p>
                      </div>
                    </div>
                  )}

                  {entry.error && <p className="text-xs font-bold text-[#9f1d1d]">{entry.error}</p>}

                  <input
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                    disabled={disabled || entry.uploading}
                    className="sr-only"
                    onChange={(e) => {
                      const picked = e.target.files?.[0];
                      e.target.value = "";
                      handleFilePick(cfg.slot, picked);
                    }}
                  />
                </label>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
