import { randomUUID } from "node:crypto";
import { TRIAL_FREE } from "@/lib/app-admin";
import { WELCOME_CREDIT } from "@/lib/credit";
import {
  computeOnlinePaymentSplit,
  OWNER_COMMISSION_WITHDRAW_NOTE,
  summarizeOwnerZainCash,
  validateOwnerWithdrawal,
  type OwnerZainCashSource,
} from "@/lib/finance-ledger";
import { ZAIN_CASH_NUMBER } from "@/lib/owner-phone.server";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const schemaReady = new WeakMap<object, Promise<void>>();

export async function ensureFinanceTables(sql: Sql) {
  const { oncePerDb } = await import("@/lib/db");
  await oncePerDb(schemaReady, sql, async () => {
    await sql`
      create table if not exists customer_wallet (
        phone text primary key,
        balance integer not null default 0,
        updated_at bigint not null
      )
    `;
    await sql`
      create table if not exists customer_wallet_tx (
        id text primary key,
        phone text not null,
        amount integer not null,
        kind text not null,
        counter_phone text not null default '',
        job_id text not null default '',
        reference text not null default '',
        note text not null default '',
        created_at bigint not null
      )
    `;
    await sql`
      create index if not exists customer_wallet_tx_phone_idx on customer_wallet_tx (phone, created_at desc)
    `;
    await sql`
      create unique index if not exists customer_wallet_tx_ref_idx on customer_wallet_tx (reference) where reference <> ''
    `;
    await sql`
      create table if not exists customer_wallet_payments (
        job_id text primary key,
        customer_phone text not null,
        captain_phone text not null,
        gross_amount integer not null,
        commission integer not null,
        captain_net integer not null,
        created_at bigint not null
      )
    `;
    await sql`
      create table if not exists customer_wallet_receipts (
        id text primary key,
        phone text not null,
        amount integer not null,
        reference text not null unique,
        image text not null default '',
        status text not null default 'PENDING',
        created_at bigint not null,
        reviewed_at bigint not null default 0
      )
    `;
    await sql`
      create table if not exists owner_zaincash_ledger (
        id text primary key,
        source text not null,
        phone text not null,
        amount integer not null,
        job_id text not null default '',
        reference text not null unique,
        note text not null default '',
        created_at bigint not null
      )
    `;
    await sql`
      create index if not exists owner_zaincash_ledger_created_idx on owner_zaincash_ledger (created_at desc)
    `;
    await sql`
      create table if not exists owner_zaincash_withdrawals (
        id text primary key,
        amount integer not null,
        destination_phone text not null,
        reference text not null default '',
        note text not null default '',
        status text not null default 'COMPLETED',
        created_at bigint not null
      )
    `;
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
    await sql`
      create table if not exists wallet_charges (
        job_id text primary key,
        phone text not null,
        amount integer not null,
        created_at bigint not null
      )
    `;
  });
}

export async function recordOwnerZainCashEntry(
  sql: Sql,
  entry: {
    source: OwnerZainCashSource;
    phone: string;
    amount: number;
    jobId?: string;
    reference: string;
    note?: string;
    createdAt?: number;
  },
) {
  await ensureFinanceTables(sql);
  const amount = Math.round(Number(entry.amount) || 0);
  if (amount <= 0 || !entry.reference) return;
  const now = entry.createdAt ?? Date.now();
  const id = `ozc-${entry.reference}`.slice(0, 120);
  await sql`
    insert into owner_zaincash_ledger (id, source, phone, amount, job_id, reference, note, created_at)
    values (
      ${id},
      ${entry.source},
      ${entry.phone.replace(/\s/g, "")},
      ${amount},
      ${entry.jobId ?? ""},
      ${entry.reference},
      ${(entry.note ?? "").slice(0, 200)},
      ${now}
    )
    on conflict (reference) do nothing
  `;
}

