import { HttpError, route, targetOf } from "@/server/http";
import { deleteAccessKey, iamNameParam } from "@/server/services/iam";

export const DELETE = route(async (request, { params }: RouteContext<"/api/iam/users/[user]/access-keys/[key]">) => {
  const { user, key } = await params;
  if (!/^[A-Z0-9]{16,128}$/.test(key)) throw new HttpError(400, "InvalidAccessKeyId", "Invalid access key ID.");
  await deleteAccessKey(targetOf(request), iamNameParam(user), key);
  return new Response(null, { status: 204 });
});
