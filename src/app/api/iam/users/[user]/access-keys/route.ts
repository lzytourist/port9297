import { readJson, route, targetOf } from "@/server/http";
import { createAccessKey, descriptionParam, iamNameParam } from "@/server/services/iam";

/** Creates an access key. Body: `{ description? }`. The secret is in this response only, as in AWS. */
export const POST = route(async (request, { params }: RouteContext<"/api/iam/users/[user]/access-keys">) => {
  const { description } = await readJson<{ description?: unknown }>(request);
  const key = await createAccessKey(targetOf(request), iamNameParam((await params).user), descriptionParam(description, 256));
  return Response.json(key, { status: 201, headers: { "cache-control": "no-store" } });
});
