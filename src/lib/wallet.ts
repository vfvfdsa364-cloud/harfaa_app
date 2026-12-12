import { createServerFn } from "@tanstack/react-start";
import { VOUCHER_AMOUNTS, WELCOME_CREDIT, cashCommission } from "@/lib/credit";
import { TRIAL_FREE } from "@/lib/app-admin";
import { FREE_GUEST_VISITS, isBookingTrade } from "@/lib/visit";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

function hashCode(code: string, digest: (value: string) => string) {
  return digest(`hirfa-voucher:${code}`);
}

async function codes() {
  const { createHash, randomBytes } = await import("node:crypto");
  return {
    make() {
      const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      const bytes = randomBytes(8);
      let raw = "";
      for (const bite of bytes) raw += alphabet[bite % alphabet.length];
      return `HRF-${raw.slice(0, 4)}-${raw.slice(4)}`;
    },
    hash(code: string) {
      return hashCode(code, (value) => createHash("sha256").update(value).digest("hex"));
    },
  };
}

async function trialOpen(sql: Sql) {
  if (!TRIAL_FREE) return false;
  const rows = await sql<{ trial_open: boolean }>`select trial_open from app_control where id = 1`;
  return rows[0]?.trial_open !== false;
}

async function ensureWallet(sql: Sql, phone: string) {
  const now = Date.now();
  await sql`
    insert into captain_wallet (phone, balance, updated_at)
    values (${phone}, ${WELCOME_CREDIT}, ${now})
    on conflict (phone) do nothing
  `;
  const rows = await sql<{ balance: number }>`select balance from captain_wallet where phone = ${phone}`;
  return Number(rows[0]?.balance ?? 0);
}

async function waiveGuestVisit(sql: Sql, phone: string, tradeId: string, jobId: string) {
  if (!isBookingTrade(tradeId)) return false;
  await sql`
    create table if not exists guest_visits (
      phone text primary key,
      used integer not null default 0
    )
  `;
  await sql`
    create table if not exists guest_visit_jobs (
      job_id text primary key,
      phone text not null
    )
  `;
  const seen = await sql<{ job_id: string }>`select job_id from guest_visit_jobs where job_id = ${jobId}`;
  if (seen[0]) return true;
  const rows = await sql<{ used: number }>`select used from guest_visits where phone = ${phone}`;
  if (Number(rows[0]?.used ?? 0) >= FREE_GUEST_VISITS) return false;
  const marked = await sql<{ job_id: string }>`
    insert into guest_visit_jobs (job_id, phone)
    values (${jobId}, ${phone})
    on conflict (job_id) do nothing
    returning job_id
  `;
  if (!marked[0]) return true;
  await sql`
    insert into guest_visits (phone, used)
    values (${phone}, 1)
    on conflict (phone) do update set used = guest_visits.used + 1
  `;
  return true;
}

async function walletRow(sql: Sql, phone: string) {
  await ensureWallet(sql, phone);
  const rows = await sql<{ balance: number; pending: number }>`
    select balance, pending from captain_wallet where phone = ${phone} for update
  `;
  return { balance: Number(rows[0]?.balance ?? 0), pending: Number(rows[0]?.pending ?? 0) };
}

async function captainConfirmedJob(sql: Sql, jobId: string, phone: string) {
  const clean = phone.replace(/\s/g, "");
  if (!jobId || !/^07\d{9}$/.test(clean)) return false;
  const accepted = await sql<{ id: string }>`
    select id from live_jobs where id = ${jobId} and accepted_captain = ${clean} limit 1
  `.catch(() => []);
  if (accepted[0]) return true;
  const offers = await sql<{ id: string }>`
    select id from match_offers
    where order_id = ${jobId} and captain_id = ${clean} and status in ('accepted', 'confirmed')
    limit 1
  `.catch(() => []);
  if (offers[0]) return true;
  const state = await sql<{ order_id: string }>`
    select order_id from match_state
    where order_id = ${jobId} and captain_id = ${clean} and status in ('matched', 'accepted')
    limit 1
  `.catch(() => []);
  if (state[0]) return true;
  const live = await sql<{ status: string; payload: string }>`
    select status, payload from live_jobs where id = ${jobId} limit 1
  `.catch(() => []);
  const row = live[0];
  if (!row) return false;
  if (row.status === "accepted" || row.status === "matched" || row.status === "arrived" || row.status === "working") {
    try {
      const parsed = JSON.parse(row.payload) as { makerId?: string | null };
      if (String(parsed.makerId ?? "").replace(/\s/g, "") === clean) return true;
    } catch {
      /* ignore malformed payload */
    }
  }
  return false;
}

