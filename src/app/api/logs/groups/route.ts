import { readJson, route, targetOf } from "@/server/http";
import { createLogGroupParam, logGroupParam } from "@/server/routes/logs";
import { createLogGroup, deleteLogGroup, listLogGroups } from "@/server/services/logs";

export const GET = route(async (request) => Response.json({ groups: await listLogGroups(targetOf(request)) }));

/** Create log group. Body: `{ name, retentionDays?, logClass, kmsKeyId?, deletionProtection, tags }`. */
export const POST = route(async (request) => {
  await createLogGroup(targetOf(request), createLogGroupParam(await readJson(request)));
  return new Response(null, { status: 201 });
});

/** `?name=`: deletes one log group. */
export const DELETE = route(async (request) => {
  await deleteLogGroup(targetOf(request), logGroupParam(new URL(request.url).searchParams.get("name")));
  return new Response(null, { status: 204 });
});
