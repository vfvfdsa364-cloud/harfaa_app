import { createFileRoute } from "@tanstack/react-router";
import { CaptainEarn } from "@/captain";

export const Route = createFileRoute("/captain/earn")({
  component: CaptainEarn,
});
