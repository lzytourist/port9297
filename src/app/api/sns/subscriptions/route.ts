import { readJson, route, targetOf } from "@/server/http";
import { obj, subscriptionFormParam, topicNameParam } from "@/server/routes/sns";
import { createSubscription, listSubscriptions } from "@/server/services/sns";
import { subscriptionAttributes } from "@/lib/sns";

/** All subscriptions, or `?topic=` (a topic name) for one topic's. */
export const GET = route(async (request) => {
  const topic = new URL(request.url).searchParams.get("topic");
  return Response.json({ subscriptions: await listSubscriptions(targetOf(request), topic ? topicNameParam(topic) : undefined) });
});

/** Body: `{ form }` (the Create subscription form). */
export const POST = route(async (request) => {
  const f = subscriptionFormParam(obj(await readJson(request)).form, true);
  return Response.json(await createSubscription(targetOf(request), f, subscriptionAttributes(f, true)), { status: 201 });
});