async function ensureCustomerWalletRow(sql: Sql, phone: string) {
  await ensureFinanceTables(sql);
  const now = Date.now();
  await sql`
    insert into customer_wallet (phone, balance, updated_at)
    values (${phone}, ${0}, ${now})
    on conflict (phone) do nothing
  `;
  const rows = await sql<{ balance: number }>`select balance from customer_wallet where phone = ${phone}`;
  return Number(rows[0]?.balance ?? 0);
}

export async function creditCustomerWalletOnce(
  sql: Sql,
  phone: string,
  amount: number,
  reference: string,
  note = "شحن محفظة الزبون عبر زين كاش",
) {
  await ensureFinanceTables(sql);
  const cleanPhone = phone.replace(/\s/g, "");
  const cleanAmount = Math.round(Number(amount) || 0);
  if (!/^07\d{9}$/.test(cleanPhone) || cleanAmount <= 0) return false;
  const txRef = reference.slice(0, 100);
  const existing = await sql<{ id: string }>`
    select id from customer_wallet_tx where reference = ${txRef} limit 1
  `;
  if (existing[0]) return false;

  const now = Date.now();
  await ensureCustomerWalletRow(sql, cleanPhone);
  await sql`
    insert into customer_wallet_tx (id, phone, amount, kind, counter_phone, job_id, reference, note, created_at)
    values (${`ctx-${randomUUID().slice(0, 16)}`}, ${cleanPhone}, ${cleanAmount}, ${"TOPUP"}, ${""}, ${""}, ${txRef}, ${note.slice(0, 160)}, ${now})
  `;
  await sql`
    update customer_wallet set balance = balance + ${cleanAmount}, updated_at = ${now}
    where phone = ${cleanPhone}
  `;
  await recordOwnerZainCashEntry(sql, {
    source: "CUSTOMER_TOPUP",
    phone: cleanPhone,
    amount: cleanAmount,
    reference: `cust-topup-${txRef}`,
    note,
    createdAt: now,
  });
  return true;
}

export async function verifyCustomerActor(phoneInput: string, deviceKey: string) {
  const clean = phoneInput.replace(/\s/g, "");
  if (!/^07\d{9}$/.test(clean)) throw new Error("سجّل رقم هاتف عراقي أولاً.");
  const { accountPhone } = await import("@/lib/account-session.server");
  const sessionPhone = await accountPhone().catch(() => "");
  if (sessionPhone && sessionPhone === clean) {
    return { phone: clean };
  }
  const { openCustomer, requireActor } = await import("@/lib/access.server");
  try {
    const actor = await requireActor(deviceKey, clean);
    return { phone: actor.phone };
  } catch {
    const actor = await openCustomer(clean, deviceKey);
    return { phone: actor.phone };
  }
}

export async function readCustomerWalletServer(phoneInput: string, deviceKey: string) {
  const actor = await verifyCustomerActor(phoneInput, deviceKey);
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const balance = await ensureCustomerWalletRow(sql, actor.phone);

  const txRows = await sql<{
    id: string;
    amount: number;
    kind: string;
    counter_phone: string;
    job_id: string;
    reference: string;
    note: string;
    created_at: number;
  }>`
    select id, amount, kind, counter_phone, job_id, reference, note, created_at
    from customer_wallet_tx
    where phone = ${actor.phone}
    order by created_at desc
    limit 40
  `;

  const receiptRows = await sql<{
    id: string;
    amount: number;
    reference: string;
    status: string;
    created_at: number;
  }>`
    select id, amount, reference, status, created_at
    from customer_wallet_receipts
    where phone = ${actor.phone}
    order by created_at desc
    limit 20
  `;

  const paidRows = await sql<{
    job_id: string;
    captain_phone: string;
    gross_amount: number;
    commission: number;
    captain_net: number;
    created_at: number;
  }>`
    select job_id, captain_phone, gross_amount, commission, captain_net, created_at
    from customer_wallet_payments
    where customer_phone = ${actor.phone}
    order by created_at desc
    limit 40
  `;

  return {
    phone: actor.phone,
    balance,
    zainCashNumber: ZAIN_CASH_NUMBER,
    transactions: txRows.map((row) => ({
      id: row.id,
      amount: Number(row.amount),
      kind: row.kind,
      counterPhone: row.counter_phone,
      jobId: row.job_id,
      reference: row.reference,
      note: row.note,
      createdAt: Number(row.created_at),
    })),
    receipts: receiptRows.map((row) => ({
      id: row.id,
      amount: Number(row.amount),
      reference: row.reference,
      status: row.status,
      createdAt: Number(row.created_at),
    })),
    paidJobs: paidRows.map((row) => ({
      jobId: row.job_id,
      captainPhone: row.captain_phone,
      grossAmount: Number(row.gross_amount),
      commission: Number(row.commission),
      captainNet: Number(row.captain_net),
      createdAt: Number(row.created_at),
    })),
  };
}

