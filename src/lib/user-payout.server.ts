import { randomUUID } from "node:crypto";
import { MIN_USER_WITHDRAW, spendableBalance, userWithdrawDecision, userWithdrawNote, type UserPayoutMethod } from "@/lib/user-payout";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

type Request = {
  phone: string;
  wallet: string;
  method: UserPayoutMethod;
  clientKey: string;
  deviceKey: string;
  amount: number;
};

async function roleOf(sql: Sql, phone: string) {
  const rows = await sql<{ role: string }>`select role from members where phone = ${phone} limit 1`;
  return rows[0]?.role ?? "";
}

export async function withdrawOwnBalance(data: Request) {
  const { getSql, withTransaction } = await import("@/lib/db");
  const sql = await getSql();
  const role = await roleOf(sql, data.phone);
  if (role === "customer") {
    const { verifyCustomerActor } = await import("@/lib/customer-wallet.server");
    const actor = await verifyCustomerActor(data.phone, data.deviceKey);
    if (actor.phone !== data.phone) throw new Error("هذه المحفظة لصاحب الحساب فقط.");
    return withTransaction((tx) => withdrawCustomer(tx, data));
  }
  if (role !== "captain" && role !== "owner") throw new Error("سجّل دخولك أولاً");
  const { openCaptain } = await import("@/lib/access.server");
  const actor = await openCaptain(data.phone, data.deviceKey);
  if (actor.phone !== data.phone || (actor.role !== "captain" && actor.role !== "owner")) {
    throw new Error("هذه المحفظة لصاحب الحساب فقط.");
  }
  return withTransaction((tx) => withdrawCaptain(tx, data));
}

async function withdrawCustomer(sql: Sql, data: Request) {
  const { ensureFinanceTables } = await import("@/lib/customer-wallet.server");
  await ensureFinanceTables(sql);
  const id = `user-${data.clientKey}`;
  const existing = await sql<{ id: string }>`select id from customer_wallet_tx where reference = ${id} limit 1`;
  await sql`select phone from customer_wallet where phone = ${data.phone} for update`;
  const rows = await sql<{ balance: number }>`select balance from customer_wallet where phone = ${data.phone} limit 1`;
  if (!rows[0]) throw new Error("لا يوجد رصيد لهذا الحساب.");
  const spendable = spendableBalance(Number(rows[0].balance));
  if (existing[0]) return { ok: true as const, duplicate: true as const, spendable };
  const decision = userWithdrawDecision(spendable, data.amount);
  if (!decision.ok) {
    throw new Error(decision.reason === "over" ? "المبلغ أكبر من رصيدك القابل للسحب." : `الحد الأدنى للسحب ${MIN_USER_WITHDRAW} دينار.`);
  }
  const now = Date.now();
  const taken = await sql<{ balance: number }>`
    update customer_wallet
    set balance = balance - ${decision.amount}, updated_at = ${now}
    where phone = ${data.phone} and balance >= ${decision.amount}
    returning balance
  `;
  if (!taken[0]) throw new Error("المبلغ أكبر من رصيدك القابل للسحب.");
  await sql`
    insert into customer_wallet_tx (id, phone, amount, kind, counter_phone, job_id, reference, note, created_at)
    values (
      ${`ctx-${randomUUID().slice(0, 16)}`},
      ${data.phone},
      ${-decision.amount},
      ${"WITHDRAW"},
      ${data.wallet},
      ${""},
      ${id},
      ${userWithdrawNote(data.method)},
      ${now}
    )
  `;
  return { ok: true as const, duplicate: false as const, spendable: spendableBalance(Number(taken[0].balance)) };
}

async function withdrawCaptain(sql: Sql, data: Request) {
  await sql`
    create table if not exists wallet_logs (
      id text primary key,
      phone text not null,
      amount integer not null,
      kind text not null,
      reference text not null unique,
      created_at bigint not null
    )
  `;
  await sql`alter table wallet_logs add column if not exists note text not null default ''`;
  await sql`alter table wallet_logs add column if not exists wallet text not null default ''`;
  const id = `user-${data.clientKey}`;
  const existing = await sql<{ id: string }>`select id from wallet_logs where id = ${id} limit 1`;
  await sql`select phone from captain_wallet where phone = ${data.phone} for update`;
  const rows = await sql<{ balance: number; pending: number }>`
    select balance, pending from captain_wallet where phone = ${data.phone} limit 1
  `;
  if (!rows[0]) throw new Error("لا يوجد رصيد لهذا الحساب.");
  const spendable = spendableBalance(Number(rows[0].balance), Number(rows[0].pending));
  if (existing[0]) return { ok: true as const, duplicate: true as const, spendable };
  const decision = userWithdrawDecision(spendable, data.amount);
  if (!decision.ok) {
    throw new Error(decision.reason === "over" ? "المبلغ أكبر من رصيدك القابل للسحب." : `الحد الأدنى للسحب ${MIN_USER_WITHDRAW} دينار.`);
  }
  const now = Date.now();
  const taken = await sql<{ balance: number }>`
    update captain_wallet
    set balance = balance - ${decision.amount}, updated_at = ${now}
    where phone = ${data.phone} and balance - pending >= ${decision.amount}
    returning balance
  `;
  if (!taken[0]) throw new Error("المبلغ أكبر من رصيدك القابل للسحب.");
  await sql`
    insert into wallet_logs (id, phone, amount, kind, reference, created_at, note, wallet)
    values (${id}, ${data.phone}, ${decision.amount}, ${"USER_WITHDRAW"}, ${id}, ${now}, ${userWithdrawNote(data.method)}, ${data.wallet})
  `;
  return { ok: true as const, duplicate: false as const, spendable: spendableBalance(Number(taken[0].balance), Number(rows[0].pending)) };
}
