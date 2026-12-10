import { createFileRoute, Link } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { UserProfilePanel } from "@/components/user-profile-panel";

export const Route = createFileRoute("/profile")({
  component: ProfilePage,
});

function ProfilePage() {
  return (
    <Shell>
      <div className="mx-auto grid max-w-2xl gap-3 pb-4">
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#f4f8fc] px-3.5 py-2.5 text-xs ring-1 ring-[#8eb4d4]">
          <span className="font-bold text-[#10233d]">أصبح الملف الشخصي مدمجاً مباشرة داخل الإعدادات.</span>
          <Link to="/settings" className="harfaa-tap shrink-0 rounded-xl bg-[#146c36] px-3 py-1.5 font-bold text-white">
            فتح الإعدادات
          </Link>
        </div>
        <UserProfilePanel />
      </div>
    </Shell>
  );
}
