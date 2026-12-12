import { MessageCircle, RefreshCw, Send } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Empty, when } from "@/components/owner-desk";
import { LongPressDeleteBar, LongPressHint, useLongPressHold } from "@/components/owner-long-press";
import { cn } from "@/lib/cn";
import {
  deleteOwnerSupportEntry,
  listOwnerSupportInbox,
  replyOwnerSupportThread,
  type SupportThread,
} from "@/lib/profile-support";

export function OwnerSupportInbox() {
  const [threads, setThreads] = useState<SupportThread[]>([]);
  const [loading, setLoading] = useState(true);
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [sendingPhone, setSendingPhone] = useState("");
  const [deletingKey, setDeletingKey] = useState("");
  const [note, setNote] = useState("");
  const hold = useLongPressHold<string>();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listOwnerSupportInbox();
      setThreads(data);
    } catch {
      /* Owner session not active yet */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const totalUnread = useMemo(
    () => threads.reduce((sum, item) => sum + item.unreadCount, 0),
    [threads],
  );

  async function sendReply(phone: string) {
    const body = (replies[phone] ?? "").trim();
    if (body.length < 2) return;
    setSendingPhone(phone);
    setNote("");
    try {
      const saved = await replyOwnerSupportThread({ data: { phone, body } });
      setThreads((prev) =>
        prev.map((thread) =>
          thread.phone === phone
            ? {
                ...thread,
                unreadCount: 0,
                lastAt: saved.createdAt,
                messages: [...thread.messages, saved],
              }
            : thread,
        ),
      );
      setReplies((prev) => ({ ...prev, [phone]: "" }));
      setNote(`تم إرسال رد فريق حرفة إلى ${phone}.`);
    } catch (reason) {
      setNote(reason instanceof Error ? reason.message : "تعذر إرسال الرد.");
    } finally {
      setSendingPhone("");
    }
  }

  async function confirmDeleteThread(phone: string) {
    const key = `thread:${phone}`;
    setDeletingKey(key);
    setNote("");
    try {
      await deleteOwnerSupportEntry({ data: { mode: "thread", phone } });
      setThreads((prev) => prev.filter((item) => item.phone !== phone));
      hold.disarm();
      setNote(`تم حذف محادثة ${phone}.`);
    } catch (reason) {
      setNote(reason instanceof Error ? reason.message : "تعذر حذف المحادثة.");
    } finally {
      setDeletingKey("");
    }
  }

  async function confirmDeleteMessage(phone: string, msgId: string) {
    const key = `msg:${msgId}`;
    setDeletingKey(key);
    setNote("");
    try {
      await deleteOwnerSupportEntry({ data: { mode: "message", id: msgId } });
      setThreads((prev) =>
        prev
          .map((thread) => {
            if (thread.phone !== phone) return thread;
            const remaining = thread.messages.filter((item) => item.id !== msgId);
            return {
              ...thread,
              messages: remaining,
              unreadCount: remaining.filter((item) => item.direction === "user" && !item.readByOwner).length,
            };
          })
          .filter((thread) => thread.messages.length > 0),
      );
      hold.disarm();
      setNote("تم حذف الرسالة.");
    } catch (reason) {
      setNote(reason instanceof Error ? reason.message : "تعذر حذف الرسالة.");
    } finally {
      setDeletingKey("");
    }
  }

  return (
    <section className="rounded-3xl bg-paper p-4 text-ink ring-1 ring-line">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-[#146c36] text-white">
            <MessageCircle className="size-5" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold">مراسلات الكباتن والزبائن لفريق حرفة</h2>
              {totalUnread > 0 && (
                <span className="rounded-full bg-[#c62828] px-2 py-0.5 text-[11px] font-bold text-white">
                  {totalUnread} جديدة
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs leading-5 text-stone">
              الرسائل الواردة من صفحة الملف الشخصي للكباتن والزبائن. ردّك يظهر مباشرة في ملف المستخدم الشخصي مع إشعار.
            </p>
            <LongPressHint className="mt-1" />
          </div>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="grid size-9 shrink-0 place-items-center rounded-xl bg-sand text-ink ring-1 ring-line"
          aria-label="تحديث صندوق المراسلات"
        >
          <RefreshCw className={cn("size-4", loading && "animate-spin")} />
        </button>
      </div>

      {note && (
        <p className="mt-3 rounded-xl bg-[#146c36]/10 px-3 py-2 text-xs font-bold text-[#146c36]">
          {note}
        </p>
      )}

      <div className="mt-3 grid gap-3">
        {loading && threads.length === 0 ? (
          <p className="py-4 text-center text-xs text-stone">جاري تحميل المراسلات…</p>
        ) : threads.length === 0 ? (
          <Empty>لا توجد مراسلات واردة من الكباتن أو الزبائن بعد.</Empty>
        ) : (
          threads.map((thread) => {
            const busy = sendingPhone === thread.phone;
            const replyText = replies[thread.phone] ?? "";
            const threadHoldKey = `thread:${thread.phone}`;
            const threadArmed = hold.armedKey === threadHoldKey;
            return (
              <article
                key={thread.phone}
                {...hold.bind(threadHoldKey)}
                className={cn(
                  "rounded-2xl p-3.5 ring-1 transition",
                  threadArmed ? "bg-[#fff4f2] ring-[#9f1d1d]" : "bg-sand/40 ring-line",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[10px] font-bold text-white",
                          thread.role === "captain" ? "bg-[#1c1712]" : "bg-[#123a66]",
                        )}
                      >
                        {thread.role === "captain" ? "كابتن" : "زبون"}
                      </span>
                      <p className="truncate text-sm font-bold text-ink">
                        {thread.senderName || thread.phone}
                      </p>
                    </div>
                    <p dir="ltr" className="mt-0.5 text-xs text-stone">
                      {thread.phone} · {when(thread.lastAt)}
                    </p>
                  </div>
                  {thread.unreadCount > 0 && (
                    <span className="shrink-0 rounded-full bg-[#c62828] px-2.5 py-0.5 text-[11px] font-bold text-white">
                      {thread.unreadCount} غير مقروءة
                    </span>
                  )}
                </div>

                {threadArmed && (
                  <LongPressDeleteBar
                    label={`حذف محادثة ${thread.senderName || thread.phone}`}
                    busy={deletingKey === threadHoldKey}
                    onConfirm={() => void confirmDeleteThread(thread.phone)}
                    onCancel={hold.disarm}
                  />
                )}

                <div className="mt-2.5 max-h-56 space-y-2 overflow-y-auto rounded-xl bg-white p-2.5 ring-1 ring-line/60">
                  {thread.messages.map((msg) => {
                    const isTeam = msg.direction === "team";
                    const msgHoldKey = `msg:${msg.id}`;
                    const msgArmed = hold.armedKey === msgHoldKey;
                    return (
                      <div
                        key={msg.id}
                        {...hold.bind(msgHoldKey)}
                        className={cn(
                          "rounded-xl px-3 py-2 text-xs leading-5 transition",
                          isTeam
                            ? "bg-[#146c36] text-white"
                            : "bg-sand/60 text-ink",
                          msgArmed && "ring-2 ring-[#9f1d1d]",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 text-[10px] opacity-80">
                          <span className="font-bold">
                            {isTeam ? "رد فريق حرفة" : thread.senderName || "المستخدم"}
                          </span>
                          <span>{when(msg.createdAt)}</span>
                        </div>
                        <p className="mt-0.5 whitespace-pre-wrap break-words">{msg.body}</p>
                        {msgArmed && (
                          <LongPressDeleteBar
                            label="حذف هذه الرسالة"
                            busy={deletingKey === msgHoldKey}
                            onConfirm={() => void confirmDeleteMessage(thread.phone, msg.id)}
                            onCancel={hold.disarm}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="mt-2.5 flex gap-2">
                  <input
                    value={replyText}
                    onChange={(e) =>
                      setReplies((prev) => ({
                        ...prev,
                        [thread.phone]: e.target.value.slice(0, 800),
                      }))
                    }
                    placeholder="اكتب رد فريق حرفة..."
                    className="h-10 flex-1 rounded-xl bg-white px-3 text-xs outline-none ring-1 ring-line"
                  />
                  <button
                    type="button"
                    disabled={busy || replyText.trim().length < 2}
                    onClick={() => void sendReply(thread.phone)}
                    className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-[#123a66] px-3.5 text-xs font-bold text-white disabled:opacity-50"
                  >
                    <Send className="size-3.5" />
                    <span>{busy ? "…" : "رد"}</span>
                  </button>
                </div>
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}

