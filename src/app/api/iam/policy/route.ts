import { route, targetOf } from "@/server/http";
import { deletePolicy, getPolicy, versionIdParam } from "@/server/services/iam";
import { arnOf } from "./shared";

/** `?arn=&version=`: the policy with the given (or default) version's document. */
export const GET = route(async (request) => {
  const version = new URL(request.url).searchParams.get("version");
  return Response.json(await getPolicy(targetOf(request), arnOf(request), version ? versionIdParam(version) : undefined));
});

export const DELETE = route(async (request) => {
  await deletePolicy(targetOf(request), arnOf(request));
  return new Response(null, { status: 204 });
});
