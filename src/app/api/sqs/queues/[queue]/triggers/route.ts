import { HttpError, readJson, route, targetOf } from "@/server/http";
import { arnParam, obj, queueNameParam } from "@/server/routes/sqs";
import { addTrigger, deleteTrigger, getQueue, listTriggers } from "@/server/services/sqs";

type Context = RouteContext<"/api/sqs/queues/[queue]/triggers">;

export const GET = route(async (request, { params }: Context) => {
  const t = targetOf(request);
  const q = await getQueue(t, queueNameParam((await params).queue));
  return Response.json({ triggers: await listTriggers(t, q.arn) });
});

/** Body: `{ functionArn }`. */
export const POST = route(async (request, { params }: Context) => {
  const t = targetOf(request);
  const functionArn = arnParam(obj(await readJson(request)).functionArn, "lambda", "a Lambda function");
  const q = await getQueue(t, queueNameParam((await params).queue));
  return Response.json(await addTrigger(t, q.arn, functionArn), { status: 201 });
});

/** `?uuid=` (the event source mapping). */
export const DELETE = route(async (request) => {
  const uuid = new URL(request.url).searchParams.get("uuid") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(uuid)) throw new HttpError(400, "InvalidParameterValue", "Choose a Lambda trigger.");
  await deleteTrigger(targetOf(request), uuid);
  return new Response(null, { status: 204 });
});