export async function submitCustomerReceiptServer(input: {
  phone: string;
  amount: number;
  reference: string;
  image: string;
  deviceKey: string;
}) {
  const actor = await verifyCustomerActor(input.phone, input.deviceKey);
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await ensureFinanceTables(sql);

  const used = await sql<{ id: string }>`
    select id from customer_wallet_receipts where reference = ${input.reference}
    union all
    select id from customer_wallet_tx where reference = ${input.reference}
    union all
    select id from wallet_logs where reference = ${input.reference}
    limit 1
  `;
  if (used[0]) {
    throw new Error("رقم العملية هذا مستخدم مسبقاً.");
  }

  const waiting = await sql<{ n: number }>`
    select count(*)::int as n from customer_wallet_receipts
    where phone = ${actor.phone} and status = 'PENDING'
  `;
  if (Number(waiting[0]?.n ?? 0) >= 3) {
    throw new Error("لديك ثلاثة طلبات شحن قيد المراجعة حالياً.");
  }

  const now = Date.now();
  const id = `crec-${now}-${randomUUID().slice(0, 8)}`;
  await sql`
    insert into customer_wallet_receipts (id, phone, amount, reference, image, status, created_at, reviewed_at)
    values (${id}, ${actor.phone}, ${input.amount}, ${input.reference}, ${input.image}, ${"PENDING"}, ${now}, ${0})
  `;
  return {
    ok: true as const,
    id,
    message: "تم إرسال وصل التحويل إلى لوحة المالك. سيُضاف الرصيد إلى محفظتك فور التأكيد.",
  };
}

async function isTrialFree(sql: Sql) {
  if (!TRIAL_FREE) return false;
  const rows = await sql<{ trial_open: boolean }>`select trial_open from app_control where id = 1`;
  return rows[0]?.trial_open !== false;
}

