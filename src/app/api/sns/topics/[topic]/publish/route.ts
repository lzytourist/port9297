import { readJson, route, targetOf } from "@/server/http";
import { obj, publishParam, topicNameParam } from "@/server/routes/sns";
import { getTopic, publish } from "@/server/services/sns";

type Context = RouteContext<"/api/sns/topics/[topic]/publish">;

/** Body: `{ message }` (the Publish message form). */
export const POST = route(async (request, { params }: Context) => {
  const t = targetOf(request);
  const name = topicNameParam((await params).topic);
  const topic = await getTopic(t, name);
  const m = publishParam(obj(await readJson(request)).message, { type: topic.type, contentBasedDeduplication: topic.attributes.ContentBasedDeduplication === "true" });
  return Response.json(await publish(t, name, m));
});
