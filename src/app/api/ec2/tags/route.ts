import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj, tagsParam } from "@/server/routes/ec2";
import { setTags } from "@/server/services/ec2";
import { TAGGABLE } from "@/lib/vpc";

/** Manage tags. `?id=` any EC2 or VPC resource ID. Body: `{ tags }`. */
export const PUT = route(async (request) => {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!TAGGABLE.test(id)) throw new HttpError(400, "ValidationException", "Choose a resource.");
  await setTags(targetOf(request), id, tagsParam(obj(await readJson(request)).tags));
  return new Response(null, { status: 204 });
});
