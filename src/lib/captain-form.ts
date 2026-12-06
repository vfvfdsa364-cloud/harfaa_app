export type CaptainFactInput = { id: string; name: string };
export type CaptainStored = { tradeId?: string; cityId?: string; age?: number | null };

export type CaptainFacts = {
  tradeId: string;
  cityId: string;
  age: number | null;
  gaps: string[];
};

function pickId(value: string | undefined, rows: CaptainFactInput[]) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  return rows.find((row) => row.id === raw || row.name === raw)?.id ?? "";
}

/** الحرفة والعمر من أعمدة العضو أو من نص الاستمارة. المدينة ليست شرطاً، وتُفترض بغداد. */
export function readCaptainFacts(address: string, trades: CaptainFactInput[], cities: CaptainFactInput[], stored?: CaptainStored): CaptainFacts {
  const text = String(address ?? "").replace(/\s+/g, " ").trim();
  const head = text.split("·")[0]?.trim() ?? "";
  const tradeId = pickId(stored?.tradeId, trades)
    || pickId(head, trades)
    || [...trades].filter((row) => row.name && text.includes(row.name)).sort((a, b) => b.name.length - a.name.length)[0]?.id
    || "";
  const cityId = pickId(stored?.cityId, cities)
    || [...cities].filter((row) => row.name && text.includes(row.name)).sort((a, b) => b.name.length - a.name.length)[0]?.id
    || "baghdad";
  const written = Number(stored?.age);
  const fromText = text.match(/العمر\s+(\d{1,3})/);
  const parsed = fromText ? Number(fromText[1]) : NaN;
  const age = written >= 18 && written <= 80 ? Math.round(written) : parsed >= 18 && parsed <= 80 ? Math.round(parsed) : null;
  const gaps: string[] = [];
  if (!tradeId) gaps.push("الحرفة");
  if (age == null) gaps.push("العمر");
  return { tradeId, cityId, age, gaps };
}