export async function payCaptainFromCustomerWalletServer(input: {
  jobId: string;
  amount: number;
  phone: string;
  deviceKey: string;
}) {
  const actor = await verifyCustomerActor(input.phone, input.deviceKey);
  const { withTransaction } = await import("@/lib/db");

  const result = await withTransaction(async (sql) => {
    await ensureFinanceTables(sql);

    const jobRows = await sql<{
      id: string;
      phone: string;
      owner_phone: string;
      trade_id: string;
      status: string;
      stage: string;
      quote: number | null;
      payload: string;
    }>`
      select id, phone, owner_phone, trade_id, status, stage, quote, payload
      from live_jobs
      where id = ${input.jobId}
      for update
    `;
    const job = jobRows[0];
    if (!job) throw new Error("الطلب غير موجود.");
    let payloadObj: Record<string, unknown> = {};
    try {
      payloadObj = JSON.parse(job.payload) as Record<string, unknown>;
    } catch {
      payloadObj = {};
    }

    const jobCustomerPhone = String(job.owner_phone || job.phone || payloadObj.ownerPhone || payloadObj.phone || "").replace(/\s/g, "");
    if (jobCustomerPhone !== actor.phone) {
      throw new Error("لا يمكنك الدفع إلا عن طلباتك فقط.");
    }
    if (job.status === "cancelled" || job.status === "declined") {
      throw new Error("لا يمكن الدفع لطلب ملغى أو مرفوض.");
    }
    if (!["go", "arrived", "pay", "work"].includes(job.stage) && job.status !== "done") {
      throw new Error("لا يمكن الدفع أونلاين قبل تثبيت الاتفاق على الطلب.");
    }

    const captainPhone = String(payloadObj.makerId || payloadObj.makerPhone || "").replace(/\s/g, "");
    if (!/^07\d{9}$/.test(captainPhone)) {
      throw new Error("لم يتم تعيين كابتن لهذا الطلب بعد.");
    }
    if (captainPhone === actor.phone) {
      throw new Error("لا يمكن الدفع لنفس رقم الحساب.");
    }

    const agreedAmount = Math.round(Number(payloadObj.earned ?? payloadObj.quote ?? job.quote ?? 0) || 0);
    const requestedAmount = Math.round(Number(input.amount) || 0);
    if (agreedAmount >= 1000 && requestedAmount !== agreedAmount) {
      throw new Error("المبلغ المدفوع لا يطابق السعر المتفق عليه للطلب.");
    }

    const alreadyPaid = await sql<{ job_id: string }>`
      select job_id from customer_wallet_payments where job_id = ${job.id} for update
    `;
    if (alreadyPaid[0]) {
      throw new Error("تم دفع قيمة هذا الطلب أونلاين مسبقاً.");
    }

    const holdRows = await sql<{ phone: string; amount: number; status: string }>`
      select phone, amount, status from wallet_holds where job_id = ${job.id} for update
    `.catch(() => []);
    const existingHold = holdRows[0];
    const existingHeldFee = existingHold && existingHold.status === "held" ? Number(existingHold.amount) : 0;

    const feeControl = await sql<{ fee_rate: number }>`select fee_rate from app_control where id = 1`.catch(() => []);
    const feeRate = Number(feeControl[0]?.fee_rate ?? 10) || 10;
    const trialFree = await isTrialFree(sql);

    const split = computeOnlinePaymentSplit({
      amount: agreedAmount >= 1000 ? agreedAmount : requestedAmount,
      feeRate,
      existingHeldFee,
      trialFree,
    });

    const now = Date.now();
    await sql`
      insert into customer_wallet (phone, balance, updated_at)
      values (${actor.phone}, ${0}, ${now})
      on conflict (phone) do nothing
    `;
    const custRows = await sql<{ balance: number }>`
      select balance from customer_wallet where phone = ${actor.phone} for update
    `;
    const custBalance = Number(custRows[0]?.balance ?? 0);
    if (custBalance < split.grossAmount) {
      throw new Error("رصيد محفظتك الرقمية لا يكفي. اشحن محفظتك عبر زين كاش أولاً.");
    }

    await sql`
      insert into captain_wallet (phone, balance, pending, updated_at)
      values (${captainPhone}, ${WELCOME_CREDIT}, ${0}, ${now})
      on conflict (phone) do nothing
    `;
    await sql`
      select balance, pending from captain_wallet where phone = ${captainPhone} for update
    `;

    // 1) Debit customer wallet
    await sql`
      update customer_wallet
      set balance = balance - ${split.grossAmount}, updated_at = ${now}
      where phone = ${actor.phone}
    `;

    // 2) Credit captain wallet (net after commission + release any previously held pending fee)
    await sql`
      update captain_wallet
      set balance = balance + ${split.captainNet + split.releaseHeldAmount},
          pending = greatest(0, pending - ${split.releaseHeldAmount}),
          updated_at = ${now}
      where phone = ${captainPhone}
    `;

    // 3) Mark wallet_holds as settled so job completion never double-deducts commission
    if (existingHold) {
      await sql`
        update wallet_holds
        set status = ${"settled"}, commission = ${split.commission}, settled_at = ${now}
        where job_id = ${job.id}
      `;
    } else {
      await sql`
        insert into wallet_holds (job_id, phone, amount, commission, status, created_at, settled_at)
        values (${job.id}, ${captainPhone}, ${split.commission}, ${split.commission}, ${"settled"}, ${now}, ${now})
        on conflict (job_id) do update set status = ${"settled"}, commission = ${split.commission}, settled_at = ${now}
      `;
    }

    // 4) Record payment receipt & transaction logs
    await sql`
      insert into customer_wallet_payments (job_id, customer_phone, captain_phone, gross_amount, commission, captain_net, created_at)
      values (${job.id}, ${actor.phone}, ${captainPhone}, ${split.grossAmount}, ${split.commission}, ${split.captainNet}, ${now})
    `;

    const payRef = `online-pay-${job.id}`;
    await sql`
      insert into customer_wallet_tx (id, phone, amount, kind, counter_phone, job_id, reference, note, created_at)
      values (
        ${`ctx-${randomUUID().slice(0, 16)}`},
        ${actor.phone},
        ${-split.grossAmount},
        ${"PAY_CAPTAIN"},
        ${captainPhone},
        ${job.id},
        ${payRef},
        ${"دفع أونلاين للكابتن عن خدمة"},
        ${now}
      )
    `;

    await sql`
      insert into wallet_logs (id, phone, amount, kind, reference, created_at)
      values (${`ol-${job.id}`.slice(0, 80)}, ${captainPhone}, ${split.captainNet}, ${"ONLINE_PAY"}, ${payRef}, ${now})
      on conflict (reference) do nothing
    `;

    // 5) Record commission in wallet_charges & route to Owner Zain Cash Ledger
    if (split.commission > 0) {
      await sql`
        insert into wallet_charges (job_id, phone, amount, created_at)
        values (${job.id}, ${captainPhone}, ${split.commission}, ${now})
        on conflict (job_id) do update set amount = ${split.commission}
      `;
      await recordOwnerZainCashEntry(sql, {
        source: "COMMISSION",
        phone: captainPhone,
        amount: split.commission,
        jobId: job.id,
        reference: `comm-${job.id}`,
        note: `عمولة دفع أونلاين للطلب ${job.id}`,
        createdAt: now,
      });
    }

    // 6) Stamp live_jobs payload so UI immediately displays paid online state
    const nextPayload = {
      ...payloadObj,
      paidOnline: true,
      paidOnlineAmount: split.grossAmount,
      paidOnlineNet: split.captainNet,
      paidOnlineFee: split.commission,
      paidOnlineAt: now,
      feeRef: payRef,
      updatedAt: now,
    };
    await sql`
      update live_jobs
      set payload = ${JSON.stringify(nextPayload)}, updated_at = ${now}
      where id = ${job.id}
    `;

    const updatedCust = await sql<{ balance: number }>`
      select balance from customer_wallet where phone = ${actor.phone}
    `;

    return {
      ok: true as const,
      jobId: job.id,
      captainPhone,
      grossAmount: split.grossAmount,
      commission: split.commission,
      captainNet: split.captainNet,
      customerBalance: Number(updatedCust[0]?.balance ?? 0),
      paidAt: now,
    };
  });

  // Best-effort notification to the captain
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const msg = `وصلك دفع أونلاين من الزبون: أُضيف صافي ${result.captainNet.toLocaleString("en-US")} د.ع إلى محفظتك (بعد استقطاع عمولة ${result.commission.toLocaleString("en-US")} د.ع).`;
    await sql`
      insert into admin_notices (id, phone, title, body, created_at)
      values (${`opay-${result.jobId}`.slice(0, 80)}, ${result.captainPhone}, ${"تم استلام دفع أونلاين"}, ${msg}, ${result.paidAt})
      on conflict (id) do nothing
    `.catch(() => undefined);
    const { alertPhones } = await import("@/lib/push-dispatch.server");
    await alertPhones([result.captainPhone], {
      title: "تم استلام دفع أونلاين",
      body: msg,
      url: "/captain/earn",
    }).catch(() => undefined);
  } catch {
    /* إشعار اختياري لا يلغي الدفع */
  }

  return result;
}

