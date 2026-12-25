import { readJson, route, targetOf } from "@/server/http";
import { keyIdParam, replicaParam } from "@/server/routes/kms";
import { replicateKey } from "@/server/services/kms";

/** Body: `{ regions, alias, description, tags, policy }` (Create new replica keys). */
export const POST = route(async (request) => {
  const t = targetOf(request);
  await replicateKey(t, keyIdParam(request), replicaParam(await readJson(request), t.region));
  return new Response(null, { status: 201 });
});
