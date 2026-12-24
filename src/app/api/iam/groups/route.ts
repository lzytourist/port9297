import { readJson, route, targetOf } from "@/server/http";
import { createGroup, iamNameParam, iamNamesParam, listGroups, policyArnsParam } from "@/server/services/iam";

export const GET = route(async (request) => Response.json({ groups: await listGroups(targetOf(request)) }));

/** Body: `{ name, userNames?, policyArns? }`. */
export const POST = route(async (request) => {
  const body = await readJson<Record<string, unknown>>(request);
  const name = iamNameParam(body.name, 128);
  await createGroup(targetOf(request), {
    name,
    userNames: iamNamesParam(body.userNames),
    policyArns: policyArnsParam(body.policyArns),
  });
  return Response.json({ name }, { status: 201 });
});
