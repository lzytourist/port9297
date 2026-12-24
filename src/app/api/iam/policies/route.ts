import { readJson, route, targetOf } from "@/server/http";
import { parsePolicyDocument } from "@/server/routes/iam";
import { createPolicy, descriptionParam, iamNameParam, listPolicies, tagsParam } from "@/server/services/iam";

/** `?scope=all` includes AWS managed policies; the default lists only your own. */
export const GET = route(async (request) => {
  const scope = new URL(request.url).searchParams.get("scope") === "all" ? "All" : "Local";
  return Response.json({ policies: await listPolicies(targetOf(request), scope) });
});

/** Body: `{ name, description?, document, tags? }`, where document is the policy as text. */
export const POST = route(async (request) => {
  const body = await readJson<Record<string, unknown>>(request);
  const result = await createPolicy(targetOf(request), {
    name: iamNameParam(body.name, 128),
    description: descriptionParam(body.description),
    document: parsePolicyDocument(body.document),
    tags: tagsParam(body.tags),
  });
  return Response.json(result, { status: 201 });
});
