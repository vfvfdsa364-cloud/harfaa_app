import { createFileRoute } from "@tanstack/react-router";
import { CaptainJobDetail } from "@/captain";

export const Route = createFileRoute("/captain/j/$id")({
  component: JobRoute,
});

function JobRoute() {
  const { id } = Route.useParams();
  return <CaptainJobDetail id={id} />;
}
