import { readJson, route, targetOf } from "@/server/http";
import { createHealthCheckParam } from "@/server/routes/route53";
import { createHealthCheck, listHealthChecks } from "@/server/services/route53";

export const GET = route(async (request) =>
  Response.json({ healthChecks: await listHealthChecks(targetOf(request)) }),
);

export const POST = route(async (request) => {
  const body = await readJson<unknown>(request);
  return Response.json(await createHealthCheck(targetOf(request), createHealthCheckParam(body)), { status: 201 });
});
