import { createServerFn } from "@tanstack/react-start";
import { APP_BUILD_ID, APP_VERSION, TRIAL_FREE } from "@/lib/app-admin";
import { banLabel } from "@/lib/ban-reasons";
import { tradeFromDossier } from "@/data/catalog";

export const appPower = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (input && typeof input === "object" && Object.keys(input as object).length > 0) throw new Error("طلب غير صالح");
    return {};
  })
  .handler(async () => {
    const { readAppOpen } = await import("@/lib/app-power.server");
    return { open: await readAppOpen() };
  });

export const setAppPower = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { open?: boolean; password?: string };
    const password = String(row.password ?? "").replace(/\s/g, "");
    if (!/^\d{6}$/.test(password)) throw new Error("اكتب كلمة المرور");
    return { open: row.open === true, password };
  })
  .handler(async ({ data }) => {
    const { assertOwnerPassword } = await import("@/lib/owner-guard.server");
    await assertOwnerPassword(data.password);
    const { writeAppOpen } = await import("@/lib/app-power.server");
    return { open: await writeAppOpen(data.open) };
  });

export const getRelease = createServerFn({ method: "GET" }).handler(async () => {
  return { version: APP_VERSION, buildId: APP_BUILD_ID };
});

export const getControl = createServerFn({ method: "POST" }).handler(async () => {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await sql`alter table app_control add column if not exists customer_wipe bigint not null default 0`.catch(() => undefined);
  await sql`alter table app_control add column if not exists captain_wipe bigint not null default 0`.catch(() => undefined);
  const rows = await sql<{ fee_rate: number; trial_open: boolean; customer_wipe: number | null; captain_wipe: number | null }>`select fee_rate, trial_open, customer_wipe, captain_wipe from app_control where id = 1`;
  if (rows[0] && Number(rows[0].fee_rate) !== 10) {
    await sql`update app_control set fee_rate = ${10} where id = 1`;
  }
  return {
    feeRate: 10,
    trialOpen: TRIAL_FREE && rows[0]?.trial_open !== false,
    customerWipe: Number(rows[0]?.customer_wipe) || 0,
    captainWipe: Number(rows[0]?.captain_wipe) || 0,
  };
});

export const factoryReset = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { scope?: string; pin?: string };
    const scope = String(row.scope ?? "");
    const pin = String(row.pin ?? "").replace(/\s/g, "");
    if (scope !== "panel" && scope !== "captain" && scope !== "customer") throw new Error("اختر اللوحة أو الكابتن أو الزبون");
    if (!/^\d{6}$/.test(pin)) throw new Error("اكتب رمز المالك");
    return { scope: scope as "panel" | "captain" | "customer", pin };
  })
  .handler(async ({ data }) => {
    await factoryOwner(data.pin);
    const sql = await openOwner("factory");
    const now = Date.now();
    const removed = data.scope === "captain"
      ? await wipeRole(sql, "captain", now)
      : data.scope === "customer"
        ? await wipeRole(sql, "customer", now)
        : await wipePanel(sql, now);
    return { ok: true as const, scope: data.scope, at: now, removed };
  });

const FACTORY_PHRASE = "امسح كل شي";
const FACTORY_TABLES = [
  "live_jobs",
  "job_messages",
  "match_offers",
  "match_notices",
  "match_state",
  "captain_rejections",
  "captain_rank",
  "captain_files",
  "captain_revisions",
  "captain_settings",
  "vehicle_papers",
  "guest_visits",
  "guest_visit_jobs",
  "wallet_holds",
  "wallet_charges",
  "wallet_logs",
  "wallet_receipts",
  "captain_wallet",
  "credit_vouchers",
  "card_orders",
  "zaincash_orders",
  "zaincash_payments",
  "asiapay_payments",
  "admin_notices",
  "privacy_requests",
  "user_bans",
  "device_links",
  "device_link_log",
  "device_link_codes",
  "device_link_locks",
  "account_devices",
  "signed_devices",
  "account_sessions",
  "push_subs",
  "push_keys",
  "user_verifications",
  "private_verification_files",
  "desk_codes",
  "owner_trash",
  "sms_codes",
  "members",
] as const;

const FACTORY_GROUPS: Record<string, readonly string[]> = {
  الطلبات: ["live_jobs", "match_offers", "match_notices", "match_state", "desk_codes"],
  "الزبائن والكباتن": ["members", "user_verifications", "private_verification_files", "captain_files", "captain_revisions", "captain_settings", "vehicle_papers", "user_bans", "privacy_requests", "owner_trash"],
  المحادثات: ["job_messages"],
  "الأرصدة والدفعات": ["captain_wallet", "wallet_holds", "wallet_charges", "wallet_logs", "wallet_receipts", "credit_vouchers", "card_orders", "zaincash_orders", "zaincash_payments", "asiapay_payments", "guest_visits", "guest_visit_jobs"],
  الإشعارات: ["admin_notices", "push_subs", "push_keys"],
  الأجهزة: ["device_links", "device_link_log", "device_link_codes", "device_link_locks", "account_devices", "signed_devices", "account_sessions", "sms_codes"],
  "التقييمات والنزاعات": ["captain_rank", "captain_rejections"],
};

function factoryInput(input: unknown) {
  const row = (input ?? {}) as { pin?: string; phrase?: string; backupId?: string };
  const pin = String(row.pin ?? "").replace(/\s/g, "");
  const phrase = String(row.phrase ?? "");
  const backupId = String(row.backupId ?? "").slice(0, 80);
  if (phrase !== FACTORY_PHRASE) throw new Error("اكتب عبارة التأكيد كما هي");
  if (!/^\d{6}$/.test(pin)) throw new Error("اكتب رمز المالك");
  return { pin, phrase, backupId };
}

function factoryTable(name: string) {
  if (!(FACTORY_TABLES as readonly string[]).includes(name) || !/^[a-z_]+$/.test(name)) throw new Error("جدول غير مسموح");
  return name;
}

async function factoryOwner(pin: string) {
  const { assertOwnerPassword } = await import("@/lib/owner-guard.server");
  return assertOwnerPassword(pin);
}

async function factoryTableExists(sql: Awaited<ReturnType<typeof factoryOwner>>, name: string) {
  const rows = await sql<{ name: string | null }>`select to_regclass(${`public.${factoryTable(name)}`}) as name`;
  return Boolean(rows[0]?.name);
}

export const factoryBackup = createServerFn({ method: "POST" })
  .validator(factoryInput)
  .handler(async ({ data }) => {
    const sql = await factoryOwner(data.pin);
    await sql`
      create table if not exists factory_resets (
        id text primary key,
        created_at bigint not null,
        used_at bigint not null default 0
      )
    `;
    const tables: Record<string, Array<Record<string, string | number | boolean | null>>> = {};
    for (const name of FACTORY_TABLES) {
      if (!(await factoryTableExists(sql, name))) {
        tables[name] = [];
        continue;
      }
      const rows = await sql.query<Record<string, unknown>>(`select * from ${factoryTable(name)}`);
      tables[name] = JSON.parse(JSON.stringify(rows)) as Array<Record<string, string | number | boolean | null>>;
    }
    const id = `bak-${Date.now().toString(36)}`;
    const at = Date.now();
    await sql`insert into factory_resets (id, created_at, used_at) values (${id}, ${at}, ${0})`;
    return {
      id,
      json: JSON.stringify({
        at,
        version: APP_VERSION,
        note: "نسخة احتياطية قبل إعادة ضبط المصنع. لا تحتوي مفاتيح السيرفر.",
        tables,
      }),
    };
  });