/**
 * Backfills historical captain top-ups, revealed card orders, customer top-ups, and commissions
 * into owner_zaincash_ledger idempotently so nothing is ever lost or double-counted.
 */
async function syncHistoricalLedger(sql: Sql) {
  await ensureFinanceTables(sql);

  // 1. Captain Zain Cash gateway top-ups
  const capTopups = await sql<{ id: string; phone: string; amount: number; reference: string; created_at: number }>`
    select id, phone, amount, reference, created_at
    from wallet_logs
    where kind = 'TOPUP' and amount > 0
  `.catch(() => []);
  for (const row of capTopups) {
    await recordOwnerZainCashEntry(sql, {
      source: "CAPTAIN_TOPUP",
      phone: row.phone,
      amount: Number(row.amount),
      reference: `cap-log-${row.reference || row.id}`,
      note: "شحن محفظة كابتن عبر زين كاش",
      createdAt: Number(row.created_at) || Date.now(),
    });
  }

  // 2. Captain approved manual card orders
  const cardOrders = await sql<{ id: string; phone: string; amount: number; reference: string; created_at: number }>`
    select id, phone, amount, reference, created_at
    from card_orders
    where status = 'REVEALED' and amount > 0
  `.catch(() => []);
  for (const row of cardOrders) {
    await recordOwnerZainCashEntry(sql, {
      source: "CAPTAIN_TOPUP",
      phone: row.phone,
      amount: Number(row.amount),
      reference: `cap-card-${row.id}`,
      note: `شحن بطاقة كابتن (${row.reference})`,
      createdAt: Number(row.created_at) || Date.now(),
    });
  }

  // 3. Customer wallet top-ups
  const custTopups = await sql<{ id: string; phone: string; amount: number; reference: string; created_at: number }>`
    select id, phone, amount, reference, created_at
    from customer_wallet_tx
    where kind = 'TOPUP' and amount > 0
  `.catch(() => []);
  for (const row of custTopups) {
    await recordOwnerZainCashEntry(sql, {
      source: "CUSTOMER_TOPUP",
      phone: row.phone,
      amount: Number(row.amount),
      reference: `cust-topup-${row.reference || row.id}`,
      note: "شحن محفظة زبون عبر زين كاش",
      createdAt: Number(row.created_at) || Date.now(),
    });
  }

  // 4. All deducted commissions
  const charges = await sql<{ job_id: string; phone: string; amount: number; created_at: number }>`
    select job_id, phone, amount, created_at
    from wallet_charges
    where amount > 0
  `.catch(() => []);
  for (const row of charges) {
    await recordOwnerZainCashEntry(sql, {
      source: "COMMISSION",
      phone: row.phone,
      amount: Number(row.amount),
      jobId: row.job_id,
      reference: `comm-${row.job_id}`,
      note: `استقطاع عمولة للطلب ${row.job_id}`,
      createdAt: Number(row.created_at) || Date.now(),
    });
  }
}

