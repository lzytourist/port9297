import { readJson, route, targetOf } from "@/server/http";
import { obj, topicFormParam } from "@/server/routes/sns";
import { createTopic, listTopics } from "@/server/services/sns";
import { topicArn, topicAttributes } from "@/lib/sns";

export const GET = route(async (request) => Response.json({ topics: await listTopics(targetOf(request)) }));

/** Body: `{ form }` (the Create topic form). */
export const POST = route(async (request) => {
  const t = targetOf(request);
  const f = topicFormParam(obj(await readJson(request)).form, true);
  const result = await createTopic(t, { name: f.name, attributes: topicAttributes(f, topicArn(f.name, t.region), true), tags: f.tags });
  return Response.json(result, { status: 201 });
});
