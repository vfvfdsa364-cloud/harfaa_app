export function deskAllowsDevice(
  rows: { approved_at: number | null; rejected_at: number | null; device_hash: string }[],
  keyHash: string,
) {
  if (!keyHash) return false;
  return rows.some(
    (row) =>
      Number(row.approved_at) > 0 &&
      !(Number(row.rejected_at) > Number(row.approved_at)) &&
      row.device_hash === keyHash,
  );
}