export async function readOwnerZainCashTreasuryServer() {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("zaincash-treasury");
  await syncHistoricalLedger(sql);

  const ledgerRows = await sql<{
    id: string;
    source: string;
    phone: string;
    amount: number;
    job_id: string;
    reference: string;
    note: string;
    created_at: number;
  }>`
    select id, source, phone, amount, job_id, reference, note, created_at
    from owner_zaincash_ledger
    order by created_at desc
  `;

  const summary = summarizeOwnerZainCash(
    ledgerRows.map((row) => ({ source: row.source, amount: Number(row.amount) })),
  );

  const capTotals = await sql<{ total: number; holders: number }>`
    select coalesce(sum(greatest(0, balance)), 0)::bigint as total, count(*)::int as holders from captain_wallet
  `.catch(() => [{ total: 0, holders: 0 }]);

  const custTotals = await sql<{ total: number; holders: number }>`
    select coalesce(sum(greatest(0, balance)), 0)::bigint as total, count(*)::int as holders from customer_wallet
  `.catch(() => [{ total: 0, holders: 0 }]);

  const onlineTotals = await sql<{ total: number; count: number; fees: number }>`
    select coalesce(sum(gross_amount), 0)::bigint as total,
           count(*)::int as count,
           coalesce(sum(commission), 0)::bigint as fees
    from customer_wallet_payments
  `.catch(() => [{ total: 0, count: 0, fees: 0 }]);

  const withdrawals = await sql<{
    id: string;
    amount: number;
    destination_phone: string;
    reference: string;
    note: string;
    status: string;
    created_at: number;
  }>`
    select id, amount, destination_phone, reference, note, status, created_at
    from owner_zaincash_withdrawals
    order by created_at desc
    limit 30
  `;

  const customerReceipts = await sql<{
    id: string;
    phone: string;
    amount: number;
    reference: string;
    image: string;
    status: string;
    created_at: number;
  }>`
    select id, phone, amount, reference,
      case when status = 'PENDING' then image else '' end as image,
      status, created_at
    from customer_wallet_receipts
    order by case when status = 'PENDING' then 0 else 1 end, created_at desc
    limit 30
  `;

  return {
    zainCashNumber: ZAIN_CASH_NUMBER,
    summary,
    balances: {
      captainWalletsTotal: Number(capTotals[0]?.total ?? 0),
      captainWalletsCount: Number(capTotals[0]?.holders ?? 0),
      customerWalletsTotal: Number(custTotals[0]?.total ?? 0),
      customerWalletsCount: Number(custTotals[0]?.holders ?? 0),
      onlinePaymentsTotal: Number(onlineTotals[0]?.total ?? 0),
      onlinePaymentsCount: Number(onlineTotals[0]?.count ?? 0),
      onlinePaymentsCommission: Number(onlineTotals[0]?.fees ?? 0),
    },
    ledger: ledgerRows.slice(0, 60).map((row) => ({
      id: row.id,
      source: row.source,
      phone: row.phone,
      amount: Number(row.amount),
      jobId: row.job_id,
      reference: row.reference,
      note: row.note,
      createdAt: Number(row.created_at),
    })),
    withdrawals: withdrawals.map((row) => ({
      id: row.id,
      amount: Number(row.amount),
      destinationPhone: row.destination_phone,
      reference: row.reference,
      note: row.note,
      status: row.status,
      createdAt: Number(row.created_at),
    })),
    customerReceipts: customerReceipts.map((row) => ({
      id: row.id,
      phone: row.phone,
      amount: Number(row.amount),
      reference: row.reference,
      image: row.image,
      status: row.status,
      createdAt: Number(row.created_at),
    })),
  };
}

