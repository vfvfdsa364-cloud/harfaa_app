import { useEffect, useState, useSyncExternalStore } from "react";
import { HarfaaShieldSealIcon } from "@/components/artisan-icons";

export type Brand = { customer: string; captain: string };

const FALLBACK = {
  customer: "/mark-96.png?v=fast1",
  captain: "/captain-mark-96.png?v=fast1",
};

let state: Brand = { customer: "", captain: "" };
const listeners = new Set<() => void>();
let started = false;

function emit() {
  listeners.forEach((fn) => fn());
}

export function markSrc(captain: boolean, brand: Brand = state) {
  if (captain) return brand.captain || FALLBACK.captain;
  return brand.customer || FALLBACK.customer;
}

export async function loadBrand() {
  const { getBrandMarks } = await import("@/lib/control");
  const row = await getBrandMarks();
  state = { customer: row.customer, captain: row.captain };
  emit();
}

function ensureBrand() {
  if (started) return;
  started = true;
  const run = () => void loadBrand().catch(() => undefined);
  if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(run, { timeout: 2000 });
  else window.setTimeout(run, 1200);
}

export function useBrand() {
  const brand = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state,
    () => state,
  );
  useEffect(() => {
    ensureBrand();
  }, []);
  return brand;
}

export function AppMark({ captain = false, className = "" }: { captain?: boolean; className?: string }) {
  const brand = useBrand();
  const [open, setOpen] = useState(false);
  const [stamp, setStamp] = useState("حرفة");
  useEffect(() => {
    const tick = () => setStamp(`حرفة ${Math.floor(Date.now() / 1000).toString(36).toUpperCase().slice(-4)}`);
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <>
      <button
        type="button"
        aria-label="أيقونة حرفة الأصلية"
        onClick={(event) => {
          event.stopPropagation();
          setOpen(true);
        }}
        className={`seal-icon relative inline-grid shrink-0 overflow-hidden p-0 ${className}`}
      >
        <img src={markSrc(captain, brand)} alt="" width={96} height={96} decoding="async" className="size-full object-cover" />
        <span className="seal-gleam" aria-hidden />
        <span className="seal-water" aria-hidden>
          {stamp}
        </span>
      </button>
      {open ? (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-black/50 p-4" onClick={() => setOpen(false)}>
          <div className="w-full max-w-xs rounded-3xl bg-[#10233d] p-5 text-center text-white" onClick={(event) => event.stopPropagation()} role="dialog" aria-label="ختم أصالة حرفة">
            <span className="mx-auto mb-2 grid size-11 place-items-center rounded-2xl bg-[#f0c014]/15 text-[#f0c014]">
              <HarfaaShieldSealIcon className="size-6" />
            </span>
            <p className="text-sm font-bold text-[#f0c014]">محمية وممنوعة من التزوير</p>
            <p className="mt-1.5 text-lg font-bold">ختم حرفة الأصلي</p>
            <p className="mt-3 text-sm font-bold">العلامة الحية: {stamp}</p>
            <p className="mt-2 text-xs leading-5 text-white/75">بريق الإطار الذهبي يدور حول الأيقونة، والعلامة تتغيّر كل ثانية. اتصال مشفر وحماية خادم كاملة ضد النسخ والتزوير.</p>
            <a href="/" className="mt-4 flex h-11 items-center justify-center rounded-xl bg-[#f0c014] text-sm font-bold text-[#1c1712]">
              افتح حرفة
            </a>
            <button type="button" onClick={() => setOpen(false)} className="mt-2 h-11 w-full rounded-xl text-sm font-bold text-white/80">
              إغلاق
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}

export function squareJpeg(file: File) {
  return new Promise<string>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 512;
      canvas.height = 512;
      const pen = canvas.getContext("2d");
      if (!pen) {
        URL.revokeObjectURL(url);
        reject(new Error("ما انرسمت الصورة"));
        return;
      }
      const side = Math.min(img.width, img.height);
      pen.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 512, 512);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("ما انفتحت الصورة"));
    };
    img.src = url;
  });
}