async function holdQuote(sql: Sql, job: { id: string; phone: string; quote: number }, verifiedPhone = "") {
  const phone = job.phone.replace(/\s/g, "");
  const quote = Math.max(0, Math.round(job.quote));
  const priced = Math.min(quote, 250_000);
  const fee = cashCommission(priced);
  if (!/^07\d{9}$/.test(phone) || fee <= 0) return null;
  const held = await sql<{ status: string }>`select status from wallet_holds where job_id = ${job.id} for update`;
  if (held[0]) return null;
  verifiedPhone = verifiedPhone.replace(/\s/g, "");
  const { ZAIN_CASH_NUMBER } = await import("@/lib/owner-phone.server");
  if (phone === ZAIN_CASH_NUMBER && verifiedPhone !== phone) {
    const { accountPhone } = await import("@/lib/account-session.server");
    const own = await accountPhone().catch(() => "");
    if (own !== phone && !(await captainConfirmedJob(sql, job.id, phone))) {
      throw new Error("محفظة حرفة مقفلة على هاتفها.");
    }
  }
  const wallet = await walletRow(sql, phone);
  if (wallet.balance < fee) throw new Error("رصيد حرفة لا يكفي. اشحن رصيدك حتى تبدأ العمل.");
  const hold = fee;
  const now = Date.now();
  await sql`
    update captain_wallet
    set balance = balance - ${hold}, pending = pending + ${hold}, updated_at = ${now}
    where phone = ${phone}
  `;
  await sql`
    insert into wallet_holds (job_id, phone, amount, commission, status, created_at)
    values (${job.id}, ${phone}, ${hold}, ${hold}, ${"held"}, ${now})
  `;
  return walletRow(sql, phone);
}

export async function reserveJobFee(sql: Sql, job: { id: string; phone: string; quote: number }, verifiedPhone = "") {
  if (await trialOpen(sql)) return null;
  return holdQuote(sql, job, verifiedPhone);
}

async function settleHold(sql: Sql, job: { id: string; phone: string; tradeId: string; quote: number }) {
  const phone = job.phone.replace(/\s/g, "");
  const rows = await sql<{ phone: string; amount: number; status: string; commission: number }>`
    select phone, amount, status, commission from wallet_holds where job_id = ${job.id} for update
  `;
  const hold = rows[0];
  if (!hold || hold.status !== "held") {
    if (!hold) return null;
    const wallet = await walletRow(sql, hold.phone);
    return { ...wallet, commission: Number(hold.commission ?? 0) };
  }
  const holdPhone = String(hold.phone ?? "").replace(/\s/g, "");
  if (/^07\d{9}$/.test(phone) && holdPhone && phone !== holdPhone) {
    throw new Error("لا تملك هذا الطلب.");
  }
  const owner = holdPhone || phone;
  const waived = await waiveGuestVisit(sql, owner, job.tradeId, job.id);
  const amount = Number(hold.amount);
  const marked = Number(hold.commission ?? 0);
  const feeHold = marked > 0 && marked === amount;
  const commission = waived ? 0 : feeHold ? amount : cashCommission(amount);
  const net = waived ? amount : Math.max(0, amount - commission);
  const now = Date.now();
  await walletRow(sql, owner);
  await sql`
    update captain_wallet
    set pending = pending - ${amount}, balance = balance + ${net}, updated_at = ${now}
    where phone = ${owner}
  `;
  await sql`
    update wallet_holds
    set status = ${"settled"}, commission = ${commission}, settled_at = ${now}
    where job_id = ${job.id}
  `;
  if (commission > 0) {
    await sql`
      insert into wallet_charges (job_id, phone, amount, created_at)
      values (${job.id}, ${owner}, ${commission}, ${now})
      on conflict (job_id) do update set amount = ${commission}
    `;
    const { recordOwnerZainCashEntry } = await import("@/lib/customer-wallet.server");
    await recordOwnerZainCashEntry(sql, {
      source: "COMMISSION",
      phone: owner,
      amount: commission,
      jobId: job.id,
      reference: `comm-${job.id}`,
      note: `استقطاع عمولة للطلب ${job.id}`,
      createdAt: now,
    }).catch(() => undefined);
  }
  return { ...(await walletRow(sql, owner)), commission };
}