export async function approveCustomerReceiptServer(id: string) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  await requireOwner("customer-receipt");
  const { withTransaction } = await import("@/lib/db");

  const approved = await withTransaction(async (sql) => {
    await ensureFinanceTables(sql);
    const now = Date.now();
    const rows = await sql<{ id: string; phone: string; amount: number; reference: string }>`
      update customer_wallet_receipts
      set status = 'APPROVED', reviewed_at = ${now}
      where id = ${id} and status = 'PENDING'
      returning id, phone, amount, reference
    `;
    const row = rows[0];
    if (!row) throw new Error("الوصل غير موجود أو تم اعتماده مسبقاً.");
    await creditCustomerWalletOnce(
      sql,
      row.phone,
      Number(row.amount),
      `rec-${row.reference}`,
      `شحن محفظة الزبون (وصل ${row.reference})`,
    );
    return { phone: row.phone, amount: Number(row.amount), reference: row.reference, now };
  });

  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const body = `تم تأكيد شحن محفظتك الرقمية بمبلغ ${approved.amount.toLocaleString("en-US")} د.ع عبر زين كاش.`;
    await sql`
      insert into admin_notices (id, phone, title, body, created_at)
      values (${`ctop-${approved.reference}`.slice(0, 80)}, ${approved.phone}, ${"تم شحن محفظتك"}, ${body}, ${approved.now})
      on conflict (id) do nothing
    `.catch(() => undefined);
    const { alertPhones } = await import("@/lib/push-dispatch.server");
    await alertPhones([approved.phone], { title: "تم شحن محفظتك", body, url: "/wallet" }).catch(() => undefined);
  } catch {
    /* إشعار اختياري */
  }

  return { ok: true as const, ...approved };
}