export const factoryWipe = createServerFn({ method: "POST" })
  .validator(factoryInput)
  .handler(async ({ data }) => {
    if (data.backupId.length < 4) throw new Error("النسخة الاحتياطية غير موجودة");
    const sql = await factoryOwner(data.pin);
    const saved = await sql<{ id: string; created_at: number; used_at: number }>`
      select id, created_at, used_at from factory_resets where id = ${data.backupId}
    `;
    const row = saved[0];
    if (!row || Number(row.used_at) > 0 || Date.now() - Number(row.created_at) > 15 * 60 * 1000) {
      throw new Error("احفظ النسخة الاحتياطية أولاً ثم أعد المسح");
    }
    const removed: Record<string, number> = {};
    for (const name of FACTORY_TABLES) {
      try {
        if (!(await factoryTableExists(sql, name))) {
          removed[name] = 0;
          continue;
        }
        const table = factoryTable(name);
        if (name === "members") {
          const counted = await sql.query<{ n: number }>(`select count(*)::int as n from members where coalesce(role, '') <> 'owner'`);
          removed[name] = Number(counted[0]?.n ?? 0);
          await sql.query(`delete from members where coalesce(role, '') <> 'owner'`);
        } else {
          const counted = await sql.query<{ n: number }>(`select count(*)::int as n from ${table}`);
          removed[name] = Number(counted[0]?.n ?? 0);
          await sql.query(`delete from ${table}`);
        }
      } catch {
        removed[name] = removed[name] ?? 0;
      }
    }
    const now = Date.now();
    await wipeRole(sql, "captain", now).catch(() => 0);
    await wipeRole(sql, "customer", now).catch(() => 0);
    await sql`alter table app_control add column if not exists customer_wipe bigint not null default 0`;
    await sql`alter table app_control add column if not exists captain_wipe bigint not null default 0`;
    await sql`update app_control set customer_wipe = ${now}, captain_wipe = ${now} where id = 1`;
    await sql`update factory_resets set used_at = ${now} where id = ${data.backupId}`;
    const counts: Record<string, number> = {};
    for (const [label, names] of Object.entries(FACTORY_GROUPS)) {
      counts[label] = names.reduce((sum, name) => sum + (removed[name] ?? 0), 0);
    }
    return { ok: true as const, counts };
  });

async function wipePhone(sql: Awaited<ReturnType<typeof openOwner>>, phone: string) {
  await sql`delete from desk_codes where phone = ${phone}`.catch(() => undefined);
  await sql`delete from private_verification_files where phone = ${phone}`.catch(() => undefined);
  await sql`delete from user_verifications where phone = ${phone}`.catch(() => undefined);
  await sql`delete from captain_settings where captain_id = ${phone}`.catch(() => undefined);
  await sql`delete from captain_revisions where phone = ${phone}`.catch(() => undefined);
  await sql`delete from captain_files where phone = ${phone}`.catch(() => undefined);
  await sql`delete from signed_devices where phone = ${phone}`.catch(() => undefined);
  await sql`delete from account_sessions where phone = ${phone}`.catch(() => undefined);
  await sql`delete from sms_codes where phone = ${phone}`.catch(() => undefined);
  await sql`delete from members where phone = ${phone} and coalesce(role, '') <> 'owner'`.catch(() => undefined);
}

async function wipeRole(sql: Awaited<ReturnType<typeof openOwner>>, role: "captain" | "customer", now: number) {
  const people = await sql<{ phone: string }>`
    select phone from members where role = ${role} and coalesce(role, '') <> 'owner'
  `.catch(() => []);
  const desks = await sql<{ phone: string }>`
    select phone from desk_codes where purpose = ${role}
  `.catch(() => []);
  const phones = [...new Set([...people, ...desks].map((row) => String(row.phone).replace(/\s/g, "")).filter((phone) => /^07\d{9}$/.test(phone)))];
  for (const phone of phones) await wipePhone(sql, phone);
  if (role === "captain") {
    await sql`delete from captain_settings`.catch(() => undefined);
    await sql`update app_control set captain_wipe = ${now} where id = 1`.catch(() => undefined);
  } else {
    await sql`update app_control set customer_wipe = ${now} where id = 1`.catch(() => undefined);
  }
  return phones.length;
}

async function wipePanel(sql: Awaited<ReturnType<typeof openOwner>>, now: number) {
  const captains = await wipeRole(sql, "captain", now);
  const customers = await wipeRole(sql, "customer", now);
  await sql`delete from live_jobs`.catch(() => undefined);
  await sql`delete from job_messages`.catch(() => undefined);
  await sql`delete from match_offers`.catch(() => undefined);
  await sql`delete from owner_trash`.catch(() => undefined);
  return captains + customers;
}

async function openOwner(action: string) {
  const { requireOwner } = await import("@/lib/owner-guard.server");
  return requireOwner(action);
}

export const ownerLogin = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const pin = String((input as { pin?: string } | null)?.pin ?? "").replace(/\s/g, "");
    return { pin };
  })
  .handler(async ({ data }) => {
    const { loginOwner } = await import("@/lib/owner-guard.server");
    return loginOwner(data.pin);
  });

export const ownerLogout = createServerFn({ method: "POST" }).handler(async () => {
  const { logoutOwner } = await import("@/lib/owner-guard.server");
  return logoutOwner();
});

export const changeOwnerPin = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { current?: string; next?: string; again?: string };
    const current = String(row.current ?? "").replace(/\s/g, "");
    const next = String(row.next ?? "").replace(/\s/g, "");
    const again = String(row.again ?? "").replace(/\s/g, "");
    if (!/^\d{6}$/.test(current) || !/^\d{6}$/.test(next)) throw new Error("الرمز ست أرقام");
    if (next !== again) throw new Error("تأكيد الرمز غير مطابق");
    return { current, next };
  })
  .handler(async ({ data }) => {
    const { changeOwnerPin: change } = await import("@/lib/owner-guard.server");
    return change(data.current, data.next);
  });

async function purgeOwnerPanel(_sql: Awaited<ReturnType<typeof openOwner>>, _now: number) {
  return;
}

