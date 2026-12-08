import { BellRing, CheckCircle2, MapPinCheck, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { playCaptainArrivePing, playCustomerArrival, playSuccess, primeAudio, speakLine } from "@/lib/chime";
import { notice } from "@/lib/notice";
import { useApp } from "@/lib/store";

function SoundBars({ active }: { active: boolean }) {
  if (!active) return null;
  return (
    <span className="inline-flex h-3.5 items-end gap-0.5" aria-hidden="true">
      <span className="arrive-wave h-2 w-0.5 rounded-full bg-current" style={{ animationDelay: "0ms" }} />
      <span className="arrive-wave h-3.5 w-0.5 rounded-full bg-current" style={{ animationDelay: "150ms" }} />
      <span className="arrive-wave h-2.5 w-0.5 rounded-full bg-current" style={{ animationDelay: "300ms" }} />
    </span>
  );
}

export function ReverseCustomerArrivalCard({
  orderId,
  stage,
  workAt,
  wazeUrl,
}: {
  orderId: string;
  stage?: string;
  workAt?: number;
  wazeUrl?: string;
}) {
  const [burst, setBurst] = useState(false);
  const [cooldown, setCooldown] = useState(false);
  const burstTimer = useRef(0);
  const coolTimer = useRef(0);
  const arrived = stage === "arrived";

  useEffect(() => {
    return () => {
      window.clearTimeout(burstTimer.current);
      window.clearTimeout(coolTimer.current);
    };
  }, []);

  function triggerVisualBurst() {
    setBurst(true);
    setCooldown(true);
    window.clearTimeout(burstTimer.current);
    window.clearTimeout(coolTimer.current);
    burstTimer.current = window.setTimeout(() => setBurst(false), 2600);
    coolTimer.current = window.setTimeout(() => setCooldown(false), 4000);
  }

  function handleArriveClick() {
    void primeAudio();
    playCustomerArrival();
    speakLine("تم تسجيل وصولك، يرجى انتظار تأكيد الكابتن");
    notice("تم إشعار الكابتن بوصولك للموقع ✓", "ok");
    triggerVisualBurst();
    useApp.getState().signalArrival(orderId);
  }

  function handleReAlert() {
    if (cooldown) return;
    void primeAudio();
    playCustomerArrival();
    speakLine("تنبيه جديد، الزبون وصل إلى المحل");
    notice("تم إرسال تنبيه وصول جديد للكابتن", "ok");
    triggerVisualBurst();
    useApp.getState().sayCue(orderId, "ز:الزبون عند المحل ينتظرك الآن");
  }

  if (arrived && !workAt) {
    return (
      <div className="arrive-enter arrive-pulse mt-3 grid gap-2.5 rounded-2xl bg-[#146c36]/10 p-3.5 text-start ring-2 ring-[#146c36]">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#146c36]">
            <span className="relative flex size-2.5 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#f0c014] opacity-85" />
              <span className="relative inline-flex size-2.5 rounded-full bg-[#146c36]" />
            </span>
            <CheckCircle2 className="size-4 shrink-0" />
            وصلت إلى موقع الكابتن
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#146c36] px-2 py-0.5 text-[11px] font-bold text-white">
            <SoundBars active={burst} />
            {burst ? "تم إرسال التنبيه" : "بانتظار الكابتن"}
          </span>
        </div>

        <p className="text-sm font-semibold text-[#10233d]">
          أنت في موقع الكابتن الآن ✓ بانتظار تأكيد الكابتن لوصولك وبدء الخدمة.
        </p>

        {wazeUrl && (
          <a
            href={wazeUrl}
            target="_blank"
            rel="noreferrer"
            className="flex h-11 items-center justify-center gap-2 rounded-xl bg-[#146c36] text-sm font-bold text-white shadow-sm"
          >
            التوجه إلى موقع الكابتن عبر ويز
          </a>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-xs font-bold text-[#146c36] ring-1 ring-[#146c36]/25">
          <span className="inline-flex items-center gap-1.5">
            <Volume2 className="size-4 shrink-0" />
            تم إشعار الكابتن بوصولك للموقع ✓
          </span>
          <button
            type="button"
            disabled={cooldown}
            onClick={handleReAlert}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#f0c014] px-2.5 text-[11px] font-bold text-[#1c1712] transition active:scale-95 disabled:opacity-55"
          >
            <BellRing className="size-3.5" />
            {cooldown ? "تم التنبيه" : "إعادة تنبيه الكابتن"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-3 grid gap-2 rounded-2xl bg-[#123a66]/10 p-3 text-start ring-1 ring-[#123a66]/20">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-[#123a66]">المسار المعكوس · التوجه لموقع الكابتن</span>
        <span className="rounded-lg bg-[#123a66] px-2 py-0.5 text-[11px] font-bold text-white">في الطريق</span>
      </div>
      <p className="text-sm font-semibold text-[#10233d]">
        وافق الكابتن على الطلب. توجه إلى موقع الكابتن عبر ويز، وعند وصولك اضغط زر (لقد وصلت).
      </p>
      {wazeUrl && (
        <a
          href={wazeUrl}
          target="_blank"
          rel="noreferrer"
          className="flex h-11 items-center justify-center gap-2 rounded-xl bg-[#146c36] text-sm font-bold text-white shadow-sm"
        >
          التوجه إلى موقع الكابتن عبر ويز
        </a>
      )}
      {!arrived && !workAt && stage !== "work" && stage !== "pay" && (
        <button
          type="button"
          onClick={handleArriveClick}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white text-sm font-bold text-[#146c36] ring-1 ring-[#146c36] transition active:scale-[0.98] active:bg-[#146c36] active:text-white"
        >
          <MapPinCheck className="size-4 shrink-0" />
          لقد وصلت
        </button>
      )}
    </div>
  );
}

export function ReverseCaptainArrivalPanel({
  jobId,
  stage,
  customerName,
  cue,
  onConfirmArrival,
}: {
  jobId: string;
  stage: string;
  customerName?: string;
  cue?: string;
  onConfirmArrival: () => void;
}) {
  const pingedKey = useRef("");
  const [pulseWave, setPulseWave] = useState(false);

  useEffect(() => {
    if (stage !== "arrived") {
      setPulseWave(false);
      return;
    }
    const key = `${jobId}:${stage}:${cue ?? ""}`;
    if (pingedKey.current === key) return;
    pingedKey.current = key;
    playCaptainArrivePing();
    setPulseWave(true);
    const timer = window.setTimeout(() => setPulseWave(false), 3200);
    return () => window.clearTimeout(timer);
  }, [jobId, stage, cue]);

  function handleReplaySound() {
    void primeAudio();
    playCaptainArrivePing();
    speakLine(cue?.startsWith("ز:") ? cue.slice(2) : "وصل الزبون إلى المحل وهو في موقعك الآن");
    setPulseWave(true);
    window.setTimeout(() => setPulseWave(false), 2400);
  }

  function handleConfirm() {
    void primeAudio();
    playSuccess();
    onConfirmArrival();
  }

  if (stage === "arrived") {
    return (
      <div className="arrive-enter arrive-pulse grid gap-2.5 rounded-2xl bg-[#146c36]/12 p-3.5 text-start ring-2 ring-[#146c36]">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#146c36]">
            <span className="relative flex size-2.5 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#f0c014] opacity-85" />
              <span className="relative inline-flex size-2.5 rounded-full bg-[#146c36]" />
            </span>
            <BellRing className="size-4 shrink-0" />
            المسار المعكوس · تأكيد وصول الزبون
          </span>
          <button
            type="button"
            onClick={handleReplaySound}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#146c36] px-2.5 py-1 text-[11px] font-bold text-white transition active:scale-95"
          >
            <SoundBars active={pulseWave} />
            <Volume2 className="size-3.5" />
            تنبيه صوتي
          </button>
        </div>

        <p className="text-sm font-bold text-[#10233d]">
          لقد ضغط {customerName || "الزبون"} «لقد وصلت» وهو في موقعك الآن!
        </p>

        <button
          type="button"
          onClick={handleConfirm}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#146c36] font-bold text-white shadow-sm transition active:scale-[0.98]"
        >
          <CheckCircle2 className="size-5 shrink-0" />
          تأكيد وصول الزبون (وصل الزبون وابدأ العمل)
        </button>
      </div>
    );
  }

  return (
    <div className="grid gap-2 rounded-2xl bg-[#123a66]/10 p-3.5 text-start ring-1 ring-[#123a66]/20">
      <p className="text-xs font-bold text-[#123a66]">نوع الحجز: مجيء الزبون إلى موقعك</p>
      <p className="text-sm font-bold text-[#10233d]">الزبون في الطريق إلى موقعك/محلك الآن... ابقَ في الموقع.</p>
      <button
        type="button"
        onClick={handleConfirm}
        className="mt-1 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#146c36] font-bold text-white shadow-sm transition active:scale-[0.98]"
      >
        <CheckCircle2 className="size-5 shrink-0" />
        تأكيد وصول الزبون (وصل الزبون وابدأ العمل)
      </button>
    </div>
  );
}
