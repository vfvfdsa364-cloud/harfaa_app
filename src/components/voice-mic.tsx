import { useEffect, useRef, useState } from "react";
import { clock, micError, newMessageId } from "@/lib/chat-message";
import { deviceKey } from "@/lib/device-key";
import { pushJobMessage } from "@/lib/job-chat";

const MAX_MS = 20_000;

function pickMime() {
  if (typeof MediaRecorder === "undefined") return "";
  const types = ["audio/mp4", "audio/aac", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/3gpp"];
  return types.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

export function VoiceMic({
  jobId,
  role,
  onSent,
}: {
  jobId: string;
  role: "customer" | "captain";
  onSent?: () => void;
}) {
  const [on, setOn] = useState(false);
  const [note, setNote] = useState("");
  const [left, setLeft] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const started = useRef(0);
  const stopTimer = useRef(0);

  useEffect(() => {
    return () => {
      window.clearTimeout(stopTimer.current);
      if (rec.current && rec.current.state !== "inactive") rec.current.stop();
    };
  }, []);

  useEffect(() => {
    if (!on) return;
    const timer = window.setInterval(() => setLeft(Date.now() - started.current), 250);
    return () => window.clearInterval(timer);
  }, [on]);

  function finish(recorder: MediaRecorder, stream: MediaStream) {
    window.clearTimeout(stopTimer.current);
    stream.getTracks().forEach((track) => track.stop());
    const type = recorder.mimeType || pickMime() || "audio/mp4";
    const blob = new Blob(chunks.current, { type });
    if (blob.size < 80) {
      setNote("التسجيل قصير جداً. اضغط واستمر لثوانٍ ثم أوقف.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const body = String(reader.result ?? "");
      void pushJobMessage({
        data: {
          id: newMessageId(),
          jobId,
          sender: role,
          kind: "voice",
          body,
          durationMs: Date.now() - started.current,
          deviceKey: deviceKey(),
        },
      })
        .then(() => {
          setNote("وصلت الرسالة الصوتية.");
          onSent?.();
        })
        .catch((error: unknown) => setNote(error instanceof Error ? error.message : "ما انرسلت الرسالة."));
    };
    reader.readAsDataURL(blob);
  }

  async function toggle() {
    if (on && rec.current && rec.current.state !== "inactive") {
      rec.current.stop();
      setOn(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setNote("هذا الجهاز لا يدعم الميكروفون داخل التطبيق.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = pickMime();
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunks.current = [];
      started.current = Date.now();
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.current.push(event.data);
      };
      recorder.onstop = () => finish(recorder, stream);
      recorder.start(250);
      rec.current = recorder;
      setOn(true);
      setLeft(0);
      setNote("");
      stopTimer.current = window.setTimeout(() => {
        if (recorder.state !== "inactive") recorder.stop();
        setOn(false);
      }, MAX_MS);
    } catch (error) {
      setNote(micError(error));
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void toggle()}
        className={on ? "h-10 rounded-full bg-[#9f1d1d] px-3 text-sm font-bold text-white" : "h-10 rounded-full bg-[#146c36] px-3 text-sm font-bold text-white"}
      >
        {on ? `إيقاف ${clock(left)}` : "رسالة صوتية"}
      </button>
      {note ? <p className="basis-full text-sm font-bold">{note}</p> : null}
    </>
  );
}