async function releaseHold(sql: Sql, jobId: string) {
  const rows = await sql<{ phone: string; amount: number; status: string }>`
    select phone, amount, status from wallet_holds where job_id = ${jobId} for update
  `;
  const hold = rows[0];
  if (!hold || hold.status !== "held") return null;
  const amount = Number(hold.amount);
  const now = Date.now();
  await sql`
    update captain_wallet
    set balance = balance + ${amount}, pending = pending - ${amount}, updated_at = ${now}
    where phone = ${hold.phone}
  `;
  await sql`update wallet_holds set status = ${"released"}, settled_at = ${now} where job_id = ${jobId}`;
  return walletRow(sql, hold.phone);
}

export async function chargeJob(
  sql: Sql,
  job: { id: string; phone: string; tradeId: string; quote: number; stage: string; status?: string },
  prevStage: string,
  prevStatus = "",
  verifiedPhone = "",
) {
  if (await trialOpen(sql)) return;
  if (job.status === "cancelled" && prevStatus !== "cancelled") {
    await releaseHold(sql, job.id);
    return;
  }
  if (job.status === "done" && prevStatus !== "done") {
    await settleHold(sql, job);
    return;
  }
  if (job.stage === "work" && prevStage !== "work") await holdQuote(sql, job, verifiedPhone);
}

async function ownWallet(phone: string, deviceKey: string) {
  const clean = phone.replace(/\s/g, "");
  if (!/^07\d{9}$/.test(clean)) throw new Error("رقم الكابتن غير صالح");
  const { readActor, openCaptain } = await import("@/lib/access.server");
  const session = await readActor().catch(() => null);
  if (session && session.phone === clean && (session.role === "captain" || session.role === "owner")) {
    return session;
  }
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(deviceKey)) throw new Error("تعذر تثبيت هذا الجهاز.");
  const actor = await openCaptain(clean, deviceKey);
  if (actor.phone !== clean || (actor.role !== "captain" && actor.role !== "owner")) {
    throw new Error("هذه المحفظة للكابتن فقط.");
  }
  return actor;
}

function deviceOf(input: unknown) {
  const key = String((input as { deviceKey?: string } | null)?.deviceKey ?? "");
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(key)) throw new Error("تعذر تثبيت هذا الجهاز.");
  return key;
}

function optionalDeviceOf(input: unknown) {
  const key = String((input as { deviceKey?: string } | null)?.deviceKey ?? "");
  return /^[A-Za-z0-9_-]{43,128}$/.test(key) ? key : "";
}

export const readWallet = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const phone = String((input as { phone?: string } | null)?.phone ?? "").replace(/\s/g, "");
    if (!/^07\d{9}$/.test(phone)) throw new Error("رقم الكابتن غير صالح");
    return { phone, deviceKey: deviceOf(input) };
  })
  .handler(async ({ data }) => {
    await ownWallet(data.phone, data.deviceKey);
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const open = await trialOpen(sql);
    if (open) return { trialOpen: true, balance: 0 };
    return { trialOpen: false, balance: await ensureWallet(sql, data.phone) };
  });

