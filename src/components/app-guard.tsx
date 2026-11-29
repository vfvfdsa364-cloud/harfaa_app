import { Component, type ReactNode } from "react";
import { freshOpen } from "@/lib/fresh-load";
import { reportFault } from "@/lib/faults";

type State = { failed: boolean; message: string };

export class AppGuard extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false, message: "" };

  static getDerivedStateFromError(error: Error): State {
    return { failed: true, message: error?.message || "تعطل غير متوقع" };
  }

  componentDidCatch(error: Error) {
    const message = error?.message || "تعطل غير متوقع";
    void reportFault({ data: { message, path: window.location.pathname } }).catch(() => undefined);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 text-center text-ink">
        <p className="text-sm font-bold text-[#146c36]">حرفة</p>
        <h1 className="mt-3 text-2xl font-bold">تعذر فتح هذه الشاشة</h1>
        <p className="mt-2 text-sm leading-6 text-stone">التطبيق لم يتوقف كله. أعد الفتح، ووصل البلاغ إلى لوحة فريق حرفة.</p>
        <button type="button" onClick={() => void freshOpen()} className="mt-4 h-12 rounded-2xl bg-[#146c36] px-5 font-bold text-white">
          افتح من جديد
        </button>
      </main>
    );
  }
}
