export function livePullSql(
  data: { phone: string; tradeId: string; cityId: string; wide: string; since: number },
  cutoff: number,
) {
  const branches: string[] = [];
  const params: unknown[] = [];
  const add = (clause: string, values: unknown[]) => {
    let index = 0;
    branches.push(
      clause.replace(/\?/g, () => {
        params.push(values[index]);
        index += 1;
        return `$${params.length}`;
      }),
    );
  };
  const fresh = "(status in ('new', 'accepted') or updated_at > ?::bigint)";
  if (data.phone) {
    add(
      `select payload, updated_at from live_jobs where phone = ? and (?::bigint = 0 or updated_at > ?::bigint) and ${fresh}`,
      [data.phone, data.since, data.since, cutoff],
    );
    add(
      `select payload, updated_at from live_jobs where owner_phone = ? and owner_phone <> phone and (?::bigint = 0 or updated_at > ?::bigint) and ${fresh}`,
      [data.phone, data.since, data.since, cutoff],
    );
  }
  if (data.tradeId) {
    if (data.wide === "1") {
      add(
        `select payload, updated_at from live_jobs where trade_id = ? and (?::bigint = 0 or updated_at > ?::bigint) and ${fresh}`,
        [data.tradeId, data.since, data.since, cutoff],
      );
    } else {
      add(
        `select payload, updated_at from live_jobs where trade_id = ? and city_id = ? and (?::bigint = 0 or updated_at > ?::bigint) and ${fresh}`,
        [data.tradeId, data.cityId, data.since, data.since, cutoff],
      );
    }
  }
  if (!branches.length) return null;
  return {
    text: `select payload from (${branches.join(" union ")}) found order by updated_at desc limit 40`,
    params,
  };
}
