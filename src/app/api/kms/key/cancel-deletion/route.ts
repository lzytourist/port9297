import { route, targetOf } from "@/server/http";
import { keyIdParam } from "@/server/routes/kms";
import { cancelDeletion } from "@/server/services/kms";

/** Cancel key deletion: the key comes back disabled. */
export const POST = route(async (request) => {
  await cancelDeletion(targetOf(request), keyIdParam(request));
  return new Response(null, { status: 204 });
});
