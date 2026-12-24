import { readJson, route, targetOf } from "@/server/http";
import { createLogGroup, listLogGroups, logGroupParam, retentionParam } from "@/server/services/logs";

export const GET = route(async (request) => {
  return Response.json({ groups: await listLogGroups(targetOf(request)) });
});

/** Body: `{ name, retentionDays? }`. */
export const POST = route(async (request) => {
  const body = await readJson<{ name?: unknown; retentionDays?: unknown }>(request);
  const name = logGroupParam(body.name);
  await createLogGroup(targetOf(request), name, retentionParam(body.retentionDays));
  return Response.json({ name }, { status: 201 });
});
