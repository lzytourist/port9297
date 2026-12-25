import { readJson, route, targetOf } from "@/server/http";
import { obj, subscriptionArnParam, subscriptionFormParam } from "@/server/routes/sns";
import { deleteSubscription, getSubscription, updateSubscription } from "@/server/services/sns";
import { subscriptionAttributes } from "@/lib/sns";

type Context = RouteContext<"/api/sns/subscriptions/[arn]">;

export const GET = route(async (request, { params }: Context) => Response.json(await getSubscription(targetOf(request), subscriptionArnParam(decodeURIComponent((await params).arn)))));

/** Body: `{ form }` (the Edit subscription form; topic, protocol and endpoint come from the subscription). */
export const PUT = route(async (request, { params }: Context) => {
  const t = targetOf(request);
  const arn = subscriptionArnParam(decodeURIComponent((await params).arn));
  const current = await getSubscription(t, arn);
  const f = subscriptionFormParam({ ...obj(obj(await readJson(request)).form), topicArn: current.topicArn, protocol: current.protocol, endpoint: current.endpoint }, false);
  await updateSubscription(t, arn, subscriptionAttributes(f, false));
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request, { params }: Context) => {
  await deleteSubscription(targetOf(request), subscriptionArnParam(decodeURIComponent((await params).arn)));
  return new Response(null, { status: 204 });
});