export const ownerBrief = createServerFn({ method: "POST" })
  .validator(() => ({}))
  .handler(async () => {
    const sql = await openOwner("brief");
    const now = Date.now();
    await purgeOwnerPanel(sql, now);
    const feeRows = await sql<{ fee_rate: number; trial_open: boolean }>`select fee_rate, trial_open from app_control where id = 1`;
    if (feeRows[0] && Number(feeRows[0].fee_rate) !== 10) {
      await sql`update app_control set fee_rate = ${10} where id = 1`;
      feeRows[0].fee_rate = 10;
    }
    const faults: string[] = [];
    type CountRow = { status: string; stage: string; trade_id: string; city_id: string; n: number };
    let grouped: CountRow[] = [];
    try {
      grouped = await sql<CountRow>`
        select status, stage, trade_id, city_id, count(*)::int as n
        from live_jobs
        group by status, stage, trade_id, city_id
      `;
    } catch {
      faults.push("تعذر قراءة الطلبات");
      faults.push("تعذر قراءة دفتر الأموال");
      faults.push("تعذر قراءة المستخدمين");
    }
    const since = Date.now() - 24 * 60 * 60 * 1000;
    const statusCount = new Map<string, number>();
    const stageCount = new Map<string, number>();
    const tradeCount = new Map<string, number>();
    const cityCount = new Map<string, number>();
    for (const row of grouped) {
      const n = Number(row.n) || 0;
      statusCount.set(row.status, (statusCount.get(row.status) ?? 0) + n);
      stageCount.set(row.stage, (stageCount.get(row.stage) ?? 0) + n);
      tradeCount.set(row.trade_id, (tradeCount.get(row.trade_id) ?? 0) + n);
      cityCount.set(row.city_id, (cityCount.get(row.city_id) ?? 0) + n);
    }
    const todayRows = await sql<{ n: number }>`select count(*)::int as n from live_jobs where updated_at >= ${since}`.catch(() => [{ n: 0 }]);
    const todayCount = Number(todayRows[0]?.n ?? 0);
    const count = (status: string) => statusCount.get(status) ?? 0;
    const stages = [...stageCount.entries()].map(([stage, n]) => ({ stage, n }));
    const byTrade = [...tradeCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([trade_id, n]) => ({ trade_id, n }));
    const byCity = [...cityCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([city_id, n]) => ({ city_id, n }));
    const recent = await sql<{
      id: string;
      trade_id: string;
      city_id: string;
      status: string;
      stage: string;
      quote: number | null;
      phone: string;
      owner_phone: string;
      fail_reason: string;
      updated_at: number;
      payload: string;
    }>`
      select id, trade_id, city_id, status, stage, quote, phone, owner_phone, fail_reason, updated_at, payload
      from live_jobs
      order by updated_at desc
      limit 20
    `.catch(() => []);
    const papers = await sql<{ n: number }>`select count(*)::int as n from vehicle_papers`.catch(() => {
      faults.push("تعذر قراءة المستمسكات");
      return [{ n: 0 }];
    });
    const files = await sql<{
      trade_id: string;
      kind: string;
      model: string;
      plate: string;
      chassis: string;
      holder: string;
      doc_name: string;
      phone: string;
    }>`select trade_id, kind, model, plate, chassis, holder, doc_name, phone from vehicle_papers order by updated_at desc limit 12`.catch(() => []);
    const ranks = await sql<{ phone: string; trade_id: string; score: number; reviews: number }>`select phone, trade_id, score, reviews from captain_rank order by score desc limit 8`.catch(() => []);
    const messages = await sql<{ n: number }>`select count(*)::int as n from job_messages`.catch(() => [{ n: 0 }]);
    const moneyRows = await sql<{ status: string; quote: number | null; fee_ref: string | null }>`
      select status, quote,
        substring(payload from '"feeRef"[[:space:]]*:[[:space:]]*"([^"]*)"') as fee_ref
      from live_jobs
      where status in ('done', 'cancelled', 'declined')
    `.catch(() => []);
    const feeRate = 10;
    if (feeRate < 0 || feeRate > 30) faults.push("نسبة العمولة خارج الحد المسموح");
    let inflow = 0;
    let outflow = 0;
    let due = 0;
    let collected = 0;
    let loss = 0;
    let unpaidDone = false;
    for (const row of moneyRows) {
      const quote = Math.max(0, Math.round(Number(row.quote) || 0));
      const commission = Math.round((quote * feeRate) / 100);
      const feeRef = String(row.fee_ref ?? "");
      if (row.status === "done") {
        if (quote < 1) unpaidDone = true;
        inflow += quote;
        due += commission;
        if (feeRef) collected += commission;
      } else if (row.status === "cancelled" || row.status === "declined") {
        if (quote > 0) {
          outflow += quote;
          loss += commission;
        }
      }
    }
    if (unpaidDone) faults.push("طلب مكتمل بلا مبلغ");
    const profit = collected;
    const net = profit - loss;
    if (loss > 0) faults.push("توجد خسارة من طلبات أُلغيت بعد تحديد السعر");
    if (net < 0) faults.push("الصافي خاسر");
    const stuck = recent.filter((row) => (row.stage === "pay" || row.stage === "work") && Date.now() - Number(row.updated_at) > 6 * 60 * 60 * 1000);
    if (stuck.length) faults.push(`${stuck.length} طلب واقف أكثر من ٦ ساعات`);
    if (files.some((row) => !row.plate.trim())) faults.push("مستمسك مركبة بدون رقم لوحة");
    const alarms = await sql<{ message: string; path: string; created_at: number }>`
      select message, path, created_at from app_faults
      where created_at > ${Date.now() - 7 * 60 * 1000}
      order by created_at desc
      limit 8
    `.catch(() => []);
    await sql`delete from app_faults where created_at < ${Date.now() - 7 * 60 * 1000}`.catch(() => undefined);
    for (const row of alarms) faults.push(`⚠️ ${row.message}${row.path ? ` · ${row.path}` : ""}`);
    const bans = await sql<{ phone: string; reason: string; created_at: number }>`select phone, reason, created_at from user_bans order by created_at desc limit 30`.catch(() => []);
    const memberCount = await sql<{ n: number }>`select count(*)::int as n from members`.catch(() => [{ n: 0 }]);
    const { maybePruneStorage, storageHealthReport } = await import("@/lib/storage-prune.server");
    await maybePruneStorage(sql).catch(() => undefined);
    const storage = await storageHealthReport(sql).catch(() => ({
      membersTotal: Number(memberCount[0]?.n ?? 0),
      captainsCount: 0,
      customersCount: 0,
      jobsCount: 0,
      messagesCount: Number(messages[0]?.n ?? 0),
      filesCount: 0,
      papersCount: Number(papers[0]?.n ?? 0),
      dbBytes: 0,
      mediaBytes: 0,
      avgPerCaptainBytes: 0,
      projected1000Bytes: 0,
    }));
    const { openDeskRows, settleCaptainForms } = await import("@/lib/access.server");
    await settleCaptainForms(sql).catch(() => undefined);
    const refused = await sql<{ phone: string }>`
      select phone from desk_codes
      where purpose = 'captain' and coalesce(rejected_at, 0) > 0 and coalesce(approved_at, 0) <= 0
    `.catch(() => []);
    const refusedSet = new Set(refused.map((row) => String(row.phone).replace(/\s/g, "")));
    const members = await sql<{
      phone: string;
      name: string;
      role: string;
      trade_id: string;
      city_id: string;
      address: string;
      age: number | null;
      fitness: string;
      has_photo: boolean;
    }>`select phone, name, role, trade_id, city_id, address, age, fitness, (photo <> '') as has_photo from members where trashed_at is null order by updated_at desc limit 1500`.catch(() => []);
    const waiting = await openDeskRows(sql).catch(() => []);
    const people = members.filter((row) => row.role !== "captain" || !refusedSet.has(String(row.phone).replace(/\s/g, "")));
    const known = new Set(people.map((row) => `${row.phone}:${row.role}`));
    for (const row of waiting) {
      const role = row.purpose === "captain" ? "captain" : "customer";
      const key = `${row.phone}:${role}`;
      if (known.has(key)) continue;
      known.add(key);
      people.push({
        phone: row.phone,
        name: row.name,
        role,
        trade_id: "",
        city_id: "",
        address: row.address || "",
        age: null,
        fitness: "بانتظار الموافقة",
        has_photo: false,
      });
    }
    const approvedCaptains = await sql<{ phone: string; name: string; address: string }>`
      select phone, name, address from desk_codes
      where purpose = 'captain'
        and coalesce(approved_at, 0) > 0
        and coalesce(rejected_at, 0) <= 0
    `.catch(() => []);
    const radarCaptains = await sql<{ captain_id: string; craft_id: string; radar_enabled: boolean }>`
      select captain_id, craft_id, radar_enabled from captain_settings
    `.catch(() => []);
    const radarByPhone = new Map(radarCaptains.map((row) => [row.captain_id.replace(/\s/g, ""), row]));
    const showCaptain = (phone: string, name: string, trade: string, address: string) => {
      const key = phone.replace(/\s/g, "");
      if (!/^07\d{9}$/.test(key)) return;
      const radar = radarByPhone.get(key);
      const craft = trade || radar?.craft_id || "";
      const live = radar?.radar_enabled ? "ظاهر للزبائن" : "";
      const existing = people.find((row) => row.phone.replace(/\s/g, "") === key);
      if (existing) {
        if (existing.role !== "owner") existing.role = "captain";
        if (!existing.name && name) existing.name = name;
        if (!existing.trade_id && craft) existing.trade_id = craft;
        if (!existing.address && address) existing.address = address;
        if (live && existing.fitness !== "بانتظار الموافقة") existing.fitness = live;
        return;
      }
      people.push({
        phone: key,
        name: name || "بدون اسم",
        role: "captain",
        trade_id: craft,
        city_id: "",
        address,
        age: null,
        fitness: live,
        has_photo: false,
      });
    };
    for (const row of approvedCaptains) showCaptain(row.phone, row.name, tradeFromDossier(row.address || ""), row.address || "");
    for (const row of radarCaptains) showCaptain(row.captain_id, "", row.craft_id || "", "");
    const trash = await sql<{ id: string; phone: string; label: string; days: number; purge_at: number; created_at: number }>`select id, phone, label, days, purge_at, created_at from owner_trash order by created_at desc limit 40`.catch(() => []);
    const rosterCutoff = Date.now() - 60 * 24 * 60 * 60 * 1000;
    const roster = await sql<{ phone: string; owner_phone: string; status: string; updated_at: number }>`
      select phone, owner_phone, status, updated_at from live_jobs
      where status in ('new', 'accepted') or updated_at > ${rosterCutoff}
      order by updated_at desc
      limit 2000
    `.catch(() => []);
    const bannedSet = new Set(bans.map((row) => row.phone));
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    const active = new Map<string, string>();
    const cancelled = new Map<string, string>();
    const declined = new Map<string, string>();
    const finished = new Map<string, string>();
    const names = new Map<string, string>();
    for (const member of members) {
      const phone = member.phone.replace(/\s/g, "");
      if (phone && member.name) names.set(phone, member.name);
    }
    const areas = new Map<string, number>();
    for (const row of recent) {
      try {
        const area = String((JSON.parse(row.payload) as { area?: string }).area ?? "").trim().slice(0, 40);
        if (area) areas.set(area, (areas.get(area) ?? 0) + 1);
      } catch {
        /* السجل التالف لا يُحمَّل كاملاً */
      }
    }
    let fresh = 0;
    for (const row of roster) {
      if (Number(row.updated_at) >= dayAgo) fresh += 1;
      const ids = [row.owner_phone, row.phone].map((item) => item.replace(/\s/g, "")).filter((item) => /^07\d{9}$/.test(item));
      for (const id of new Set(ids)) {
        if (bannedSet.has(id)) continue;
        if (row.status === "new" || row.status === "accepted") active.set(id, row.status === "new" ? "طلب مفتوح" : "اتفاق جارٍ");
        else if (row.status === "cancelled") cancelled.set(id, "ملغى");
        else if (row.status === "declined") declined.set(id, "مرفوض");
        else if (row.status === "done") finished.set(id, "مكتمل");
      }
    }
    for (const id of active.keys()) {
      cancelled.delete(id);
      declined.delete(id);
      finished.delete(id);
    }
    const face = (rows: Map<string, string>) =>
      [...rows.entries()].slice(0, 12).map(([phone, state]) => ({ phone, raw: phone, name: names.get(phone) || "بدون اسم", state }));
    const pendingForeignRows = await sql<{ n: number }>`
      select count(*)::int as n from user_verifications
      where nationality_type = 'foreign' and verification_status = 'pending'
    `.catch(() => [{ n: 0 }]);
    const openDisputeRows = await sql<{ n: number }>`
      select count(*)::int as n from dispute_cases
      where status not in ('RESOLVED', 'REJECTED', 'CLOSED')
    `.catch(() => [{ n: 0 }]);
    const { readAppOpen } = await import("@/lib/app-power.server");
    const appOpen = await readAppOpen();
    return {
      version: APP_VERSION,
      feeRate,
      trialOpen: TRIAL_FREE && feeRows[0]?.trial_open !== false,
      appOpen,
      open: count("new") + count("accepted"),
      done: count("done"),
      cancelled: count("cancelled"),
      papers: Number(papers[0]?.n ?? 0),
      messages: Number(messages[0]?.n ?? 0),
      pendingForeignVerifications: Number(pendingForeignRows[0]?.n ?? 0),
      openDisputes: Number(openDisputeRows[0]?.n ?? 0),
      storage,
      account: "",
      books: { inflow, outflow, due, collected, profit, loss, net },
      faults,
      stages: stages.map((row) => ({ stage: row.stage, n: Number(row.n) })),
      jobs: recent.map((row) => {
        let feeRef = "";
        let person = "";
        try {
          const body = JSON.parse(row.payload) as { feeRef?: string; customerName?: string };
          feeRef = String(body.feeRef ?? "");
          person = String(body.customerName ?? "").trim().slice(0, 40);
        } catch {
          feeRef = "";
        }
        return {
          id: row.id,
          trade: row.trade_id,
          city: row.city_id,
          status: row.status,
          stage: row.stage,
          quote: row.quote == null ? null : Number(row.quote),
          phone: row.phone,
          name: person || "بدون اسم",
          raw: row.phone,
          reason: row.fail_reason,
          at: Number(row.updated_at),
          feeRef,
        };
      }),
      files: files.map((row) => ({
        trade: row.trade_id,
        kind: row.kind,
        model: row.model,
        plate: row.plate,
        chassis: row.chassis,
        holder: row.holder === "driver" ? "سائق" : "مالك",
        doc: row.doc_name,
        phone: row.phone,
      })),
      ranks: ranks.map((row) => ({
        trade: row.trade_id,
        score: Number(row.score),
        reviews: Number(row.reviews),
        phone: row.phone,
      })),
      bans: bans.map((row) => ({
        phone: row.phone,
        raw: row.phone,
        reason: banLabel(row.reason),
        at: Number(row.created_at),
      })),
      members: people.map((row) => ({
        phone: row.phone,
        name: row.name || "بدون اسم",
        role: row.role === "captain" ? "كابتن" : "زبون",
        trade: row.trade_id,
        city: row.city_id,
        address: row.address || "",
        age: row.age == null ? null : Number(row.age),
        fitness: row.fitness || "",
        hasPhoto: Boolean(row.has_photo),
      })),
      trash: trash.map((row) => ({
        id: row.id,
        phone: row.phone,
        label: row.label,
        days: Number(row.days),
        purgeAt: Number(row.purge_at),
        at: Number(row.created_at),
      })),
      memberCount: Number(memberCount[0]?.n ?? 0),
      roster: await import("@/lib/match-desk.server").then((mod) => mod.rosterPulse()).catch(() => ({ captains: 0, customers: 0, ready: 0, trades: [] as { id: string; n: number; ready: number }[] })),
      crowd: {
        active: active.size,
        cancelled: cancelled.size,
        declined: declined.size,
        banned: bans.length,
        done: finished.size,
        fresh,
      },
      stats: {
        total: count("new") + count("accepted") + count("done") + count("cancelled") + count("declined"),
        today: todayCount,
        accepted: count("accepted"),
        declined: count("declined"),
      },
      plant: {
        domain: "harfaa.com",
        customer: "https://harfaa.com",
        captain: "https://harfaa.com/captain",
        owner: "https://harfaa.com/owner",
        vercel: process.env.VERCEL === "1",
        env: process.env.VERCEL_ENV === "production" ? "إنتاج" : process.env.VERCEL_ENV === "preview" ? "معاينة فيرسل" : process.env.VERCEL ? "تطوير" : "هذه المعاينة ليست سيرفر فيرسل",
        region: process.env.VERCEL_REGION || "غير ظاهرة",
        database: process.env.DATABASE_URL?.trim() ? "قاعدة Neon على فيرسل" : "ذاكرة المعاينة فقط",
      },
      byTrade: byTrade.map((row) => ({ id: row.trade_id, n: Number(row.n) })),
      byCity: byCity.map((row) => ({ id: row.city_id, n: Number(row.n) })),
      byArea: [...areas.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([id, n]) => ({ id, n })),
      activeUsers: face(active),
      droppedUsers: face(new Map([...cancelled, ...declined])),
    };
  });

