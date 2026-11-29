import { useState } from "react";

/** خريطة ويز لا تُحمَّل إلا إذا طلبها المستخدم، حتى يبقى الاتصال خفيفاً. */
export function WazeFrame({ title, src, label }: { title: string; src: string; label: string }) {
  const [shown, setShown] = useState("");
  if (!shown) {
    return (
      <button
        type="button"
        onClick={() => setShown(src)}
        className="mt-2 flex h-12 w-full items-center justify-center rounded-xl bg-[#123a66] font-bold text-white"
      >
        {label}
      </button>
    );
  }
  return <iframe title={title} src={shown} className="mt-2 h-56 w-full rounded-2xl border-0" />;
}
