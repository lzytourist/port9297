import { HttpError, readJson, route, targetOf } from "@/server/http";
import { arnParam, obj, queueNameParam } from "@/server/routes/sqs";
import { cancelMoveTask, getQueue, listMoveTasks, startMoveTask } from "@/server/services/sqs";

type Context = RouteContext<"/api/sqs/queues/[queue]/redrive">;

/** The queue's (as a dead-letter queue) recent redrive tasks. */
export const GET = route(async (request, { params }: Context) => {
  const t = targetOf(request);
  const q = await getQueue(t, queueNameParam((await params).queue));
  return Response.json({ tasks: await listMoveTasks(t, q.arn) });
});

/** Body: `{ destinationArn?, maxPerSecond? }`. Without a destination, messages go back to their source queues. */
export const POST = route(async (request, { params }: Context) => {
  const t = targetOf(request);
  const q = await getQueue(t, queueNameParam((await params).queue));
  const body = obj(await readJson(request));
  const destinationArn = body.destinationArn ? arnParam(body.destinationArn, "sqs", "a destination queue") : undefined;
  let maxPerSecond: number | undefined;
  if (body.maxPerSecond !== undefined && body.maxPerSecond !== null) {
    maxPerSecond = Number(body.maxPerSecond);
    if (!Number.isInteger(maxPerSecond) || maxPerSecond < 1 || maxPerSecond > 500) throw new HttpError(400, "InvalidParameterValue", "Maximum messages per second must be 1 to 500.");
  }
  return Response.json(await startMoveTask(t, { sourceArn: q.arn, destinationArn, maxPerSecond }), { status: 201 });
});

/** `?handle=` cancels a running task. */
export const DELETE = route(async (request) => {
  const handle = new URL(request.url).searchParams.get("handle");
  if (!handle) throw new HttpError(400, "InvalidParameterValue", "Choose a redrive task.");
  return Response.json(await cancelMoveTask(targetOf(request), handle));
});