export const ownerSource = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { password?: string; path?: string };
    const path = String(row.path ?? "").replaceAll("\\", "/");
    const password = String(row.password ?? "").replace(/\s/g, "");
    if (path && (path.includes("..") || !/^[a-z0-9_./-]+$/i.test(path))) throw new Error("مسار غير صالح");
    if (!/^\d{6}$/.test(password)) throw new Error("اكتب كلمة المرور");
    return { path, password };
  })
  .handler(async ({ data }) => {
    const { assertOwnerPassword } = await import("@/lib/owner-guard.server");
    await assertOwnerPassword(data.password);
    const { readSource } = await import("@/lib/source-view.server");
    return readSource(data.path);
  });

export const setOwnedFee = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { pin?: string; feeRate?: number };
    const feeRate = 10;
    return { feeRate };
  })
  .handler(async ({ data }) => {
    const sql = await openOwner("fee");
    await sql`update app_control set fee_rate = ${10} where id = 1`;
    return { feeRate: 10 };
  });

export const releaseJobFee = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { pin?: string; id?: string };
    const id = String(row.id ?? "").trim();
    if (!/^r[a-z0-9]{4,24}$/i.test(id)) throw new Error("الطلب غير صالح");
    return { id };
  })
  .handler(async ({ data }) => {
    const sql = await openOwner("release");
    const rows = await sql<{ payload: string; stage: string }>`select payload, stage from live_jobs where id = ${data.id} limit 1`;
    if (!rows[0]) throw new Error("الطلب غير موجود");
    const job = JSON.parse(rows[0].payload) as { stage?: string; feeRef?: string; updatedAt?: number };
    if (rows[0].stage !== "fee" && job.stage !== "fee") throw new Error("هذا الطلب ليس بانتظار العمولة");
    if (!job.feeRef) throw new Error("الكابتن ما أرسل رقم العملية بعد");
    job.stage = "go";
    job.updatedAt = Date.now();
    await sql`
      update live_jobs
      set stage = 'go', payload = ${JSON.stringify(job)}, updated_at = ${job.updatedAt}
      where id = ${data.id}
    `;
    return { ok: true as const };
  });

