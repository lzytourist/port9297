import { readJson, route, targetOf } from "@/server/http";
import { obj, queueFormParam } from "@/server/routes/sqs";
import { createQueue, listQueues } from "@/server/services/sqs";
import { queueArn, queueAttributes } from "@/lib/sqs";

/** Queues with their counts. `?prefix=` filters by name prefix. */
export const GET = route(async (request) => {
  const prefix = new URL(request.url).searchParams.get("prefix") ?? undefined;
  return Response.json({ queues: await listQueues(targetOf(request), prefix) });
});

/** Body: `{ form }` (the Create queue form). */
export const POST = route(async (request) => {
  const t = targetOf(request);
  const f = queueFormParam(obj(await readJson(request)).form, true);
  const result = await createQueue(t, { name: f.name, attributes: queueAttributes(f, queueArn(f.name, t.region), true), tags: f.tags });
  return Response.json(result, { status: 201 });
});
