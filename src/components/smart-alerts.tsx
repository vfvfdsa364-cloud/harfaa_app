import { useEffect, useRef } from "react";
import { notice } from "@/lib/notice";
import { playApproved } from "@/lib/chime";
import { useApp } from "@/lib/store";

export function SmartAlerts() {
  const smart = useApp((s) => s.smartNotify);
  const role = useApp((s) => s.role);
  const requests = useApp((s) => s.requests);
  const jobs = useApp((s) => s.captainJobs);
  const seen = useRef(new Map<string, string>());

  useEffect(() => {
    if (!smart) return;
    const rows = role === "captain"
      ? jobs.map((job) => ({ id: job.id, key: `${job.status}:${job.stage ?? ""}`, kind: "captain" as const, status: job.status, stage: job.stage ?? "" }))
      : requests.map((req) => ({ id: req.id, key: `${req.status}:${req.stage ?? ""}`, kind: "customer" as const, status: req.status, stage: req.stage ?? "" }));
    for (const row of rows) {
      const prev = seen.current.get(row.id);
      seen.current.set(row.id, row.key);
      if (prev == null || prev === row.key) continue;
      playApproved();
      if (row.kind === "customer" && row.status === "accepted" && row.stage === "offer") notice("الكابتن وافق. اختَر المبلغ.", "ok");
      else if (row.kind === "customer" && row.stage === "go") notice("تم الاتفاق. الكابتن في الطريق.", "ok");
      else if (row.kind === "customer" && (row.stage === "arrived" || row.status === "arrived")) notice("الكابتن وصل.", "ok");
      else if (row.kind === "captain" && row.stage === "ask") notice("الزبون وافق على السعر. أكّد الاتفاق.", "ok");
    }
  }, [smart, role, requests, jobs]);

  return null;
}
