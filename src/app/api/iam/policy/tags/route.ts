import { readJson, route, targetOf } from "@/server/http";
import { listTags, replaceTags, tagsParam } from "@/server/services/iam";
import { arnOf } from "../shared";

export const GET = route(async (request) => Response.json({ tags: await listTags(targetOf(request), "policy", arnOf(request)) }));

/** Replaces the policy's tags. Body: `{ tags }`. */
export const PUT = route(async (request) => {
  const { tags } = await readJson<{ tags?: unknown }>(request);
  await replaceTags(targetOf(request), "policy", arnOf(request), tagsParam(tags));
  return new Response(null, { status: 204 });
});
