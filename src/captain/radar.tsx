export function JobRadar({
  found,
  km = 50,
  nationwide = false,
  caption,
}: {
  found: boolean;
  km?: number;
  nationwide?: boolean;
  caption?: string;
}) {
  const size = nationwide ? 148 : 96 + Math.round(((km - 5) / 95) * 56);
  const line =
    caption ?? (found ? "تم العثور على طلب" : nationwide ? "جار رصد الطلب في كل العراق" : `جاري الرصد ضمن ${km} كم`);
  return (
    <div className={found ? "flex flex-col items-center rounded-3xl bg-[#0d2418] px-4 py-5 ring-1 ring-[#146c36]" : "flex flex-col items-center rounded-3xl bg-[#241418] px-4 py-5 ring-1 ring-[#c45a6a]/40"}>
      <p className={found ? "found-flash mb-3 w-full rounded-2xl px-3 py-2 text-center text-lg font-bold" : "mb-3 text-sm font-bold text-[#f0b8c4]"}>
        {line}
      </p>
      <div className="relative overflow-hidden rounded-full" style={{ width: size, height: size, background: found ? "#0d2418" : "#1a1218" }}>
        <div className={found ? "absolute inset-[12%] rounded-full ring-1 ring-[#3dca78]/70" : "absolute inset-[12%] rounded-full ring-1 ring-[#e07a86]/70"} />
        <div className={found ? "absolute inset-[28%] rounded-full ring-1 ring-[#3dca78]/45" : "absolute inset-[28%] rounded-full ring-1 ring-[#2ec4b6]/55"} />
        <div
          className="radar-sweep absolute inset-0 rounded-full"
          style={{
            background: found
              ? "conic-gradient(from 0deg, transparent 0 300deg, rgba(125,255,178,0.15) 332deg, rgba(125,255,178,0.9) 360deg)"
              : "conic-gradient(from 0deg, transparent 0 292deg, rgba(255,120,140,0.25) 328deg, rgba(46,224,208,0.9) 360deg)",
          }}
        />
        <span className={found ? "absolute top-1/2 left-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#7dffb2]" : "absolute top-1/2 left-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#e07a86] shadow-[0_0_12px_#2ec4b6]"} />
      </div>
    </div>
  );
}