export async function rejectCustomerReceiptServer(id: string) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  const sql = await requireOwner("customer-receipt");
  await ensureFinanceTables(sql);
  const now = Date.now();
  const rows = await sql<{ id: string }>`
    update customer_wallet_receipts
    set status = 'REJECTED', reviewed_at = ${now}
    where id = ${id} and status = 'PENDING'
    returning id
  `;
  if (!rows[0]) throw new Error("الوصل غير موجود أو تمت مراجعته مسبقاً.");
  return { ok: true as const };
}

export async function recordOwnerZainCashWithdrawalServer(input: {
  amount: number;
  destinationPhone: string;
  reference: string;
  note: string;
  clientKey: string;
}) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  await requireOwner("zaincash-withdraw");
  const { withTransaction } = await import("@/lib/db");

  return withTransaction(async (sql) => {
    await ensureFinanceTables(sql);
    await sql`select id from app_control where id = 1 for update`.catch(() => undefined);
    await syncHistoricalLedger(sql);

    const id = input.clientKey ? `wdk-${input.clientKey}` : `wd-${Date.now()}-${randomUUID().slice(0, 8)}`;
    const prior = await sql<{
      id: string;
      amount: number;
      destination_phone: string;
      created_at: number;
    }>`
      select id, amount, destination_phone, created_at
      from owner_zaincash_withdrawals
      where id = ${id}
      limit 1
    `;
    if (prior[0]) {
      const ledgerRows = await sql<{ source: string; amount: number }>`
        select source, amount from owner_zaincash_ledger
      `;
      const again = summarizeOwnerZainCash(ledgerRows.map((row) => ({ source: row.source, amount: Number(row.amount) })));
      return {
        ok: true as const,
        duplicate: true as const,
        id: prior[0].id,
        amount: Number(prior[0].amount),
        destinationPhone: prior[0].destination_phone,
        availableToWithdraw: again.availableToWithdraw,
        createdAt: Number(prior[0].created_at),
      };
    }

    const ledgerRows = await sql<{ source: string; amount: number }>`
      select source, amount from owner_zaincash_ledger
    `;
    const summary = summarizeOwnerZainCash(
      ledgerRows.map((row) => ({ source: row.source, amount: Number(row.amount) })),
    );

    const checked = validateOwnerWithdrawal({
      amount: input.amount,
      availableToWithdraw: summary.availableToWithdraw,
      destinationPhone: input.destinationPhone || ZAIN_CASH_NUMBER,
    });

    const now = Date.now();
    const ref = (input.reference || id).slice(0, 80);
    const note = (input.note || OWNER_COMMISSION_WITHDRAW_NOTE).slice(0, 200);

    await sql`
      insert into owner_zaincash_withdrawals (id, amount, destination_phone, reference, note, status, created_at)
      values (${id}, ${checked.amount}, ${checked.destinationPhone}, ${ref}, ${note}, ${"COMPLETED"}, ${now})
    `;

    await recordOwnerZainCashEntry(sql, {
      source: "WITHDRAWAL",
      phone: checked.destinationPhone,
      amount: checked.amount,
      reference: `withdraw-${id}`,
      note,
      createdAt: now,
    });

    return {
      ok: true as const,
      duplicate: false as const,
      id,
      amount: checked.amount,
      destinationPhone: checked.destinationPhone,
      availableToWithdraw: Math.max(0, summary.availableToWithdraw - checked.amount),
      createdAt: now,
    };
  });
}
