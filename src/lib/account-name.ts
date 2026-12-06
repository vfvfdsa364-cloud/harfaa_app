/** قرار الاسم على حساب واحد: نفس الرقم ونفس الصفة لا يحملان اسمين. */
export function accountNameClash(input: { given: string; prior: string; live: boolean; revise: boolean }) {
  if (input.revise) return "ok" as const;
  const given = input.given.replace(/\s+/g, " ").trim();
  const prior = input.prior.replace(/\s+/g, " ").trim();
  if (!input.live || !prior || !given) return "ok" as const;
  if (prior !== given) return "clash" as const;
  return "same" as const;
}
