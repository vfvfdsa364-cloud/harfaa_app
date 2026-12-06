export function duePull(now: number, last: number, gap = 1500) {
  return last === 0 || now - last >= gap;
}
