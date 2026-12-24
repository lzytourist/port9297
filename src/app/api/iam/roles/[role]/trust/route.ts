import { readJson, route, targetOf } from "@/server/http";
import { parsePolicyDocument } from "@/server/routes/iam";
import { iamNameParam, updateTrustPolicy } from "@/server/services/iam";

/** "Edit trust policy". Body: `{ document }` as text. */
export const PUT = route(async (request, { params }: RouteContext<"/api/iam/roles/[role]/trust">) => {
  const { document } = await readJson<{ document?: unknown }>(request);
  await updateTrustPolicy(targetOf(request), iamNameParam((await params).role), parsePolicyDocument(document, true));
  return new Response(null, { status: 204 });
});
