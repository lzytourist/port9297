import { readJson, route, targetOf } from "@/server/http";
import { parsePolicyDocument } from "@/server/routes/iam";
import {
  createRole,
  descriptionParam,
  iamNameParam,
  listRoles,
  policyArnParam,
  policyArnsParam,
  tagsParam,
} from "@/server/services/iam";

export const GET = route(async (request) => Response.json({ roles: await listRoles(targetOf(request)) }));

/** The create role wizard. Body: `{ name, description?, trustPolicy, policyArns?, permissionsBoundary?, tags? }`. */
export const POST = route(async (request) => {
  const body = await readJson<Record<string, unknown>>(request);
  const name = iamNameParam(body.name);
  await createRole(targetOf(request), {
    name,
    description: descriptionParam(body.description),
    trustPolicy: parsePolicyDocument(body.trustPolicy, true),
    policyArns: policyArnsParam(body.policyArns),
    permissionsBoundary: body.permissionsBoundary === undefined ? undefined : policyArnParam(body.permissionsBoundary),
    tags: tagsParam(body.tags),
  });
  return Response.json({ name }, { status: 201 });
});
