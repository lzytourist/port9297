import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj, stackIdQuery, updateStackParam } from "@/server/routes/cloudformation";
import { deleteStack, getStack, runStackAction, updateStack } from "@/server/services/cloudformation";

export const GET = route(async (request) => Response.json(await getStack(targetOf(request), stackIdQuery(request))));

export const PUT = route(async (request) => {
  const body = await readJson<unknown>(request);
  return Response.json(await updateStack(targetOf(request), updateStackParam(body)));
});

export const POST = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : stackIdQuery(request);
  const action = body.action;
  if (action === "termination-protection") {
    await runStackAction(t, { id, action, enabled: body.enabled === true });
    return new Response(null, { status: 204 });
  }
  if (action === "cancel-update" || action === "continue-rollback" || action === "rollback") {
    await runStackAction(t, { id, action });
    return new Response(null, { status: 204 });
  }
  throw new HttpError(400, "ValidationError", "Unsupported stack action.");
});

export const DELETE = route(async (request) => {
  const id = stackIdQuery(request);
  const rawRetain = new URL(request.url).searchParams.get("retain") ?? "";
  const retainResources = rawRetain ? rawRetain.split(",").map((s) => s.trim()).filter(Boolean) : undefined;
  await deleteStack(targetOf(request), { id, retainResources });
  return new Response(null, { status: 204 });
});
