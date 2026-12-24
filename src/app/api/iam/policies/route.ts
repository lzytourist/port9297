import { policyDocumentError } from "@/lib/iam";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { createPolicy, iamNameParam, listPolicies } from "@/server/services/iam";
import { optionalDescription } from "../shared";

/** `?scope=all` includes AWS managed policies; the default lists only your own. */
export const GET = route(async (request) => {
  const scope = new URL(request.url).searchParams.get("scope") === "all" ? "All" : "Local";
  return Response.json({ policies: await listPolicies(targetOf(request), scope) });
});

/** Body: `{ name, description?, document }`, where document is the policy as text. */
export const POST = route(async (request) => {
  const body = await readJson<Record<string, unknown>>(request);
  const name = iamNameParam(String(body.name ?? ""), 128);
  if (typeof body.document !== "string") throw new HttpError(400, "InvalidPolicy", "Enter a policy document.");
  const problem = policyDocumentError(body.document);
  if (problem) throw new HttpError(400, "InvalidPolicy", problem);
  const result = await createPolicy(targetOf(request), {
    name,
    description: optionalDescription(body.description),
    document: JSON.parse(body.document),
  });
  return Response.json(result, { status: 201 });
});
