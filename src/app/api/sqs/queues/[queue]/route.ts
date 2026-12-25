import { readJson, route, targetOf } from "@/server/http";
import { obj, queueFormParam, queueNameParam } from "@/server/routes/sqs";
import { deleteQueue, getQueue, updateQueue } from "@/server/services/sqs";
import { queueArn, queueAttributes } from "@/lib/sqs";

type Context = RouteContext<"/api/sqs/queues/[queue]">;

export const GET = route(async (request, { params }: Context) => Response.json(await getQueue(targetOf(request), queueNameParam((await params).queue))));

/** Body: `{ form }` (the Edit queue form). */
export const PUT = route(async (request, { params }: Context) => {
  const t = targetOf(request);
  const name = queueNameParam((await params).queue);
  const f = queueFormParam({ ...obj(obj(await readJson(request)).form), name, type: name.endsWith(".fifo") ? "fifo" : "standard" }, false);
  await updateQueue(t, name, { attributes: queueAttributes(f, queueArn(name, t.region), false), tags: f.tags });
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request, { params }: Context) => {
  await deleteQueue(targetOf(request), queueNameParam((await params).queue));
  return new Response(null, { status: 204 });
});
