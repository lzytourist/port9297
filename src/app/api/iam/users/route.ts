import { readJson, route, targetOf } from "@/server/http";
import { createUser, iamNameParam, listUsers } from "@/server/services/iam";
import { policyArns } from "../shared";

export const GET = route(async (request) => {
  return Response.json({ users: await listUsers(targetOf(request)) });
});

/** Body: `{ name, policyArns? }`. */
export const POST = route(async (request) => {
  const body = await readJson<{ name?: unknown; policyArns?: unknown }>(request);
  const name = iamNameParam(String(body.name ?? ""));
  await createUser(targetOf(request), name, policyArns(body.policyArns));
  return Response.json({ name }, { status: 201 });
});