export const redeemVoucher = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; code?: string };
    const phone = String(row.phone ?? "").replace(/\s/g, "");
    const code = String(row.code ?? "").toUpperCase().replace(/[^A-Z0-9-]/g, "");
    if (!/^07\d{9}$/.test(phone)) throw new Error("رقم الكابتن غير صالح");
    if (!/^HRF-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) throw new Error("رمز البطاقة غير صحيح");
    return { phone, code, deviceKey: deviceOf(input) };
  })
  .handler(async ({ data }) => {
    await ownWallet(data.phone, data.deviceKey);
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    if (await trialOpen(sql)) throw new Error("التجربة ما زالت مجانية.");
    const { hash } = await codes();
    const hashValue = hash(data.code);
    const now = Date.now();
    const rows = await sql<{ amount: number }>`
      update credit_vouchers
      set used_by = ${data.phone}, used_at = ${now}
      where code_hash = ${hashValue} and used_by = ''
      returning amount
    `;
    if (!rows[0]) throw new Error("البطاقة مستخدمة أو غير صحيحة.");
    await ensureWallet(sql, data.phone);
    await sql`update captain_wallet set balance = balance + ${rows[0].amount}, updated_at = ${now} where phone = ${data.phone}`;
    const left = await sql<{ balance: number }>`select balance from captain_wallet where phone = ${data.phone}`;
    return { balance: Number(left[0]?.balance ?? 0), added: Number(rows[0].amount) };
  });

export const settleCash = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { id?: string; phone?: string; amount?: number };
    const phone = String(row.phone ?? "").replace(/\s/g, "");
    const id = String(row.id ?? "").slice(0, 80);
    if (!/^07\d{9}$/.test(phone) || id.length < 4) throw new Error("تعذر خصم العمولة");
    return { id, phone, amount: Math.max(0, Math.round(Number(row.amount) || 0)), deviceKey: deviceOf(input) };
  })
  .handler(async ({ data }) => {
    const { withTransaction } = await import("@/lib/db");
    return withTransaction(async (sql) => {
      await ownWallet(data.phone, data.deviceKey);
      if (await trialOpen(sql)) return { commission: 0, balance: 0, pending: 0 };
      const job = await sql<{ trade_id: string; quote: number; status: string; payload: string; accepted_captain?: string }>`
        select trade_id, quote, status, payload, accepted_captain from live_jobs where id = ${data.id} limit 1
      `.catch(() =>
        sql<{ trade_id: string; quote: number; status: string; payload: string }>`
          select trade_id, quote, status, payload from live_jobs where id = ${data.id} limit 1
        `,
      );
      const row = job[0];
      if (!row) throw new Error("الطلب غير موجود.");
      let makerId = String((row as { accepted_captain?: string }).accepted_captain ?? "").replace(/\s/g, "");
      if (!makerId && row.payload) {
        try {
          makerId = String((JSON.parse(row.payload) as { makerId?: string }).makerId ?? "").replace(/\s/g, "");
        } catch {
          makerId = "";
        }
      }
      if (makerId && makerId !== data.phone) throw new Error("لا تملك هذا الطلب.");
      if (!makerId) throw new Error("لا تملك هذا الطلب.");
      if (row.status !== "done") throw new Error("الطلب لم يكتمل بعد.");
      const moved = await settleHold(sql, {
        id: data.id,
        phone: data.phone,
        tradeId: row.trade_id ?? "",
        quote: Number(row.quote ?? data.amount),
      });
      return { commission: moved?.commission ?? 0, balance: moved?.balance ?? 0, pending: moved?.pending ?? 0 };
    });
  });

export const topUpZain = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; amount?: number; reference?: string };
    const phone = String(row.phone ?? "").replace(/\s/g, "");
    const reference = String(row.reference ?? "").replace(/\s/g, "").slice(0, 40);
    const amount = Math.round(Number(row.amount) || 0);
    if (!/^07\d{9}$/.test(phone)) throw new Error("رقم الكابتن غير صالح");
    if (!/^[A-Za-z0-9-]{6,40}$/.test(reference)) throw new Error("رقم عملية زين كاش غير صالح");
    if (amount < 1000 || amount > 500000) throw new Error("المبلغ بين 1000 و 500000 دينار");
    return { phone, amount, reference };
  })
  .handler(async () => {
    throw new Error("الشحن يتم من محفظة الكابتن عبر زين كاش بعد تأكيد البوابة.");
  });

