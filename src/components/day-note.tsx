import { useEffect, useState } from "react";
import { claimDailyGuide, type Guide } from "@/lib/guides";
import { listNotices } from "@/lib/notices";
import { deviceKey } from "@/lib/device-key";
import { showJobNotice } from "@/lib/wake-push";
import { useApp } from "@/lib/store";

export function AdminPing() {
  const phone = useApp((s) => (s.role === "captain" ? s.captain?.phone : s.phone) ?? "");
  const [note, setNote] = useState<{ title: string; body: string } | null>(null);
  useEffect(() => {
    const clean = phone.replace(/\s/g, "");
    if (!/^07\d{9}$/.test(clean)) return;
    let stop = false;
    const load = () => {
      void listNotices({ data: { phone: clean, deviceKey: deviceKey() } })
        .then((rows) => {
          if (stop || !rows[0]) return;
          const seen = localStorage.getItem("harfaa-notice-seen") || "";
          if (rows[0].id === seen) return;
          localStorage.setItem("harfaa-notice-seen", rows[0].id);
          setNote(rows[0]);
          void showJobNotice(rows[0].title, rows[0].body, "harfaa-mail");
          window.setTimeout(() => setNote(null), 8000);
        })
        .catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, 8000);
    const onPush = () => load();
    window.addEventListener("harfaa-push", onPush);
    return () => {
      stop = true;
      window.clearInterval(timer);
      window.removeEventListener("harfaa-push", onPush);
    };
  }, [phone]);
  if (!note) return null;
  return (
    <div role="status" className="mb-3 rounded-2xl bg-[#123a66] px-4 py-3 text-white shadow-lg">
      <p className="text-[11px] text-white/70">رسائل الإدارة</p>
      <p className="mt-0.5 font-bold">{note.title}</p>
      <p className="mt-1 text-sm leading-6 text-white/90">{note.body}</p>
    </div>
  );
}

export function DayNote({ role }: { role: "captain" | "customer" }) {
  const trialOpen = useApp((s) => s.trialOpen);
  const [guide, setGuide] = useState<Guide | null>(null);

  useEffect(() => {
    if (trialOpen === false) return;
    const next = claimDailyGuide(role);
    if (!next) return;
    setGuide(next);
    const timer = window.setTimeout(() => setGuide(null), 3000);
    return () => window.clearTimeout(timer);
  }, [role, trialOpen]);

  if (!guide) return null;
  return (
    <div role="status" className="mb-3 rounded-2xl bg-[#123a66] px-4 py-3 text-white shadow-lg">
      <p className="text-[11px] text-white/70">رسائل الإدارة</p>
      <p className="mt-0.5 font-bold">{guide.title}</p>
      <p className="mt-1 text-sm leading-6 text-white/90">{guide.body}</p>
    </div>
  );
}
