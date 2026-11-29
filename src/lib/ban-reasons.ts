export const BAN_REASONS = [
  ["abuse", "إساءة أو تهديد"],
  ["fraud", "احتيال أو تلاعب بالسعر"],
  ["fake", "طلب وهمي أو مستمسك مزور"],
  ["noshow", "عدم الحضور المتكرر"],
  ["danger", "خطر على الطرف الآخر"],
] as const;

export function banLabel(id: string) {
  return BAN_REASONS.find(([key]) => key === id)?.[1] ?? "مخالفة";
}
