import { route, targetOf } from "@/server/http";
import { nameParam } from "@/server/routes/secrets";
import { cancelDeletion } from "@/server/services/secrets";

/** `?name=`: Cancel deletion. */
export const POST = route(async (request) => {
  await cancelDeletion(targetOf(request), nameParam(request));
  return new Response(null, { status: 204 });
});
