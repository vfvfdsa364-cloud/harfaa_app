export function waHref(phone: string | null, text: string) {
  const body = encodeURIComponent(text);
  if (!phone) return `https://wa.me/?text=${body}`;
  const digits = phone.replace(/\D/g, "");
  const intl = digits.startsWith("0") ? `964${digits.slice(1)}` : digits;
  return `https://wa.me/${intl}?text=${body}`;
}