function receiptImage(raw: string) {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(raw);
  if (!match) throw new Error("يُسمح بالصور فقط");
  const bytes = Math.floor((match[2].length * 3) / 4);
  if (bytes <= 0 || bytes >= 5 * 1024 * 1024) throw new Error("حجم الصورة أكبر من ٥ ميغابايت");
  return raw;
}

export const requestTopUp = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; reference?: string; image?: string };
    const phone = String(row.phone ?? "").replace(/\s/g, "");
    const reference = String(row.reference ?? "").replace(/\s/g, "").slice(0, 40);
    if (!/^07\d{9}$/.test(phone)) throw new Error("رقم الكابتن غير صالح");
    if (!/^[A-Za-z0-9-]{6,40}$/.test(reference)) throw new Error("رقم العملية غير صالح");
    return { phone, reference, image: receiptImage(String(row.image ?? "")), deviceKey: deviceOf(input) };
  })
  .handler(async ({ data }) => {
    await ownWallet(data.phone, data.deviceKey);
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await sql`
      create table if not exists wallet_receipts (
        id text primary key,
        phone text not null,
        reference text not null unique,
        image text not null,
        status text not null default 'PENDING',
        created_at bigint not null
      )
    `;
    await sql`alter table wallet_receipts add column if not exists status text not null default 'PENDING'`;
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
    const used = await sql<{ id: string }>`
      select id from wallet_receipts where reference = ${data.reference}
      union all
      select id from wallet_logs where reference = ${data.reference}
      limit 1
    `;
    if (used[0]) throw new Error("رقم العملية هذا مستخدم مسبقاً، يرجى التوقف عن المحاولات غير المصرحة.");
    const now = Date.now();
    try {
      await sql`
        insert into wallet_receipts (id, phone, reference, image, status, created_at)
        values (${`req-${data.reference}`}, ${data.phone}, ${data.reference}, ${data.image}, ${"PENDING"}, ${now})
      `;
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
      if (code === "23505") throw new Error("رقم العملية هذا مستخدم مسبقاً، يرجى التوقف عن المحاولات غير المصرحة.");
      throw error;
    }
    return { success: true as const, message: "تم إرسال طلب الشحن بنجاح، سيتم تدقيق الوصل وتفعيل الرصيد." };
  });

export const listOwnReceipts = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const phone = String((input as { phone?: string } | null)?.phone ?? "").replace(/\s/g, "");
    if (!/^07\d{9}$/.test(phone)) throw new Error("رقم الكابتن غير صالح");
    return { phone, deviceKey: optionalDeviceOf(input) };
  })
  .handler(async ({ data }) => {
    await ownWallet(data.phone, data.deviceKey);
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const rows = await sql<{ id: string; reference: string; image: string; created_at: number }>`
      select id, reference, image, created_at from wallet_receipts where phone = ${data.phone} order by created_at desc limit 20
    `;
    return rows.map((row) => ({ id: row.id, reference: row.reference, image: row.image, createdAt: Number(row.created_at) }));
  });

export const listReceipts = createServerFn({ method: "POST" })
  .validator(() => ({}))
  .handler(async () => {
    const { requireOwner } = await import("@/lib/owner-guard.server");
    const sql = await requireOwner("receipts");
    await sql`
      create table if not exists wallet_receipts (
        id text primary key,
        phone text not null,
        reference text not null unique,
        image text not null,
        status text not null default 'PENDING',
        created_at bigint not null
      )
    `;
    await sql`alter table wallet_receipts add column if not exists status text not null default 'PENDING'`;
    const rows = await sql<{ id: string; phone: string; reference: string; image: string; status: string; created_at: number }>`
      select id, phone, reference,
        case when status = 'PENDING' then image else '' end as image,
        status, created_at
      from wallet_receipts
      order by created_at desc
      limit 30
    `;
    return rows.map((row) => ({
      id: row.id,
      phone: row.phone,
      reference: row.reference,
      image: row.image,
      status: row.status || "PENDING",
      createdAt: Number(row.created_at),
    }));
  });

