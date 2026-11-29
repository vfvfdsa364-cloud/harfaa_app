import { useState } from "react";
import { TRADES } from "@/data/catalog";
import { assignMemberRole } from "@/lib/control";

type Person = { phone: string; name: string; role: string; trade: string };

const POWERS = [
  { role: "زبون", items: ["يطلب الخدمة ويحدد الوجهة", "يكفيه اسم أو كنية", "لا يرى مستمسكات الكابتن", "لا يفتح لوحة الفريق"] },
  { role: "كابتن", items: ["يستقبل الطلب بعد تحديد الحرفة", "اسمه الكامل وعمره وعنوانه للفريق", "مستمسكاته لا تُعرض قبل الموافقة", "لا يفتح لوحة الفريق"] },
  { role: "فريق حرفة", items: ["يوافق أو يرفض كل استمارة وملف وتعديل", "يغيّر صفة الرقم بين زبون وكابتن", "يؤمّن الحساب أو يحظره", "يشغّل التطبيق أو يطفئه"] },
];

export function RoleDesk({ members, onDone }: { members: Person[]; onDone: (text: string, bad?: boolean) => void }) {
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<"customer" | "captain">("captain");
  const [tradeId, setTradeId] = useState(TRADES[0]?.id ?? "");
  const [busy, setBusy] = useState(false);

  function pick(person: Person) {
    setPhone(person.phone.replace(/\s/g, ""));
    setRole(person.role === "كابتن" ? "customer" : "captain");
    if (person.trade) {
      const found = TRADES.find((item) => item.id === person.trade || item.name === person.trade);
      if (found) setTradeId(found.id);
    }
  }

  return (
    <section className="rounded-[1.75rem] bg-paper p-4 text-ink ring-1 ring-line">
      <p className="text-[11px] font-bold text-[#7a5c0a]">صلاحيات</p>
      <h2 className="text-base font-bold">إدارة الأدوار</h2>
      <p className="mt-1 text-xs leading-5 text-stone">الصفة مربوطة برقم الهاتف. تغييرها من هنا قرار بشري، ويصل إشعار لصاحب الرقم. التحويل إلى كابتن يلزم حرفة.</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        {POWERS.map((card) => (
          <article key={card.role} className="rounded-2xl bg-sand/40 px-3 py-3">
            <p className="text-sm font-bold">{card.role}</p>
            <ul className="mt-1 grid gap-1 text-xs leading-5 text-stone">
              {card.items.map((item) => <li key={item}>{item}</li>)}
            </ul>
          </article>
        ))}
      </div>
      <form
        className="mt-3 grid gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          void assignMemberRole({ data: { phone, role, tradeId: role === "captain" ? tradeId : "" } })
            .then(() => onDone(role === "captain" ? "صارت الصفة كابتن" : "صارت الصفة زبون"))
            .catch((reason) => onDone(reason instanceof Error ? reason.message : "تعذر تغيير الصفة", true))
            .finally(() => setBusy(false));
        }}
      >
        <label className="grid gap-1 text-sm font-medium">
          رقم الهاتف
          <input value={phone} inputMode="tel" onChange={(event) => setPhone(event.target.value)} placeholder="07xxxxxxxxx" className="h-12 rounded-xl bg-white px-3 font-normal outline-none ring-1 ring-line" />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setRole("customer")} className={role === "customer" ? "h-11 rounded-xl bg-[#1a4f86] text-sm font-bold text-white" : "h-11 rounded-xl bg-white text-sm font-bold ring-1 ring-line"}>زبون</button>
          <button type="button" onClick={() => setRole("captain")} className={role === "captain" ? "h-11 rounded-xl bg-[#146c36] text-sm font-bold text-white" : "h-11 rounded-xl bg-white text-sm font-bold ring-1 ring-line"}>كابتن</button>
        </div>
        {role === "captain" && (
          <label className="grid gap-1 text-sm font-medium">
            الحرفة
            <select value={tradeId} onChange={(event) => setTradeId(event.target.value)} className="h-12 rounded-xl bg-white px-3 font-normal">
              {TRADES.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
        )}
        <button type="submit" disabled={busy} className="h-12 rounded-xl bg-[#10233d] text-sm font-bold text-white disabled:opacity-50">{busy ? "جارٍ الحفظ…" : "تغيير الصفة"}</button>
      </form>
      <ul className="mt-3 grid max-h-64 gap-1 overflow-auto">
        {members.slice(0, 30).map((person) => (
          <li key={person.phone}>
            <button type="button" onClick={() => pick(person)} className="flex w-full items-center justify-between gap-2 rounded-xl bg-sand/30 px-3 py-2 text-start text-sm">
              <span className="font-bold">{person.name}</span>
              <span className="text-xs text-stone">{person.role} · <span dir="ltr">{person.phone}</span></span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
