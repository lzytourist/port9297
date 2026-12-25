import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj, queueNameParam, sendParam } from "@/server/routes/sqs";
import { deleteMessages, getQueue, pollMessages, sendMessage } from "@/server/services/sqs";

type Context = RouteContext<"/api/sqs/queues/[queue]/messages">;

/**
 * Body `{ send: message }` sends a message; `{ poll: { seconds, max } }` polls for messages
 * (1 to 60 seconds, up to 100 messages), as "Poll for messages" does.
 */
export const POST = route(async (request, { params }: Context) => {
  const t = targetOf(request);
  const name = queueNameParam((await params).queue);
  const body = obj(await readJson(request));
  if (body.poll) {
    const p = obj(body.poll);
    const seconds = Number(p.seconds);
    const max = Number(p.max);
    if (!(seconds >= 1 && seconds <= 60) || !(max >= 1 && max <= 100)) {
      throw new HttpError(400, "InvalidParameterValue", "Polling duration must be 1 to 60 seconds, and maximum message count 1 to 100.");
    }
    return Response.json({ messages: await pollMessages(t, name, { seconds: Math.round(seconds), max: Math.round(max) }) });
  }
  const q = await getQueue(t, name);
  const message = sendParam(body.send, { type: q.type, contentBasedDeduplication: q.contentBasedDeduplication, maxSizeBytes: Number(q.attributes.MaximumMessageSize ?? 1048576) });
  return Response.json(await sendMessage(t, name, message), { status: 201 });
});

/** Body: `{ receiptHandles }`. */
export const DELETE = route(async (request, { params }: Context) => {
  const handles = obj(await readJson(request)).receiptHandles;
  if (!Array.isArray(handles) || !handles.length || handles.some((h) => typeof h !== "string")) throw new HttpError(400, "InvalidParameterValue", "Choose messages to delete.");
  return Response.json(await deleteMessages(targetOf(request), queueNameParam((await params).queue), handles as string[]));
});