export const holdCredit = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { id?: string; phone?: string; tradeId?: string; quote?: number };
    const phone = String(row.phone ?? "").replace(/\s/g, "");
    const id = String(row.id ?? "").slice(0, 80);
    if (!/^07\d{9}$/.test(phone) || id.length < 4) throw new Error("تعذر فحص الرصيد");
    return { id, phone, tradeId: String(row.tradeId ?? "").slice(0, 40), quote: Math.max(0, Math.round(Number(row.quote) || 0)), deviceKey: deviceOf(input) };
  })
  .handler(async ({ data }) => {
    const actor = await ownWallet(data.phone, data.deviceKey);
    const { withTransaction, getSql } = await import("@/lib/db");
    const probe = await getSql();
    const open = await trialOpen(probe);
    if (open) {
      const rows = await probe<{ balance: number; pending: number }>`select balance, pending from captain_wallet where phone = ${actor.phone}`;
      return { trial: true, held: true, balance: Number(rows[0]?.balance ?? 0), pending: Number(rows[0]?.pending ?? 0) };
    }
    return withTransaction(async (sql) => {
      const existing = await sql<{ accepted_captain?: string; payload: string }>`
        select accepted_captain, payload from live_jobs where id = ${data.id} limit 1
      `.catch(() => []);
      if (existing[0]) {
        let assigned = String(existing[0].accepted_captain ?? "").replace(/\s/g, "");
        if (!assigned && existing[0].payload) {
          try {
            assigned = String((JSON.parse(existing[0].payload) as { makerId?: string }).makerId ?? "").replace(/\s/g, "");
          } catch {
            assigned = "";
          }
        }
        if (assigned && assigned !== actor.phone && actor.role !== "owner") {
          throw new Error("لا تملك هذا الطلب.");
        }
      }
      await chargeJob(sql, { ...data, phone: actor.phone, stage: "work", status: "accepted" }, "", "", actor.phone);
      const rows = await sql<{ balance: number; pending: number }>`select balance, pending from captain_wallet where phone = ${actor.phone}`;
      return { trial: false, held: true, balance: Number(rows[0]?.balance ?? 0), pending: Number(rows[0]?.pending ?? 0) };
    });
  });

export const orderCard = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; amount?: number; reference?: string; image?: string };
    const phone = String(row.phone ?? "").replace(/\s/g, "");
    const reference = String(row.reference ?? "").replace(/\s/g, "").slice(0, 40);
    const amount = Math.round(Number(row.amount) || 0);
    if (!/^07\d{9}$/.test(phone)) throw new Error("رقم الكابتن غير صالح");
    if (!VOUCHER_AMOUNTS.includes(amount as (typeof VOUCHER_AMOUNTS)[number])) throw new Error("الفئة غير معتمدة");
    if (reference && !/^[A-Za-z0-9-]{6,40}$/.test(reference)) throw new Error("رقم العملية غير صالح");
    return { phone, amount, reference, image: receiptImage(String(row.image ?? "")), deviceKey: optionalDeviceOf(input) };
  })
  .handler(async ({ data }) => {
    const actor = await ownWallet(data.phone, data.deviceKey);
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    if (await trialOpen(sql)) throw new Error("التجربة ما زالت مجانية.");
    await ensureCardOrders(sql);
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
    const now = Date.now();
    const reference = data.reference || `auto-${actor.phone}-${now}`;
    const used = await sql<{ id: string }>`
      select id from card_orders where reference = ${reference}
      union all
      select id from wallet_logs where reference = ${reference}
      limit 1
    `;
    if (used[0]) throw new Error("رقم العملية هذا مستخدم مسبقاً.");
    const waiting = await sql<{ n: number }>`
      select count(*)::int as n from card_orders where phone = ${actor.phone} and status = 'PENDING'
    `;
    if (Number(waiting[0]?.n ?? 0) >= 3) throw new Error("عندك ثلاثة طلبات بانتظار التأكيد.");
    const id = `card-${now}-${reference}`.slice(0, 80);
    await sql`
      insert into card_orders (id, phone, amount, reference, image, status, code, code_hash, created_at)
      values (${id}, ${actor.phone}, ${data.amount}, ${reference}, ${data.image}, ${"PENDING"}, ${""}, ${""}, ${now})
    `;
    return { id, message: "تم. رصيدك يزيد وحده بعد تأكيد التحويل." };
  });