export const getBrandMarks = createServerFn({ method: "GET" }).handler(async () => {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const rows = await sql<{ kind: string; image: string }>`select kind, image from brand_mark`;
  return {
    customer: rows.find((row) => row.kind === "customer")?.image ?? "",
    captain: rows.find((row) => row.kind === "captain")?.image ?? "",
  };
});

export const setBrandMark = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { pin?: string; kind?: string; image?: string };
    const kind = row.kind === "captain" ? "captain" : row.kind === "customer" ? "customer" : "";
    const image = String(row.image ?? "");
    if (!kind) throw new Error("اختر نسخة الزبون أو الكابتن");
    if (!image.startsWith("data:image/jpeg;base64,") || image.length > 500000) throw new Error("الصورة كبيرة أو غير صالحة");
    return { kind, image };
  })
  .handler(async ({ data }) => {
    const sql = await openOwner("brand");
    const now = Date.now();
    await sql`
      insert into brand_mark (kind, image, updated_at)
      values (${data.kind}, ${data.image}, ${now})
      on conflict (kind) do update set image = ${data.image}, updated_at = ${now}
    `;
    return { ok: true as const };
  });

export const banUser = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { pin?: string; phone?: string; reason?: string };
    const phone = String(row.phone ?? "").replace(/\s/g, "");
    const reason = String(row.reason ?? "");
    if (!/^07\d{9}$/.test(phone)) throw new Error("الرقم غير صالح للحظر");
    if (!["abuse", "fraud", "fake", "noshow", "danger"].includes(reason)) throw new Error("اختر سبب الحظر");
    return { phone, reason };
  })
  .handler(async ({ data }) => {
    const sql = await openOwner("banUser");
    const now = Date.now();
    await sql`
      insert into user_bans (phone, reason, created_at)
      values (${data.phone}, ${data.reason}, ${now})
      on conflict (phone) do update set reason = ${data.reason}, created_at = ${now}
    `;
    const { invalidateBansCache } = await import("@/lib/bans.server");
    invalidateBansCache(sql);
    const rows = await sql<{ id: string; payload: string }>`select id, payload from live_jobs where phone = ${data.phone} or owner_phone = ${data.phone}`;
    for (const row of rows) {
      const job = JSON.parse(row.payload) as { status?: string; failReason?: string; updatedAt?: number };
      if (job.status === "done" || job.status === "cancelled") continue;
      job.status = "cancelled";
      job.failReason = `حظر: ${banLabel(data.reason)}`;
      job.updatedAt = now;
      await sql`
        update live_jobs
        set status = 'cancelled', fail_reason = ${job.failReason}, payload = ${JSON.stringify(job)}, updated_at = ${now}
        where id = ${row.id}
      `;
    }
    return { ok: true as const };
  });

