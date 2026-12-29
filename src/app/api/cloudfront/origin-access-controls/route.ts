import { HttpError, readJson, route, targetOf } from "@/server/http";
import { createOacParam, obj } from "@/server/routes/cloudfront";
import {
  createOriginAccessControl,
  deleteOriginAccessControl,
  listOriginAccessControls,
} from "@/server/services/cloudfront";

export const GET = route(async (request) => {
  const t = targetOf(request);
  return Response.json(await listOriginAccessControls(t));
});

export const POST = route(async (request) => {
  const t = targetOf(request);
  const body = await readJson<unknown>(request);
  return Response.json(await createOriginAccessControl(t, createOacParam(body)), { status: 201 });
});

export const DELETE = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!id) throw new HttpError(400, "ValidationException", "Specify an origin access control ID.");
  await deleteOriginAccessControl(t, id);
  return Response.json({ ok: true });
});
