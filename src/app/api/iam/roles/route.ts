import { HttpError, readJson, route, targetOf } from "@/server/http";
import { createRole, iamNameParam, listRoles, serviceTrustPolicy } from "@/server/services/iam";
import { optionalDescription, policyArns } from "../shared";

export const GET = route(async (request) => {
  return Response.json({ roles: await listRoles(targetOf(request)) });
});

/**
 * Body: `{ name, description?, service? | trustPolicy?, policyArns? }`. Give either the
 * service that may assume the role (like lambda.amazonaws.com) or a full trust policy.
 */
export const POST = route(async (request) => {
  const body = await readJson<Record<string, unknown>>(request);
  const name = iamNameParam(String(body.name ?? ""));
  let trustPolicy: unknown;
  if (typeof body.service === "string" && /^[a-z0-9.-]+\.amazonaws\.com$/.test(body.service)) {
    trustPolicy = serviceTrustPolicy(body.service);
  } else if (body.trustPolicy && typeof body.trustPolicy === "object") {
    trustPolicy = body.trustPolicy;
  } else {
    throw new HttpError(400, "InvalidTrustPolicy", "Choose a trusted service or enter a trust policy.");
  }
  await createRole(targetOf(request), {
    name,
    description: optionalDescription(body.description),
    trustPolicy,
    policyArns: policyArns(body.policyArns),
  });
  return Response.json({ name }, { status: 201 });
});