export const assignMemberRole = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; role?: string; tradeId?: string };
    const phone = String(row.phone ?? "").replace(/\s/g, "");
    const role = row.role === "captain" ? "captain" : row.role === "customer" ? "customer" : "";
    const tradeId = String(row.tradeId ?? "").trim().slice(0, 40);
    if (!/^07\d{9}$/.test(phone)) throw new Error("الرقم غير صالح");
    if (!role) throw new Error("اختر الصفة: زبون أو كابتن");
    if (role === "captain" && tradeId.length < 2) throw new Error("حدد الحرفة قبل تحويل الرقم إلى كابتن");
    return { phone, role, tradeId };
  })
  .handler(async ({ data }) => {
    const sql = await openOwner("roles");
    const now = Date.now();
    const rows = await sql<{ phone: string }>`
      update members set
        role = ${data.role},
        trade_id = case when ${data.role} = 'captain' then ${data.tradeId} else trade_id end,
        updated_at = ${now}
      where phone = ${data.phone} and trashed_at is null
      returning phone
    `;
    if (!rows[0]) throw new Error("لا يوجد حساب بهذا الرقم. انتظر استمارته أولاً.");
    const body = data.role === "captain"
      ? "غيّر فريق حرفة صفتك إلى كابتن. حدّد حرفتك وانتظر إن طُلبت مستمسكات."
      : "غيّر فريق حرفة صفتك إلى زبون. الاسم أو الكنية يكفيان.";
    await sql`
      insert into admin_notices (id, phone, title, body, created_at)
      values (${`role-${data.phone}`.slice(0, 80)}, ${data.phone}, ${"إدارة فريق حرفة"}, ${body}, ${now})
      on conflict (id) do update set body = excluded.body, created_at = excluded.created_at
    `.catch(() => undefined);
    return { ok: true as const, role: data.role };
  });

export const memberFile = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const phone = String((input as { phone?: string } | null)?.phone ?? "").replace(/\s/g, "");
    if (!/^07\d{9}$/.test(phone)) throw new Error("الرقم غير صالح");
    return { phone };
  })
  .handler(async ({ data }) => {
    const sql = await openOwner("memberFile");
    const rows = await sql<{ name: string; address: string; age: number | null; fitness: string; photo: string; trade_id: string; city_id: string; role: string }>`
      select name, address, age, fitness, photo, trade_id, city_id, role from members where phone = ${data.phone} limit 1
    `;
    const row = rows[0];
    if (!row) return null;
    return {
      name: row.name,
      address: row.address,
      age: row.age == null ? null : Number(row.age),
      fitness: row.fitness,
      photo: row.photo,
      trade: row.trade_id,
      city: row.city_id,
      role: row.role === "captain" ? "كابتن" : "زبون",
    };
  });

export const sendNotice = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const phone = String((input as { phone?: string } | null)?.phone ?? "").replace(/\s/g, "");
    if (!/^07\d{9}$/.test(phone)) throw new Error("الرقم غير صالح");
    return { phone };
  })
  .handler(async ({ data }) => {
    const sql = await openOwner("sendNotice");
    const now = Date.now();
    const id = `n-${now}`;
    await sql`
      insert into admin_notices (id, phone, title, body, created_at)
      values (
        ${id},
        ${data.phone},
        ${"إدارة فريق حرفة"},
        ${"أنت مخالف. راجع سياسة رد الأموال وشروط الاستخدام، والتزم بهما. التكرار يُغلق الحساب."},
        ${now}
      )
    `;
    return { ok: true as const };
  });

export const ownerMail = createServerFn({ method: "POST" })
  .validator(() => ({}))
  .handler(async () => {
    const sql = await openOwner("mail");
    const rows = await sql<{ id: string; phone: string; title: string; body: string; created_at: number }>`
      select id, phone, title, body, created_at from admin_notices order by created_at desc limit 40
    `.catch(() => []);
    return rows.map((row) => ({ id: row.id, phone: row.phone, title: row.title, body: row.body, at: Number(row.created_at) }));
  });

export const postMail = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { audience?: string; phone?: string; title?: string; body?: string };
    const audience = row.audience === "customer" || row.audience === "captain" || row.audience === "one" ? row.audience : "all";
    const phone = String(row.phone ?? "").replace(/\s/g, "");
    const title = String(row.title ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 80);
    const body = String(row.body ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 400);
    if (title.length < 2 || body.length < 2) throw new Error("اكتب عنوان الرسالة ونصها");
    if (audience === "one" && !/^07\d{9}$/.test(phone)) throw new Error("اكتب رقم الهاتف");
    return { audience, phone, title, body };
  })
  .handler(async ({ data }) => {
    const sql = await openOwner("mail");
    const people = await sql<{ phone: string; role: string }>`select phone, role from members where trashed_at is null limit 200`.catch(() => []);
    const phones = (data.audience === "one"
      ? [data.phone]
      : people.filter((row) => data.audience === "all" || (data.audience === "captain" ? row.role === "captain" : row.role !== "captain")).map((row) => row.phone)
    ).filter((phone) => /^07\d{9}$/.test(phone));
    if (!phones.length) throw new Error("لا يوجد مستلم");
    const now = Date.now();
    for (const phone of phones) {
      await sql`
        insert into admin_notices (id, phone, title, body, created_at)
        values (${`m-${now}-${phone}`.slice(0, 80)}, ${phone}, ${data.title}, ${data.body}, ${now})
      `.catch(() => undefined);
    }
    const { alertPhoneList } = await import("@/lib/push-dispatch.server");
    await alertPhoneList(phones, { title: data.title, body: data.body, url: "/settings", tag: "harfaa-mail" }).catch(() => undefined);
    return { ok: true as const, sent: phones.length };
  });

const RENEW_TITLE = "حدّث معلوماتك";
const RENEW_BODY = "حُذفت معلوماتك من حرفة. حدّثها وأعد إرسال الاستمارة إلى فريق حرفة حتى يُفتح التطبيق من جديد.";

