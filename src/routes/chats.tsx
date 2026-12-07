import { createFileRoute, Link } from "@tanstack/react-router";
import { DealChat } from "@/components/deal-chat";
import { Shell } from "@/components/shell";
import { tradeById } from "@/data/catalog";
import { ORDER_STATUS, orderStatusLabel, orderStatusOf } from "@/lib/order-status";
import { droppedName, useApp } from "@/lib/store";

export const Route = createFileRoute("/chats")({
  component: ChatsPage,
});

function ChatsPage() {
  const hidden = useApp((s) => s.hidden);
  const rows = useApp((s) => s.requests)
    .filter((req) => !hidden.includes(req.id) && !droppedName(req.customerName) && req.status !== "cancelled" && req.status !== "declined")
    .slice()
    .sort((a, b) => (b.syncedAt || b.createdAt) - (a.syncedAt || a.createdAt));
  const deal = rows.find((req) => req.status === "accepted" || req.status === "arrived" || req.status === "working" || req.status === "sent") ?? rows[0];

  return (
    <Shell>
      <h1 className="text-2xl font-bold">المحادثات</h1>
      <p className="mt-1 text-sm text-stone">من هنا تتواصل مع الكابتن، من الهاتف أو من أي صفحة في حرفة. يشمل الطلب العادي والطلب الفرعي.</p>
      {deal ? (
        <DealChat jobId={deal.id} role="customer" />
      ) : (
        <div className="mt-8 rounded-3xl bg-paper px-4 py-10 text-center ring-1 ring-line">
          <p className="font-bold">لا محادثات الآن</p>
          <p className="mt-1 text-sm text-stone">بعد إرسال الطلب تفتح المحادثة هنا.</p>
          <Link to="/" className="mt-4 inline-flex h-11 items-center rounded-xl bg-copper px-5 font-semibold text-on-copper">
            اطلب خدمة
          </Link>
        </div>
      )}
      {rows.length > 1 && (
        <ul className="mt-4 grid gap-2">
          {rows.map((req) => {
            const trade = tradeById(req.tradeId);
            const sub = (req.note || "").includes("من طلب فرعي");
            return (
              <li key={req.id} className="rounded-2xl bg-paper px-3 py-3 ring-1 ring-line">
                <p className="font-bold">{req.makerName || "كابتن حرفة"}</p>
                <p className="text-sm text-stone">
                  {trade?.name ?? "حرفة"}
                  {sub ? " · طلب فرعي" : ""}
                </p>
                <p className={orderStatusOf(req) === ORDER_STATUS.IN_PROGRESS ? "work-flash mt-1 inline-block rounded-full px-2.5 py-0.5 text-xs font-bold" : "text-sm font-bold"}>{orderStatusLabel(req)}</p>
              </li>
            );
          })}
        </ul>
      )}
    </Shell>
  );
}