export const myCardOrders = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const phone = String((input as { phone?: string } | null)?.phone ?? "").replace(/\s/g, "");
    if (!/^07\d{9}$/.test(phone)) throw new Error("رقم الكابتن غير صالح");
    return { phone, deviceKey: optionalDeviceOf(input) };
  })
  .handler(async ({ data }) => {
    const actor = await ownWallet(data.phone, data.deviceKey);
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await ensureCardOrders(sql);
    const rows = await sql<{ id: string; amount: number; reference: string; status: string; code: string; code_hash: string; created_at: number }>`
      select id, amount, reference, status, code, code_hash, created_at
      from card_orders where phone = ${actor.phone}
      order by created_at desc limit 12
    `;
    const hashes = rows.map((row) => row.code_hash).filter(Boolean);
    const used = new Set<string>();
    for (const hash of hashes) {
      const spent = await sql<{ code_hash: string }>`
        select code_hash from credit_vouchers where code_hash = ${hash} and used_by <> '' limit 1
      `;
      if (spent[0]) used.add(spent[0].code_hash);
    }
    return rows.map((row) => ({
      id: row.id,
      amount: Number(row.amount),
      reference: row.reference,
      status: row.status,
      code: row.status === "REVEALED" ? row.code : "",
      used: used.has(row.code_hash),
      createdAt: Number(row.created_at),
    }));
  });

export const listCardOrders = createServerFn({ method: "POST" })
  .validator(() => ({}))
  .handler(async () => {
    const { requireOwner } = await import("@/lib/owner-guard.server");
    const sql = await requireOwner("card-orders");
    await ensureCardOrders(sql);
    const rows = await sql<{ id: string; phone: string; amount: number; reference: string; image: string; status: string; code: string; created_at: number }>`
      select id, phone, amount, reference, image, status, code, created_at
      from card_orders order by created_at desc limit 30
    `;
    return rows.map((row) => ({
      id: row.id,
      phone: row.phone,
      amount: Number(row.amount),
      reference: row.reference,
      image: row.image,
      status: row.status,
      code: row.code,
      createdAt: Number(row.created_at),
    }));
  });

export const revealCard = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const id = String((input as { id?: string } | null)?.id ?? "").slice(0, 80);
    if (id.length < 4) throw new Error("الطلب غير موجود");
    return { id };
  })
  .handler(async ({ data }) => {
    const { requireOwner } = await import("@/lib/owner-guard.server");
    const sql = await requireOwner("reveal-card");
    await ensureCardOrders(sql);
    const now = Date.now();
    const tool = await codes();
    const code = tool.make();
    const hash = tool.hash(code);
    const taken = await sql<{ amount: number; phone: string }>`
      update card_orders
      set status = 'REVEALED', code = ${code}, code_hash = ${hash}
      where id = ${data.id} and status = 'PENDING'
      returning amount, phone
    `;
    if (!taken[0]) throw new Error("هذا الطلب مؤكد من قبل أو غير موجود");
    await sql`
      create table if not exists credit_vouchers (
        code_hash text primary key,
        amount integer not null,
        created_at bigint not null,
        used_by text not null default '',
        used_at bigint not null default 0
      )
    `;
    await sql`
      insert into credit_vouchers (code_hash, amount, created_at, used_by, used_at)
      values (${hash}, ${taken[0].amount}, ${now}, ${taken[0].phone}, ${now})
    `;
    await ensureWallet(sql, taken[0].phone);
    await sql`update captain_wallet set balance = balance + ${taken[0].amount}, updated_at = ${now} where phone = ${taken[0].phone}`;
    const { recordOwnerZainCashEntry } = await import("@/lib/customer-wallet.server");
    await recordOwnerZainCashEntry(sql, {
      source: "CAPTAIN_TOPUP",
      phone: taken[0].phone,
      amount: Number(taken[0].amount),
      reference: `cap-card-${data.id}`,
      note: "شحن بطاقة كابتن عبر زين كاش",
      createdAt: now,
    }).catch(() => undefined);
    return { code, amount: Number(taken[0].amount), phone: taken[0].phone };
  });

