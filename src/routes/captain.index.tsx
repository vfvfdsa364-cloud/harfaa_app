import { createFileRoute } from "@tanstack/react-router";
import { CaptainHome } from "@/captain";

export const Route = createFileRoute("/captain/")({
  component: CaptainHome,
});
