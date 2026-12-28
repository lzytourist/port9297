import { HttpError, readJson, route, targetOf } from "@/server/http";
import { createChangeSetParam, obj, stackIdQuery } from "@/server/routes/cloudformation";
import { createChangeSet, deleteChangeSet, executeChangeSet, getChangeSet, listChangeSets } from "@/server/services/cloudformation";

export const GET = route(async (request) => {
  const t = targetOf(request);
  const stackId = stackIdQuery(request, "stackId");
  const name = new URL(request.url).searchParams.get("name")?.trim();
  if (name) return Response.json(await getChangeSet(t, stackId, name));
  return Response.json({ changeSets: await listChangeSets(t, stackId) });
});

export const POST = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  if (body.action === "execute") {
    const stackId = typeof body.stackId === "string" ? body.stackId.trim() : "";
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!stackId || !name) throw new HttpError(400, "ValidationError", "Specify stackId and change set name.");
    await executeChangeSet(t, stackId, name);
    return new Response(null, { status: 204 });
  }
  return Response.json(await createChangeSet(t, createChangeSetParam(body)), { status: 201 });
});

export const DELETE = route(async (request) => {
  const stackId = stackIdQuery(request, "stackId");
  const name = new URL(request.url).searchParams.get("name")?.trim() ?? "";
  if (!name) throw new HttpError(400, "ValidationError", "Specify a change set name.");
  await deleteChangeSet(targetOf(request), stackId, name);
  return new Response(null, { status: 204 });
});
