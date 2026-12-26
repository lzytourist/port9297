import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj, tagsParam } from "@/server/routes/ec2";
import { setTags } from "@/server/services/ec2";

/** Manage tags. `?id=` any EC2 resource ID (instance, AMI, security group, key pair). Body: `{ tags }`. */
export const PUT = route(async (request) => {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^(i|ami|sg|key|vol|snap)-[0-9a-f]{1,32}$/.test(id)) throw new HttpError(400, "ValidationException", "Choose a resource.");
  await setTags(targetOf(request), id, tagsParam(obj(await readJson(request)).tags));
  return new Response(null, { status: 204 });
});
