import { route, targetOf } from "@/server/http";
import { deletePolicy, getPolicy, policyArnParam } from "@/server/services/iam";

// Policy ARNs contain slashes, so they travel as ?arn= rather than in the path.
const arnOf = (request: Request) => policyArnParam(new URL(request.url).searchParams.get("arn"));

export const GET = route(async (request) => {
  return Response.json(await getPolicy(targetOf(request), arnOf(request)));
});

export const DELETE = route(async (request) => {
  await deletePolicy(targetOf(request), arnOf(request));
  return new Response(null, { status: 204 });
});
