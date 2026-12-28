import { HttpError, readJson, route, targetOf } from "@/server/http";
import { createParameterGroupParam, kindParam, modifyParametersParam, obj } from "@/server/routes/rds";
import {
  createParameterGroup,
  deleteParameterGroup,
  getParameterGroup,
  listParameterGroups,
  modifyParameterGroup,
  resetParameterGroup,
} from "@/server/services/rds-extras";

export const GET = route(async (request) => {
  const t = targetOf(request);
  const params = new URL(request.url).searchParams;
  const name = params.get("name")?.trim();
  const kind = params.get("kind");
  if (name && kind) {
    return Response.json(await getParameterGroup(t, { kind: kindParam(kind), name }));
  }
  return Response.json({ parameterGroups: await listParameterGroups(t) });
});

export const POST = route(async (request) => {
  const body = await readJson<unknown>(request);
  await createParameterGroup(targetOf(request), createParameterGroupParam(body));
  return new Response(null, { status: 201 });
});

export const PUT = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  if (body.action === "reset") {
    const kind = kindParam(body.kind);
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) throw new HttpError(400, "ValidationException", "Specify a parameter group name.");
    const parameterNames = Array.isArray(body.parameterNames)
      ? body.parameterNames.filter((x): x is string => typeof x === "string")
      : undefined;
    await resetParameterGroup(t, { kind, name, parameterNames });
    return new Response(null, { status: 204 });
  }
  await modifyParameterGroup(t, modifyParametersParam(body));
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  const params = new URL(request.url).searchParams;
  const kind = kindParam(params.get("kind"));
  const name = params.get("name")?.trim() ?? "";
  if (!name || name.startsWith("default.")) throw new HttpError(400, "ValidationException", "Specify a custom parameter group to delete.");
  await deleteParameterGroup(targetOf(request), { kind, name });
  return new Response(null, { status: 204 });
});
