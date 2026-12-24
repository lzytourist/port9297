import { readJson, route, targetOf } from "@/server/http";
import { functionParam, listVersions, publishVersion } from "@/server/services/lambda";

type Context = RouteContext<"/api/lambda/functions/[name]/versions">;

export const GET = route(async (request, { params }: Context) => {
  const name = functionParam((await params).name);
  return Response.json({ versions: await listVersions(targetOf(request), name) });
});

/** "Publish new version". Body: `{ description }`. */
export const POST = route(async (request, { params }: Context) => {
  const name = functionParam((await params).name);
  const { description } = await readJson<{ description?: unknown }>(request);
  const text = typeof description === "string" ? description.slice(0, 256) : "";
  return Response.json(await publishVersion(targetOf(request), name, text), { status: 201 });
});
