import { banLabel } from "@/lib/ban-reasons";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export async function banReason(sql: Sql, phone: string) {
  const clean = phone.replace(/\s/g, "");
  if (!/^07\d{9}$/.test(clean)) return "";
  const rows = await sql<{ reason: string }>`select reason from user_bans where phone = ${clean} limit 1`;
  return rows[0]?.reason ?? "";
}

export async function assertCanUse(sql: Sql, ...phones: string[]) {
  for (const phone of phones) {
    const reason = await banReason(sql, phone);
    if (reason) throw new Error(`محظور: ${banLabel(reason)}`);
  }
}