async function ensureCardOrders(sql: Sql) {
  await sql`
    create table if not exists card_orders (
      id text primary key,
      phone text not null,
      amount integer not null,
      reference text not null unique,
      image text not null,
      status text not null default 'PENDING',
      code text not null default '',
      code_hash text not null default '',
      created_at bigint not null
    )
  `;
  await sql`alter table card_orders add column if not exists code text not null default ''`;
  await sql`alter table card_orders add column if not exists code_hash text not null default ''`;
}

async function ensureWalletCards(sql: Sql) {
  await sql`
    create table if not exists wallet_cards (
      id text primary key,
      phone text not null,
      number text not null,
      amount integer not null,
      created_at bigint not null,
      expires_at bigint not null
    )
  `;
}

function walletPhone(input: unknown) {
  const phone = String((input as { phone?: string } | null)?.phone ?? "").replace(/\s/g, "");
  if (!/^07\d{9}$/.test(phone)) throw new Error("سجّل رقماً عراقياً أولاً");
  return phone;
}

export const loadInternalWallet = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ phone: walletPhone(input), deviceKey: deviceOf(input) }))
  .handler(async ({ data }) => {
    await ownWallet(data.phone, data.deviceKey);
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await ensureWalletCards(sql);
    const balance = await ensureWallet(sql, data.phone);
    const rows = await sql<{ pending: number }>`select pending from captain_wallet where phone = ${data.phone}`;
    const cards = await sql<{ id: string; number: string; amount: number; created_at: number; expires_at: number }>`
      select id, number, amount, created_at, expires_at
      from wallet_cards
      where phone = ${data.phone}
      order by created_at desc
      limit 12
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
    const topups = await sql<{ amount: number; kind: string; reference: string; created_at: number }>`
      select amount, kind, reference, created_at
      from wallet_logs
      where phone = ${data.phone} and kind in (${"TOPUP"}, ${"ONLINE_PAY"})
      order by created_at desc
      limit 20
    `;
    return {
      balance,
      pending: Number(rows[0]?.pending ?? 0),
      cards: cards.map((row) => ({
        id: row.id,
        number: row.number,
        amount: Number(row.amount),
        createdAt: Number(row.created_at),
        expiresAt: Number(row.expires_at),
      })),
      topups: topups.map((row) => ({
        amount: Number(row.amount),
        kind: row.kind,
        reference: row.reference,
        createdAt: Number(row.created_at),
      })),
    };
  });

export const issueInternalCard = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; amount?: number };
    const amount = Number(row.amount);
    if (!VOUCHER_AMOUNTS.includes(amount as (typeof VOUCHER_AMOUNTS)[number])) throw new Error("الفئة غير معتمدة");
    return { phone: walletPhone(row), amount, deviceKey: deviceOf(row) };
  })
  .handler(async ({ data }) => {
    await ownWallet(data.phone, data.deviceKey);
    throw new Error("التعبئة لا تُضاف إلا بعد دفع مثبت. الزر المجاني مقفل.");
  });

export const mintVouchers = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { pin?: string; amount?: number; count?: number };
    const amount = Number(row.amount);
    const count = Math.min(20, Math.max(1, Math.round(Number(row.count) || 1)));
    if (!VOUCHER_AMOUNTS.includes(amount as (typeof VOUCHER_AMOUNTS)[number])) throw new Error("الفئة غير معتمدة");
    return { amount, count };
  })
  .handler(async ({ data }) => {
    const { requireOwner } = await import("@/lib/owner-guard.server");
    const sql = await requireOwner("vouchers");
    const now = Date.now();
    const tool = await codes();
    const codesOut: string[] = [];
    for (let i = 0; i < data.count; i += 1) {
      const code = tool.make();
      await sql`insert into credit_vouchers (code_hash, amount, created_at) values (${tool.hash(code)}, ${data.amount}, ${now})`;
      codesOut.push(code);
    }
    return { codes: codesOut, amount: data.amount };
  });
