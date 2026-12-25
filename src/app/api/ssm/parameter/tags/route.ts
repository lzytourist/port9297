import { HttpError, readJson, route, targetOf } from "@/server/http";
import { nameParam, obj } from "@/server/routes/ssm";
import { setTags } from "@/server/services/ssm";

/** Body: `{ tags }`: the full set of tags. */
export const PUT = route(async (request) => {
  const raw = obj(await readJson(request)).tags;
  const tags = Array.isArray(raw) ? raw.map((x) => ({ key: String(obj(x).key ?? ""), value: String(obj(x).value ?? "") })) : [];
  if (tags.length > 50 || tags.some((t) => !t.key.trim()) || new Set(tags.map((t) => t.key)).size !== tags.length)
    throw new HttpError(400, "ValidationException", "Enter a unique key for each tag (up to 50 tags).");
  await setTags(targetOf(request), nameParam(request), tags);
  return new Response(null, { status: 204 });
});
