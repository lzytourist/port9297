import { HttpError, readJson, route, targetOf } from "@/server/http";
import { arnParam, obj, queueNameParam } from "@/server/routes/sqs";
import { getQueue, listSubscriptions, subscribeToTopic, unsubscribe } from "@/server/services/sqs";

type Context = RouteContext<"/api/sqs/queues/[queue]/subscriptions">;

export const GET = route(async (request, { params }: Context) => {
  const t = targetOf(request);
  const q = await getQueue(t, queueNameParam((await params).queue));
  return Response.json({ subscriptions: await listSubscriptions(t, q.arn) });
});

/** Body: `{ topicArn }`. */
export const POST = route(async (request, { params }: Context) => {
  const topicArn = arnParam(obj(await readJson(request)).topicArn, "sns", "an Amazon SNS topic");
  return Response.json(await subscribeToTopic(targetOf(request), queueNameParam((await params).queue), topicArn), { status: 201 });
});

/** `?arn=` (the subscription ARN). */
export const DELETE = route(async (request) => {
  const arn = new URL(request.url).searchParams.get("arn") ?? "";
  if (!arn.startsWith("arn:aws:sns:")) throw new HttpError(400, "InvalidParameterValue", "Choose a subscription.");
  await unsubscribe(targetOf(request), arn);
  return new Response(null, { status: 204 });
});
