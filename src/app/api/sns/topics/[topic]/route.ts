import { readJson, route, targetOf } from "@/server/http";
import { obj, topicFormParam, topicNameParam } from "@/server/routes/sns";
import { deleteTopic, getTopic, updateTopic } from "@/server/services/sns";
import { topicArn, topicAttributes, topicTypeOf } from "@/lib/sns";

type Context = RouteContext<"/api/sns/topics/[topic]">;

export const GET = route(async (request, { params }: Context) => Response.json(await getTopic(targetOf(request), topicNameParam((await params).topic))));

/** Body: `{ form }` (the Edit topic form). */
export const PUT = route(async (request, { params }: Context) => {
  const t = targetOf(request);
  const name = topicNameParam((await params).topic);
  const f = topicFormParam({ ...obj(obj(await readJson(request)).form), name, type: topicTypeOf(name) }, false);
  await updateTopic(t, name, { attributes: topicAttributes(f, topicArn(name, t.region), false), tags: f.tags });
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request, { params }: Context) => {
  await deleteTopic(targetOf(request), topicNameParam((await params).topic));
  return new Response(null, { status: 204 });
});
