import { useEffect, useState } from "react";
import { playCaptainArrivePing, primeAudio, speakLine } from "@/lib/chime";
import { notice, onNotice, type NoticeTone } from "@/lib/notice";
import { helpFor } from "@/lib/guides";
import { enableCaptainPush, enableLivePush } from "@/lib/wake-push";
import { shopVisit } from "@/lib/visit";
import { useApp, type ThemeMode } from "@/lib/store";

export function Preferences() {
  const theme = useApp((s) => s.theme);
  const font = useApp((s) => s.font);
  const [toast, setToast] = useState<{ text: string; tone: NoticeTone } | null>(null);

  useEffect(() => {
    document.documentElement.dataset.font = font;
  }, [font]);

  useEffect(() => {
    const root = document.documentElement;
    const apply = (mode: ThemeMode) => {
      const dark =
        mode === "dark" || (mode === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches);
      root.dataset.theme = dark ? "dark" : "light";
    };
    apply(theme);
    if (theme !== "auto") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => apply("auto");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);

  useEffect(() => {
    let asked = false;
    function onDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (!target.closest("button, a, [role='button'], [role='switch'], label, summary")) return;
      void primeAudio();
      if (!asked && typeof Notification !== "undefined" && Notification.permission === "default") {
        asked = true;
        void Notification.requestPermission().then((permission) => {
          if (permission !== "granted") return;
          const state = useApp.getState();
          if (state.role === "captain" && state.captain) void enableCaptainPush(state.captain, true);
          else if (/^07\d{9}$/.test(state.phone)) void enableLivePush({ phone: state.phone, cityId: state.cityId }, true);
        });
      }
    }
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);

  useEffect(() => {
    let timer = 0;
    const stop = onNotice((text, tone) => {
      setToast({ text, tone });
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setToast(null), 4200);
    });
    const stopStore = useApp.subscribe((state, prev) => {
      const role = state.role === "captain" ? "captain" : "customer";
      const say = (text: string, fallback: boolean) => {
        if (state.trialOpen === false) {
          notice(text);
          return;
        }
        const help = helpFor(text, role) || (fallback ? "لا بأس. رسالة اليوم بانتظارك داخل رسائل الإدارة." : "");
        notice(help ? `${text} ${help}` : text);
      };
      if (state.liveError && state.liveError !== prev.liveError) say(state.liveError, true);
      if (state.locateError && state.locateError !== prev.locateError) say(state.locateError, true);
      for (const req of state.requests) {
        if (role === "captain") continue;
        const old = prev.requests.find((item) => item.id === req.id);
        if (!old || old.status === req.status) continue;
        if (req.status === "declined") say("تحذير: رفض الحرفي الطلب.", false);
        if (req.status === "cancelled") {
          say(req.failReason.startsWith("الزبون:") ? "تم إلغاء الطلب." : "تحذير: ألغى الكابتن الاتفاق. ما انخصم أي مبلغ.", false);
        }
      }
      for (const job of state.captainJobs) {
        if (role !== "captain") continue;
        const old = prev.captainJobs.find((item) => item.id === job.id);
        if (old && old.status !== job.status) {
          if (job.status === "cancelled") {
            say(job.failReason.startsWith("الكابتن:") ? "تم إلغاء الاتفاق." : "تحذير: الزبون ألغى الاتفاق.", false);
          }
          if (job.status === "declined") say("تحذير: تم رفض الطلب.", false);
        }
        if (old && shopVisit(job.tradeId, job.meet)) {
          const arrivedNow = job.stage === "arrived" && old.stage !== "arrived";
          const cuePing = Boolean(job.cue?.startsWith("ز:")) && job.cue !== old.cue;
          if (arrivedNow || cuePing) {
            playCaptainArrivePing();
            speakLine(job.cue?.startsWith("ز:") ? job.cue.slice(2) : "وصل الزبون إلى المحل وهو بانتظارك الآن");
            notice(`🔔 ${job.customerName || "الزبون"} وصل إلى المحل وهو بانتظارك الآن!`, "ok");
          }
        }
      }
    });
    let lastAlert = "";
    const obs = new MutationObserver(() => {
      const text = document.querySelector("[role='alert']")?.textContent?.trim() ?? "";
      if (!text) {
        lastAlert = "";
        return;
      }
      if (text === lastAlert) return;
      lastAlert = text;
      notice(text);
    });
    obs.observe(document.body, { subtree: true, childList: true, characterData: true });
    return () => {
      stop();
      stopStore();
      obs.disconnect();
      window.clearTimeout(timer);
    };
  }, []);

  if (!toast) return null;
  return (
    <div
      role="status"
      className={
        toast.tone === "warn"
          ? "arrive-enter fixed inset-x-4 bottom-24 z-[80] rounded-2xl bg-[#9f1d1d] px-4 py-3 text-center text-sm font-bold text-white shadow-lg"
          : "arrive-enter arrive-pulse fixed inset-x-4 bottom-24 z-[80] rounded-2xl bg-[#146c36] px-4 py-3 text-center text-sm font-bold text-white shadow-lg ring-2 ring-[#f0c014]/60"
      }
    >
      {toast.text}
    </div>
  );
}