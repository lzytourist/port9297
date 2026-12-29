import { readJson, route, targetOf } from "@/server/http";
import { registerTaskDefParam } from "@/server/routes/containers";
import {
  listTaskDefinitionFamilies,
  listTaskDefinitions,
  registerTaskDefinition,
} from "@/server/services/ecs";

export const GET = route(async (request) => {
  const t = targetOf(request);
  const family = new URL(request.url).searchParams.get("family")?.trim() || undefined;
  if (family) {
    return Response.json({ revisions: await listTaskDefinitions(t, family) });
  }
  const [families, revisions] = await Promise.all([
    listTaskDefinitionFamilies(t),
    listTaskDefinitions(t),
  ]);
  return Response.json({ families, revisions });
});

export const POST = route(async (request) => {
  const body = await readJson<unknown>(request);
  return Response.json(await registerTaskDefinition(targetOf(request), registerTaskDefParam(body)), { status: 201 });
});
