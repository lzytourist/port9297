import { HttpError, readJson, route, targetOf } from "@/server/http";
import { cfFunctionParam, obj } from "@/server/routes/cloudfront";
import {
  createFunction,
  deleteFunction,
  getFunction,
  listFunctions,
  publishFunction,
  testFunction,
  updateFunction,
} from "@/server/services/cloudfront";

const str = (v: unknown) => (typeof v === "string" ? v : "");

export const GET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const name = url.searchParams.get("name")?.trim();
  if (name) {
    const stage = url.searchParams.get("stage") === "LIVE" ? "LIVE" : "DEVELOPMENT";
    return Response.json(await getFunction(t, name, stage));
  }
  return Response.json(await listFunctions(t));
});

export const POST = route(async (request) => {
  const t = targetOf(request);
  const body = await readJson<unknown>(request);
  return Response.json(await createFunction(t, cfFunctionParam(body)), { status: 201 });
});

export const PATCH = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  const kind = str(body.kind);
  const name = str(body.name).trim();
  if (!name) throw new HttpError(400, "ValidationException", "Specify a function name.");

  if (kind === "update") {
    return Response.json(await updateFunction(t, cfFunctionParam(body)));
  }
  if (kind === "publish") {
    return Response.json(await publishFunction(t, name));
  }
  if (kind === "test") {
    const stage = body.stage === "LIVE" ? "LIVE" : "DEVELOPMENT";
    const eventJson = str(body.eventJson);
    if (!eventJson.trim()) throw new HttpError(400, "ValidationException", "Provide a JSON event object.");
    return Response.json(await testFunction(t, { name, stage, eventJson }));
  }
  throw new HttpError(400, "ValidationException", "Unknown function action.");
});

export const DELETE = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  const name = str(body.name).trim();
  if (!name) throw new HttpError(400, "ValidationException", "Specify a function name.");
  await deleteFunction(t, name);
  return Response.json({ ok: true });
});
