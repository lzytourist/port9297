import { readJson, route, targetOf } from "@/server/http";
import { createParam, obj, policyParam } from "@/server/routes/kms";
import { createKey, listKeys } from "@/server/services/kms";

/** `?manager=aws` lists AWS managed keys; otherwise customer managed keys. */
export const GET = route(async (request) => {
  const manager = new URL(request.url).searchParams.get("manager") === "aws" ? "AWS" : "CUSTOMER";
  return Response.json({ keys: await listKeys(targetOf(request), manager) });
});

/** Body: `{ form, policy }` (the Create key wizard; `policy` is the key policy shown on Review). */
export const POST = route(async (request) => {
  const body = obj(await readJson(request));
  const form = createParam(body.form);
  return Response.json(await createKey(targetOf(request), form, policyParam(body.policy)), { status: 201 });
});