async function stampRenew(sql: Awaited<ReturnType<typeof openOwner>>, phones: string[], push = true) {
  const now = Date.now();
  for (const phone of phones) {
    if (!/^07\d{9}$/.test(phone)) continue;
    const id = `renew-${phone}`.slice(0, 80);
    await sql`
      insert into admin_notices (id, phone, title, body, created_at)
      values (${id}, ${phone}, ${RENEW_TITLE}, ${RENEW_BODY}, ${now})
      on conflict (id) do update set title = excluded.title, body = excluded.body, created_at = excluded.created_at
    `.catch(() => undefined);
  }
  if (!push) return;
  const { alertPhoneList } = await import("@/lib/push-dispatch.server");
  await alertPhoneList(phones, { title: RENEW_TITLE, body: RENEW_BODY, url: "/settings", tag: "harfaa-renew" }).catch(() => undefined);
}

export const trashMember = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { phone?: string; days?: number };
    const phone = String(row.phone ?? "").replace(/\s/g, "");
    const days = Number(row.days);
    if (!/^07\d{9}$/.test(phone)) throw new Error("الرقم غير صالح");
    if (![7, 30, 60].includes(days)) throw new Error("اختر أسبوعاً أو شهراً أو شهرين");
    return { phone, days };
  })
  .handler(async ({ data }) => {
    const sql = await openOwner("trashMember");
    const now = Date.now();
    const rows = await sql<{ name: string }>`select name from members where phone = ${data.phone} limit 1`;
    const desks = await sql<{ name: string }>`select name from desk_codes where phone = ${data.phone} limit 1`.catch(() => []);
    const label = rows[0]?.name || desks[0]?.name || "";
    if (!label && !rows[0] && !desks[0]) throw new Error("السجل غير موجود");
    await stampRenew(sql, [data.phone]);
    await wipePhone(sql, data.phone);
    const purgeAt = now + data.days * 24 * 60 * 60 * 1000;
    await sql`
      insert into owner_trash (id, phone, label, days, purge_at, created_at)
      values (${`t-${now}-${data.phone}`}, ${data.phone}, ${label || data.phone}, ${data.days}, ${purgeAt}, ${now})
    `.catch(() => undefined);
    return { ok: true as const };
  });

export const liftBan = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { pin?: string; phone?: string };
    const phone = String(row.phone ?? "").replace(/\s/g, "");
    if (!/^07\d{9}$/.test(phone)) throw new Error("الرقم غير صالح");
    return { phone };
  })
  .handler(async ({ data }) => {
    const sql = await openOwner("liftBan");
    await sql`delete from user_bans where phone = ${data.phone}`;
    const { invalidateBansCache } = await import("@/lib/bans.server");
    invalidateBansCache(sql);
    return { ok: true as const };
  });

export const openDossiers = createServerFn({ method: "POST" })
  .validator(() => ({}))
  .handler(async () => {
    const sql = await openOwner("dossiers");
    const { ADMIN_PHONE } = await import("@/lib/admin-phone.server");
    let rows: { phone: string; trade_id: string; summary: string; chassis: string; updated_at: number; approved_at: number | null; rejected_at: number | null; has_pdf: boolean; has_doc: boolean }[] = [];
    try {
      await sql`alter table captain_files add column if not exists approved_at bigint`.catch(() => undefined);
      await sql`alter table captain_files add column if not exists rejected_at bigint`.catch(() => undefined);
      rows = await sql`
        select f.phone, f.trade_id, f.summary, f.chassis, f.updated_at, f.approved_at, f.rejected_at,
          (length(f.pdf_data) > 40) as has_pdf,
          (length(coalesce(v.doc_data, '')) > 40) as has_doc
        from captain_files f
        left join vehicle_papers v on v.phone = f.phone
        where f.admin_phone = ${ADMIN_PHONE} or f.admin_phone <> ''
        order by f.approved_at nulls first, f.updated_at desc
        limit 40
      `;
    } catch {
      throw new Error("تعذر قراءة المستمسكات");
    }
    return rows.map((row) => {
      const name = row.summary.split("\n").find((line) => line.startsWith("الاسم:"))?.slice(6).trim() || "بدون اسم";
      return {
        phone: row.phone,
        trade: row.trade_id,
        name: name.slice(0, 40),
        chassis: row.chassis,
        summary: row.summary.replace(/\s+/g, " ").slice(0, 280),
        hasPdf: row.has_pdf === true || String(row.has_pdf) === "t",
        hasDoc: row.has_doc === true || String(row.has_doc) === "t",
        approved: Number(row.approved_at) > 0,
        rejected: Number(row.rejected_at) > 0,
        at: Number(row.updated_at),
      };
    });
  });

export const openDossier = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const phone = String((input as { phone?: string } | null)?.phone ?? "").replace(/\s/g, "");
    if (!/^07\d{9}$/.test(phone)) throw new Error("الرقم غير صالح");
    return { phone };
  })
  .handler(async ({ data }) => {
    const sql = await openOwner("dossiers");
    const { ADMIN_PHONE } = await import("@/lib/admin-phone.server");
    const rows = await sql<{ portrait: string; pdf_data: string; summary: string }>`
      select portrait, pdf_data, summary from captain_files
      where phone = ${data.phone} and (admin_phone = ${ADMIN_PHONE} or admin_phone <> '')
      limit 1
    `.catch(() => [] as { portrait: string; pdf_data: string; summary: string }[]);
    const papers = await sql<{ doc_name: string; doc_data: string }>`
      select doc_name, doc_data from vehicle_papers where phone = ${data.phone} limit 1
    `.catch(() => [] as { doc_name: string; doc_data: string }[]);
    const row = rows[0];
    const paper = papers[0];
    if (!row && !paper) throw new Error("لا يوجد مستمسك لهذا الرقم");
    const { isSafeDocumentDataUrl, isSafeImageDataUrl, isSafePdfDataUrl } = await import("@/lib/security");
    const portrait = isSafeImageDataUrl(row?.portrait) ? row!.portrait : "";
    const pdf = isSafePdfDataUrl(row?.pdf_data) ? row!.pdf_data : "";
    const doc = isSafeDocumentDataUrl(paper?.doc_data) ? paper!.doc_data : "";
    return { phone: data.phone, portrait, pdf, doc, docName: paper?.doc_name || "المستند", summary: row?.summary ?? "" };
  });

export const approveCaptainFile = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const phone = String((input as { phone?: string } | null)?.phone ?? "").replace(/\s/g, "");
    if (!/^07\d{9}$/.test(phone)) throw new Error("الرقم غير صالح");
    return { phone };
  })
  .handler(async ({ data }) => {
    const sql = await openOwner("dossiers");
    await sql`alter table captain_files add column if not exists approved_at bigint`.catch(() => undefined);
    await sql`alter table captain_files add column if not exists rejected_at bigint`.catch(() => undefined);
    const now = Date.now();
    const rows = await sql<{ phone: string }>`
      update captain_files set approved_at = ${now}, rejected_at = null
      where phone = ${data.phone}
      returning phone
    `;
    if (!rows[0]) throw new Error("لا يوجد ملف لهذا الرقم");
    const body = "تمت الموافقة على صورتك ومعلوماتك ومستمسكاتك من إدارة فريق حرفة";
    await sql`
      create table if not exists admin_notices (
        id text primary key,
        phone text not null,
        title text not null,
        body text not null,
        created_at bigint not null
      )
    `.catch(() => undefined);
    await sql`
      insert into admin_notices (id, phone, title, body, created_at)
      values (${`papers-${data.phone}`.slice(0, 80)}, ${data.phone}, ${"إدارة فريق حرفة"}, ${body}, ${now})
      on conflict (id) do update set body = excluded.body, created_at = excluded.created_at
    `;
    const { alertPhones } = await import("@/lib/push-dispatch.server");
    await alertPhones([data.phone], { title: "إدارة فريق حرفة", body, url: "/settings" }).catch(() => undefined);
    return { ok: true as const };
  });

