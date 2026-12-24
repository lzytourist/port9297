import { readJson, route, targetOf } from "@/server/http";
import {
  addUserPermissions,
  iamNameParam,
  iamNamesParam,
  permissionsToCopy,
  policyArnsParam,
} from "@/server/services/iam";

type Context = RouteContext<"/api/iam/users/[user]/permissions">;

/** What "Copy permissions" would copy from this user. */
export const GET = route(async (request, { params }: Context) =>
  Response.json(await permissionsToCopy(targetOf(request), iamNameParam((await params).user))),
);

/** The "Add permissions" page. Body: `{ groups? } | { copyFrom? } | { policyArns? }`. */
export const POST = route(async (request, { params }: Context) => {
  const body = await readJson<Record<string, unknown>>(request);
  await addUserPermissions(targetOf(request), iamNameParam((await params).user), {
    groups: iamNamesParam(body.groups, 128),
    copyFrom: body.copyFrom === undefined ? undefined : iamNameParam(body.copyFrom),
    policyArns: policyArnsParam(body.policyArns),
  });
  return new Response(null, { status: 204 });
});
