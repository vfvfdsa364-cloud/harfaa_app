import { useEffect } from "react";
import { useApp } from "@/lib/store";

export function HydrateStore() {
  useEffect(() => {
    try {
      void Promise.resolve(useApp.persist.rehydrate()).catch(() => undefined);
    } catch {
      /* بيانات تالفة على الهاتف لا توقف التطبيق */
    }
  }, []);
  return null;
}
