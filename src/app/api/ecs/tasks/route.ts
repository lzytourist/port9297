import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj, runTaskParam } from "@/server/routes/containers";
import { runTask, stopTask } from "@/server/services/ecs";

export const POST = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  if (body.action === "run") {
    return Response.json(await runTask(t, runTaskParam(body)), { status: 201 });
  }
  if (body.action === "stop") {
    const cluster = typeof body.cluster === "string" ? body.cluster.trim() : "";
    const task = typeof body.task === "string" ? body.task.trim() : "";
    if (!cluster || !task) throw new HttpError(400, "ValidationException", "Specify cluster and task ARN.");
    await stopTask(t, {
      cluster,
      task,
      reason: typeof body.reason === "string" ? body.reason.trim() || undefined : undefined,
    });
    return new Response(null, { status: 204 });
  }
  throw new HttpError(400, "ValidationException", 'Specify action "run" or "stop".');
});
