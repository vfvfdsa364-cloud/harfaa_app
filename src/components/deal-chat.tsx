import { useEffect, useRef, useState } from "react";
import { VoiceMic } from "@/components/voice-mic";
import { clock, newMessageId } from "@/lib/chat-message";
import { deviceKey } from "@/lib/device-key";
import { speakLine } from "@/lib/chime";
import { listJobMessages, pushJobMessage } from "@/lib/job-chat";
import type { ChatRole, JobMessage } from "@/lib/chat-message";

const LINES = ["أنا في الموقع", "أين وصلت", "انتظرني قليلاً", "اتصل بي"];

export function DealChat({ jobId, role, lines, compact = false, compose = false }: { jobId: string; role: ChatRole; lines?: string[]; compact?: boolean; compose?: boolean }) {
  const [rows, setRows] = useState<JobMessage[]>([]);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const seen = useRef(new Set<string>());
  const primed = useRef(false);
  const who = role === "customer" ? "الكابتن" : "الزبون";
  const chips = lines ?? LINES;

  useEffect(() => {
    let stop = false;
    async function load() {
      try {
        const list = await listJobMessages({ data: { jobId, deviceKey: deviceKey() } });
        if (!stop) setRows(list);
      } catch {
        /* المحاولة التالية */
      }
    }
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void load();
    }, 3500);
    const onWake = () => {
      if (document.visibilityState === "visible") void load();
    };
    const onPush = (event: MessageEvent) => {
      const kind = event.data?.type;
      if (kind === "harfaa-pull" || kind === "harfaa-open" || kind === "hirfa-pull" || kind === "hirfa-open") void load();
    };
    document.addEventListener("visibilitychange", onWake);
    navigator.serviceWorker?.addEventListener("message", onPush);
    return () => {
      stop = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onWake);
      navigator.serviceWorker?.removeEventListener("message", onPush);
    };
  }, [jobId]);

  useEffect(() => {
    if (!primed.current) {
      if (rows.length === 0) return;
      for (const item of rows) seen.current.add(item.id);
      primed.current = true;
      return;
    }
    for (const item of rows) {
      if (seen.current.has(item.id)) continue;
      seen.current.add(item.id);
      if (item.sender !== role && item.kind === "text") speakLine(item.body);
    }
  }, [rows, role]);

  async function reload() {
    const list = await listJobMessages({ data: { jobId, deviceKey: deviceKey() } });
    setRows(list);
  }

  async function send(body: string) {
    const clean = body.trim();
    if (!clean) return;
    try {
      await pushJobMessage({ data: { id: newMessageId(), jobId, sender: role, kind: "text", body: clean, deviceKey: deviceKey() } });
      setText("");
      setErr("");
      await reload();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "ما انرسلت الرسالة.");
    }
  }

  return (
    <section className={compose ? "grid w-full min-w-0 max-w-full gap-2 overflow-x-hidden" : compact ? "mt-3 grid w-full min-w-0 max-w-full gap-2 overflow-x-hidden text-start" : "mt-3 box-border w-full min-w-0 max-w-full overflow-x-hidden rounded-3xl bg-paper p-4 ring-1 ring-line"}>
      {!compose && !compact && <p className="font-bold">المحادثة مع {who}</p>}
      {!compose && !compact && <p className="mt-1 text-sm text-stone">رسائل قصيرة، ومنها الرسالة الصوتية. تصل للطرف الثاني.</p>}
      {!compose && (
      <div className={compact ? "grid max-h-28 gap-1 overflow-y-auto" : "mt-3 grid max-h-56 gap-2 overflow-y-auto"}>
        {rows.length === 0 ? <p className="text-sm text-stone">{compact ? "لا رسالة بعد." : "لا رسائل بعد."}</p> : null}
        {(compact ? rows.slice(-3) : rows).map((item) => (
          <div key={item.id} className={item.sender === role ? "rounded-xl bg-[#146c36] px-3 py-2 text-sm font-bold text-white" : "rounded-xl bg-[#e7f1fa] px-3 py-2 text-sm font-bold text-[#123a66]"}>
            {item.kind === "voice" && item.body.startsWith("data:audio/") ? (
              <>
                <p>رسالة صوتية {item.durationMs ? clock(item.durationMs) : ""}</p>
                <audio controls preload="none" src={item.body} className="mt-1 h-9 w-full" />
              </>
            ) : (
              item.body
            )}
          </div>
        ))}
      </div>
      )}
      {!compose && (
      <div className="flex min-w-0 items-center gap-2 overflow-x-hidden">
        <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto">
          {chips.map((line) => (
            <button key={line} type="button" onClick={() => void send(line)} className="h-9 shrink-0 whitespace-nowrap rounded-full bg-sand px-3 text-xs font-bold">
              {line}
            </button>
          ))}
        </div>
      </div>
      )}
      {(compose || !compact) && (
        <form
          className="flex w-full min-w-0 gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void send(text);
          }}
        >
          <input value={text} onChange={(event) => setText(event.target.value)} placeholder="اكتب رسالة" className="h-12 min-w-0 flex-1 rounded-2xl bg-sand px-3 outline-none ring-1 ring-line" />
          <span className="shrink-0"><VoiceMic jobId={jobId} role={role} onSent={() => void reload().catch(() => undefined)} /></span>
          <button type="submit" className="h-12 shrink-0 rounded-2xl bg-[#146c36] px-4 font-bold text-white">إرسال</button>
        </form>
      )}
      {err ? <p className="text-sm font-bold text-[#9f1d1d]">{err}</p> : null}
    </section>
  );
}
