import { route, targetOf } from "@/server/http";
import { createAccessKey, iamNameParam } from "@/server/services/iam";

/** Creates an access key. The secret is in this response only, as in AWS. */
export const POST = route(async (request, { params }: RouteContext<"/api/iam/users/[user]/access-keys">) => {
  const key = await createAccessKey(targetOf(request), iamNameParam((await params).user));
  return Response.json(key, { status: 201, headers: { "cache-control": "no-store" } });
});
