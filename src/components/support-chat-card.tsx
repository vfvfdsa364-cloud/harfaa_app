import { MessageCircle, RefreshCw, Send } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { captainDeviceKey, deviceKey } from "@/lib/device-key";
import { isIraqiPhone } from "@/lib/phone";
import {
  listMySupportMessages,
  sendMySupportMessage,
  type SupportMessageItem,
} from "@/lib/profile-support";

function formatClock(ms: number) {
  if (!ms) return "";
  try {
    return new Intl.DateTimeFormat("ar-IQ", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(ms));
  } catch {
    return "";
  }
}

export function SupportChatCard({
  role,
  phone,
  senderName,
  onRegister,
}: {
  role: "customer" | "captain";
  phone: string;
  senderName: string;
  onRegister?: () => void;
}) {
  const registered = isIraqiPhone(phone);
  const [messages, setMessages] = useState<SupportMessageItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [okNote, setOkNote] = useState("");

  const resolveKey = useCallback(async () => {
    if (role === "captain" && registered) {
      return captainDeviceKey(phone).catch(() => deviceKey("captain"));
    }
    return deviceKey(role);
  }, [role, phone, registered]);

  const load = useCallback(async () => {
    if (!registered) return;
    setLoading(true);
    setError("");
    try {
      const key = await resolveKey();
      const rows = await listMySupportMessages({
        data: { phone, role, deviceKey: key },
      });
      setMessages(rows);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر تحميل المحادثة حالياً.");
    } finally {
      setLoading(false);
    }
  }, [registered, resolveKey, phone, role]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSend() {
    const clean = draft.trim();
    if (clean.length < 2) {
      setError("اكتب رسالتك لفريق حرفة أولاً.");
      return;
    }
    setSending(true);
    setError("");
    setOkNote("");
    try {
      const key = await resolveKey();
      const saved = await sendMySupportMessage({
        data: {
          phone,
          role,
          senderName: senderName || (role === "captain" ? "كابتن حرفة" : "زبون حرفة"),
          body: clean,
          deviceKey: key,
        },
      });
      setMessages((prev) => [...prev, saved]);
      setDraft("");
      setOkNote("وصلت رسالتك إلى فريق حرفة وسيتم الرد عليك هنا.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر إرسال الرسالة.");
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="overflow-hidden rounded-[1.75rem] bg-paper text-ink shadow-sm ring-1 ring-line">
      <div className="flex items-center justify-between gap-3 border-b border-line/70 bg-[#123a66] px-4 py-3.5 text-white">
        <div className="flex items-center gap-2.5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/15">
            <MessageCircle className="size-5" />
          </span>
          <div>
            <h2 className="text-base font-bold">مراسلة فريق حرفة</h2>
            <p className="text-xs text-white/75">
              تواصل مباشرة مع الإدارة لأي استفسار أو مشكلة — الرد يظهر هنا فوراً.
            </p>
          </div>
        </div>
        {registered && (
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            aria-label="تحديث المحادثة"
            className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/15 text-white hover:bg-white/25 disabled:opacity-50"
          >
            <RefreshCw className={cn("size-4", loading && "animate-spin")} />
          </button>
        )}
      </div>

      <div className="p-4">
        {!registered ? (
          <div className="rounded-2xl bg-sand/60 p-4 text-center">
            <p className="text-sm font-semibold text-ink">
              سجّل رقم هاتفك أولاً حتى تتمكن من مراسلة فريق حرفة واستلام الردود في ملفك الشخصي.
            </p>
            {onRegister && (
              <button
                type="button"
                onClick={onRegister}
                className="mt-3 h-10 rounded-xl bg-[#123a66] px-4 text-sm font-bold text-white"
              >
                تسجيل الحساب الآن
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="max-h-72 space-y-2.5 overflow-y-auto rounded-2xl bg-sand/40 p-3 ring-1 ring-line/60">
              {loading && messages.length === 0 ? (
                <p className="py-6 text-center text-xs text-stone">جاري تحميل المحادثة…</p>
              ) : messages.length === 0 ? (
                <p className="py-6 text-center text-xs leading-6 text-stone">
                  لا توجد رسائل بعد. اكتب سؤالك أو ملاحظتك أدناه وسيتابعها فريق حرفة.
                </p>
              ) : (
                messages.map((msg) => {
                  const isTeam = msg.direction === "team";
                  return (
                    <div
                      key={msg.id}
                      className={cn("flex flex-col", isTeam ? "items-end" : "items-start")}
                    >
                      <div
                        className={cn(
                          "max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-6",
                          isTeam
                            ? "bg-[#146c36] text-white"
                            : "bg-white text-ink ring-1 ring-line",
                        )}
                      >
                        <p className={cn("text-[11px] font-bold", isTeam ? "text-white/80" : "text-[#123a66]")}>
                          {isTeam ? "فريق حرفة" : "أنت"}
                        </p>
                        <p className="mt-0.5 whitespace-pre-wrap break-words">{msg.body}</p>
                        <p className={cn("mt-1 text-[10px]", isTeam ? "text-white/70" : "text-stone")}>
                          {formatClock(msg.createdAt)}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="mt-3 grid gap-2">
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value.slice(0, 800))}
                placeholder="اكتب رسالتك إلى فريق حرفة هنا..."
                rows={3}
                className="w-full rounded-2xl bg-sand/50 px-3.5 py-2.5 text-sm text-ink outline-none ring-1 ring-line focus:ring-[#123a66]"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-stone">{draft.length} / 800</span>
                <button
                  type="button"
                  disabled={sending || draft.trim().length < 2}
                  onClick={() => void handleSend()}
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#123a66] px-5 text-sm font-bold text-white disabled:opacity-50"
                >
                  <Send className="size-4" />
                  <span>{sending ? "جاري الإرسال…" : "إرسال لفريق حرفة"}</span>
                </button>
              </div>
            </div>

            {okNote && (
              <p className="mt-2.5 rounded-xl bg-[#146c36]/10 px-3 py-2 text-xs font-bold text-[#146c36]">
                {okNote}
              </p>
            )}
            {error && (
              <p className="mt-2.5 rounded-xl bg-[#9f1d1d]/10 px-3 py-2 text-xs font-bold text-[#9f1d1d]">
                {error}
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
