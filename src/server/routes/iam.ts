import "server-only";
import { policyDocumentError, type PrincipalKind } from "@/lib/iam";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import {
  deleteInlinePolicy,
  getInlinePolicy,
  iamNameParam,
  listPermissions,
  listTags,
  policyArnParam,
  putInlinePolicy,
  replaceTags,
  setPermissionsBoundary,
  setPolicyAttachment,
  tagsParam,
} from "@/server/services/iam";

/**
 * Route handlers shared by users, groups and roles. `param` is the name of the dynamic
 * path segment that holds the user, group or role name.
 */
type Context = { params: Promise<Record<string, string>> };
const nameOf = async (context: Context, param: string, kind: PrincipalKind) =>
  iamNameParam((await context.params)[param], kind === "group" ? 128 : 64);

export function parsePolicyDocument(value: unknown, trust = false): unknown {
  if (typeof value !== "string") throw new HttpError(400, "MalformedPolicyDocument", "Enter a policy document.");
  const problem = policyDocumentError(value, { trust });
  if (problem) throw new HttpError(400, "MalformedPolicyDocument", problem);
  return JSON.parse(value);
}

/** GET lists permissions policies; POST attaches and DELETE detaches `{ policyArn }`. */
export function policiesRoutes(kind: PrincipalKind, param: string) {
  const change = (attach: boolean) =>
    route(async (request, context: Context) => {
      const { policyArn } = await readJson<{ policyArn?: unknown }>(request);
      await setPolicyAttachment(targetOf(request), kind, await nameOf(context, param, kind), policyArnParam(policyArn), attach);
      return new Response(null, { status: 204 });
    });
  return {
    GET: route(async (request, context: Context) =>
      Response.json({ policies: await listPermissions(targetOf(request), kind, await nameOf(context, param, kind)) }),
    ),
    POST: change(true),
    DELETE: change(false),
  };
}

/** Inline policies: GET `?name=`, PUT `{ name, document }`, DELETE `?name=`. */
export function inlineRoutes(kind: PrincipalKind, param: string) {
  const policyName = (request: Request) => iamNameParam(new URL(request.url).searchParams.get("name"), 128);
  return {
    GET: route(async (request, context: Context) =>
      Response.json(await getInlinePolicy(targetOf(request), kind, await nameOf(context, param, kind), policyName(request))),
    ),
    PUT: route(async (request, context: Context) => {
      const body = await readJson<{ name?: unknown; document?: unknown }>(request);
      await putInlinePolicy(
        targetOf(request),
        kind,
        await nameOf(context, param, kind),
        iamNameParam(body.name, 128),
        parsePolicyDocument(body.document),
      );
      return new Response(null, { status: 204 });
    }),
    DELETE: route(async (request, context: Context) => {
      await deleteInlinePolicy(targetOf(request), kind, await nameOf(context, param, kind), policyName(request));
      return new Response(null, { status: 204 });
    }),
  };
}

/** Tags of a user or role: GET, and PUT `{ tags }` to replace them all. */
export function tagsRoutes(kind: "user" | "role", param: string) {
  return {
    GET: route(async (request, context: Context) =>
      Response.json({ tags: await listTags(targetOf(request), kind, await nameOf(context, param, kind)) }),
    ),
    PUT: route(async (request, context: Context) => {
      const { tags } = await readJson<{ tags?: unknown }>(request);
      await replaceTags(targetOf(request), kind, await nameOf(context, param, kind), tagsParam(tags));
      return new Response(null, { status: 204 });
    }),
  };
}

/** Permissions boundary: PUT `{ policyArn }` sets it, DELETE removes it. */
export function boundaryRoutes(kind: "user" | "role", param: string) {
  return {
    PUT: route(async (request, context: Context) => {
      const { policyArn } = await readJson<{ policyArn?: unknown }>(request);
      await setPermissionsBoundary(targetOf(request), kind, await nameOf(context, param, kind), policyArnParam(policyArn));
      return new Response(null, { status: 204 });
    }),
    DELETE: route(async (request, context: Context) => {
      await setPermissionsBoundary(targetOf(request), kind, await nameOf(context, param, kind), null);
      return new Response(null, { status: 204 });
    }),
  };
}
