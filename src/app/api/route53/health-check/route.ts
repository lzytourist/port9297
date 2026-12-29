import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj, queryParam, tagsParam } from "@/server/routes/route53";
import {
  deleteHealthCheck,
  getHealthCheck,
  getHealthCheckMetrics,
  updateHealthCheck,
} from "@/server/services/route53";

export const GET = route(async (request) => {
  const t = targetOf(request);
  const id = queryParam(request, "id", "health check ID");
  const params = new URL(request.url).searchParams;
  if (params.get("metrics") === "true") {
    const rawHours = Number(params.get("hours") ?? "1");
    const hours = Number.isFinite(rawHours) && rawHours >= 1 && rawHours <= 168 ? rawHours : 1;
    return Response.json(await getHealthCheckMetrics(t, { id, hours }));
  }
  return Response.json(await getHealthCheck(t, id));
});

export const PATCH = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  const id = (typeof body.id === "string" && body.id.trim()) || queryParam(request, "id", "health check ID");

  if (body.kind === "tags") {
    await updateHealthCheck(t, { id, kind: "tags", tags: tagsParam(body.tags) });
    return new Response(null, { status: 204 });
  }
  if (body.kind === "config") {
    await updateHealthCheck(t, {
      id,
      kind: "config",
      name: typeof body.name === "string" ? body.name : undefined,
      port: typeof body.port === "number" ? Math.round(body.port) : undefined,
      resourcePath: typeof body.resourcePath === "string" ? body.resourcePath : undefined,
      searchString: typeof body.searchString === "string" ? body.searchString : undefined,
      failureThreshold: typeof body.failureThreshold === "number" ? Math.round(body.failureThreshold) : undefined,
      inverted: typeof body.inverted === "boolean" ? body.inverted : undefined,
      disabled: typeof body.disabled === "boolean" ? body.disabled : undefined,
    });
    return new Response(null, { status: 204 });
  }
  throw new HttpError(400, "ValidationException", "Unsupported health check update kind.");
});

export const DELETE = route(async (request) => {
  await deleteHealthCheck(targetOf(request), queryParam(request, "id", "health check ID"));
  return new Response(null, { status: 204 });
});
