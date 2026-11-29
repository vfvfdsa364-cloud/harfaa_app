import { createFileRoute } from "@tanstack/react-router";
import { CaptainJobs } from "@/captain";

export const Route = createFileRoute("/captain/jobs")({
  component: CaptainJobs,
});
