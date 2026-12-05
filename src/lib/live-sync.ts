const STAGE_ORDER = ["confirm", "offer", "ask", "fee", "go", "arrived", "pay", "work"];

export type LiveSnap = {
  status: string;
  stage?: string;
  quote?: number | null;
  syncedAt?: number;
  serverAt?: number;
};

export function shouldTakeLive(local: LiveSnap, remote: { status: string; stage?: string; updatedAt: number; quote?: number | null }) {
  const localStage = Math.max(0, STAGE_ORDER.indexOf(local.stage ?? "confirm"));
  const remoteStage = Math.max(0, STAGE_ORDER.indexOf(remote.stage ?? "confirm"));
  const terminal = remote.status === "done" || remote.status === "cancelled" || remote.status === "declined";
  if (terminal && local.status !== remote.status) return true;
  if (remote.status === "new" && (local.status === "accepted" || local.status === "sent" || local.status === "working")) return false;
  if (remoteStage > localStage) return true;
  if ((local.status === "new" || local.status === "sent") && remote.status === "accepted") return true;
  if (remoteStage < localStage) return false;
  if (remote.quote != null && remote.quote !== local.quote && remote.updatedAt >= (local.serverAt ?? 0)) return true;
  // مقارنة بآخر نسخة من السيرفر فقط. syncedAt ساعة الهاتف، ولو تقدّمت تُسقط موقع الكابتن.
  return remote.updatedAt > (local.serverAt ?? 0);
}
