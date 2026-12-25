import { readJson, route, targetOf } from "@/server/http";
import { logGroupParam, obj, subscriptionParam } from "@/server/routes/logs";
import { deleteSubscriptionFilter, putSubscriptionFilter } from "@/server/services/logs";

/** Body: `{ group, filter: { name, pattern, destinationArn, roleArn?, distribution? } }`. */
export const POST = route(async (request) => {
  const body = obj(await readJson(request));
  await putSubscriptionFilter(targetOf(request), logGroupParam(body.group), subscriptionParam(body.filter));
  return new Response(null, { status: 201 });
});

/** `?group=&filter=`. */
export const DELETE = route(async (request) => {
  const p = new URL(request.url).searchParams;
  await deleteSubscriptionFilter(targetOf(request), logGroupParam(p.get("group")), p.get("filter") ?? "");
  return new Response(null, { status: 204 });
});
