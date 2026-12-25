import { route, targetOf } from "@/server/http";
import { nameParam } from "@/server/routes/secrets";
import { promoteReplica } from "@/server/services/secrets";

/** `?name=`, in the replica's Region: Promote to standalone secret. */
export const POST = route(async (request) => {
  await promoteReplica(targetOf(request), nameParam(request));
  return new Response(null, { status: 204 });
});
