import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { LegalPage } from "@/components/legal-page";
import { openReview, reviewReady, unlockReview } from "@/lib/review-access";
import { useApp } from "@/lib/store";

export const Route = createFileRoute("/review")({
  component: ReviewPage,
  head: () => ({
    meta: [
      { title: "حساب مراجعة غوغل بلاي · حرفة" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
});

function ReviewPage() {
  const register = useApp((s) => s.register);
  const setCaptain = useApp((s) => s.setCaptain);
  const setRole = useApp((s) => s.setRole);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    void reviewReady().then((row) => setOpen(row.open)).catch(() => setOpen(false));
  }, []);

  function unlock() {
    setError("");
    void unlockReview({ data: { password } })
      .then((row) => {
        if (!row.ok) {
          setError("رمز المراجعة غير صحيح.");
          return;
        }
        setPassword("");
        setOpen(true);
      })
      .catch(() => setError("رمز المراجعة غير صحيح."));
  }

  function enter(role: "customer" | "captain") {
    setError("");
    void openReview({ data: { role } }).then((row) => {
      if (!row.ok) {
        setOpen(false);
        setError("رمز المراجعة غير صحيح.");
        return;
      }
      register(row.name, row.phone);
      if (role === "captain") {
        setCaptain({
          name: row.name,
          phone: row.phone,
          tradeId: "blacksmith",
          cityId: "baghdad",
          area: "الكرادة",
          price: 25000,
          years: 5,
          bio: "حساب مراجعة",
          available: true,
          offer: 0,
          rating: 5,
          ratingCount: 3,
        });
        setRole("captain");
        void navigate({ to: "/captain" });
        return;
      }
      setRole("customer");
      void navigate({ to: "/" });
    }).catch(() => {
      setOpen(false);
      setError("رمز المراجعة غير صحيح.");
    });
  }

  return (
    <LegalPage title="حساب المراجعة" english="دخول مراجعة المتجر" mark="حرفة" updated="آخر تحديث: 3 تشرين الثاني 2026">
      {!open ? (
        <>
          <p>هذه الصفحة مقفلة. أدخل كلمة مرور المراجعة.</p>
          <label className="grid gap-1 font-bold">
            كلمة المرور
            <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" autoComplete="current-password" dir="ltr" className="h-12 rounded-xl bg-white px-3 font-normal text-[#10233d] ring-1 ring-line" />
          </label>
          {error && <p className="font-semibold text-[#9f1d1d]">{error}</p>}
          <button type="button" onClick={unlock} className="h-12 rounded-xl bg-[#123a66] font-bold text-white">دخول</button>
        </>
      ) : (
        <>
          <p>بيانات دخول المراجع موجودة في لوحة مراجعة المتجر.</p>
          {error && <p className="font-semibold text-[#9f1d1d]">{error}</p>}
          <div className="grid gap-2 sm:grid-cols-2">
            <button type="button" onClick={() => enter("customer")} className="h-12 rounded-xl bg-[#123a66] font-bold text-white">دخول الزبون</button>
            <button type="button" onClick={() => enter("captain")} className="h-12 rounded-xl bg-[#146c36] font-bold text-white">دخول الكابتن</button>
          </div>
        </>
      )}
    </LegalPage>
  );
}
