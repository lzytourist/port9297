import { readJson, route, targetOf } from "@/server/http";
import { arnParam, obj, textParam } from "@/server/routes/sfn";
import { deleteVersion, listVersions, publishVersion } from "@/server/services/sfn";

export const GET = route(async (request) => Response.json({ versions: await listVersions(targetOf(request), arnParam(request)) }));

/** Body: `{ description }`: publishes the current revision as a version. */
export const POST = route(async (request) => {
  const description = textParam(obj(await readJson(request)).description, "description", 256);
  return Response.json({ arn: await publishVersion(targetOf(request), arnParam(request), description) }, { status: 201 });
});

/** `?arn=` of the version. */
export const DELETE = route(async (request) => {
  await deleteVersion(targetOf(request), arnParam(request, "arn", "a version"));
  return new Response(null, { status: 204 });
});
