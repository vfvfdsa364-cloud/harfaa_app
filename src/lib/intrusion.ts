import { createServerFn } from "@tanstack/react-start";

export const ownerIntrusions = createServerFn({ method: "POST" })
  .validator(() => ({}))
  .handler(async () => {
    const { listIntrusions } = await import("@/lib/intrusion.server");
    return listIntrusions();
  });