export const rejectCaptainFile = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const phone = String((input as { phone?: string } | null)?.phone ?? "").replace(/\s/g, "");
    if (!/^07\d{9}$/.test(phone)) throw new Error("الرقم غير صالح");
    return { phone };
  })
  .handler(async ({ data }) => {
    const sql = await openOwner("dossiers");
    await sql`alter table captain_files add column if not exists rejected_at bigint`.catch(() => undefined);
    const now = Date.now();
    const rows = await sql<{ phone: string }>`
      update captain_files set approved_at = null, rejected_at = ${now}
      where phone = ${data.phone}
      returning phone
    `;
    if (!rows[0]) throw new Error("لا يوجد ملف لهذا الرقم");
    const body = "رفض فريق حرفة الصورة أو المستمسكات. أعد الرفع بصورة أوضح.";
    await sql`
      insert into admin_notices (id, phone, title, body, created_at)
      values (${`papers-no-${data.phone}`.slice(0, 80)}, ${data.phone}, ${"إدارة فريق حرفة"}, ${body}, ${now})
      on conflict (id) do update set body = excluded.body, created_at = excluded.created_at
    `.catch(() => undefined);
    const { alertPhones } = await import("@/lib/push-dispatch.server");
    await alertPhones([data.phone], { title: "إدارة فريق حرفة", body, url: "/settings" }).catch(() => undefined);
    return { ok: true as const };
  });

export const dropCaptainFile = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const phone = String((input as { phone?: string } | null)?.phone ?? "").replace(/\s/g, "");
    if (!/^07\d{9}$/.test(phone)) throw new Error("الرقم غير صالح");
    return { phone };
  })
  .handler(async ({ data }) => {
    const sql = await openOwner("dossiers");
    await sql`delete from captain_files where phone = ${data.phone}`;
    await sql`delete from vehicle_papers where phone = ${data.phone}`.catch(() => undefined);
    return { ok: true as const };
  });

export const pruneStorageNow = createServerFn({ method: "POST" })
  .validator(() => ({}))
  .handler(async () => {
    const sql = await openOwner("storage_prune");
    const { runStoragePrune, storageHealthReport } = await import("@/lib/storage-prune.server");
    const pruned = await runStoragePrune(sql);
    const storage = await storageHealthReport(sql);
    return { pruned, storage };
  });

export const setTrial = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { pin?: string; open?: boolean };
    return { open: row.open === true };
  })
  .handler(async ({ data }) => {
    const sql = await openOwner("trial");
    if (!TRIAL_FREE && data.open) throw new Error("التجربة المجانية أُلغيت. الدفع يبقى مفتوحاً.");
    const open = TRIAL_FREE && data.open;
    await sql`update app_control set trial_open = ${open} where id = 1`;
    return { trialOpen: open };
  });

const SAFE_RECORD_ID_RE = /^[a-z0-9_.:|-]{1,128}$/i;

export const deleteOwnerMail = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const id = String((input as { id?: string } | null)?.id ?? "").trim();
    if (!SAFE_RECORD_ID_RE.test(id)) throw new Error("معرّف الرسالة غير صالح");
    return { id };
  })
  .handler(async ({ data }) => {
    const sql = await openOwner("ownerDelete");
    const rows = await sql<{ id: string }>`
      delete from admin_notices where id = ${data.id} returning id
    `;
    if (!rows[0]) throw new Error("الرسالة غير موجودة أو حُذفت مسبقاً");
    return { ok: true as const, id: rows[0].id };
  });

export const deleteOwnerNonEssential = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = (input ?? {}) as { kind?: string; id?: string };
    const kind =
      row.kind === "trash" || row.kind === "intrusion" || row.kind === "job"
        ? row.kind
        : null;
    if (!kind) throw new Error("نوع السجل غير مسموح بالحذف");
    const id = String(row.id ?? "").trim();
    if (!SAFE_RECORD_ID_RE.test(id)) throw new Error("معرّف السجل غير صالح");
    return { kind, id };
  })
  .handler(async ({ data }) => {
    const sql = await openOwner("ownerDelete");
    if (data.kind === "trash") {
      const rows = await sql<{ id: string }>`
        delete from owner_trash where id = ${data.id} returning id
      `;
      if (!rows[0]) throw new Error("العنصر غير موجود في السلة أو حُذف مسبقاً");
      return { ok: true as const, kind: data.kind, id: rows[0].id };
    }
    if (data.kind === "intrusion") {
      const rows = await sql<{ id: string }>`
        delete from intrusions where id = ${data.id} returning id
      `;
      if (!rows[0]) throw new Error("سجل المحاولة غير موجود أو حُذف مسبقاً");
      return { ok: true as const, kind: data.kind, id: rows[0].id };
    }
    const found = await sql<{ id: string; status: string }>`
      select id, status from live_jobs where id = ${data.id} limit 1
    `;
    if (!found[0]) throw new Error("الطلب غير موجود أو حُذف مسبقاً");
    if (!["cancelled", "declined", "done"].includes(found[0].status)) {
      throw new Error("لا يمكن حذف طلب نشط أو جارٍ. ألغِ الطلب أولاً قبل حذفه.");
    }
    const holds = await sql<{ status: string }>`
      select status from wallet_holds where job_id = ${data.id} and status = 'HOLD' limit 1
    `.catch(() => []);
    if (holds[0]) {
      throw new Error("هذا الطلب مرتبط بمبلغ محجوز في المحفظة ولا يمكن حذفه حالياً.");
    }
    const disputed = await sql<{ id: string }>`
      select id from dispute_cases where order_id = ${data.id} limit 1
    `.catch(() => []);
    if (disputed[0]) {
      throw new Error("هذا الطلب مرتبط بقضية في مركز حماية الحقوق والنزاعات ولا يمكن حذفه.");
    }
    await sql`delete from job_messages where job_id = ${data.id}`.catch(() => undefined);
    await sql`delete from match_offers where order_id = ${data.id}`.catch(() => undefined);
    await sql`delete from match_state where order_id = ${data.id}`.catch(() => undefined);
    const deleted = await sql<{ id: string }>`
      delete from live_jobs where id = ${data.id} and status in ('cancelled', 'declined', 'done') returning id
    `;
    if (!deleted[0]) throw new Error("تعذر حذف الطلب الآن");
    return { ok: true as const, kind: data.kind, id: deleted[0].id };
  });

