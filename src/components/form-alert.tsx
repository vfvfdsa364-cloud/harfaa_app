import { formWarn } from "@/lib/form-warn";

export function FormAlert({ text }: { text: string }) {
  const body = formWarn(text);
  if (!body) return null;
  return (
    <p role="alert" className="rounded-2xl bg-[#9f1d1d] px-4 py-3 text-sm font-bold leading-6 text-white">
      {body}
    </p>
  );
}
