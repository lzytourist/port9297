import { passwordError } from "@/lib/iam";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import {
  createUser,
  iamNameParam,
  iamNamesParam,
  listUsers,
  policyArnParam,
  policyArnsParam,
  tagsParam,
} from "@/server/services/iam";

export const GET = route(async (request) => Response.json({ users: await listUsers(targetOf(request)) }));

/**
 * The create user wizard. Body: `{ name, console?: { password, passwordResetRequired },
 * groups?, copyFrom?, policyArns?, permissionsBoundary?, tags? }`.
 */
export const POST = route(async (request) => {
  const body = await readJson<Record<string, unknown>>(request);
  const name = iamNameParam(body.name);
  let consoleAccess: { password: string; passwordResetRequired: boolean } | undefined;
  if (body.console) {
    const c = body.console as { password?: unknown; passwordResetRequired?: unknown };
    const problem = typeof c.password === "string" ? passwordError(c.password, name) : "Enter a password.";
    if (problem) throw new HttpError(400, "PasswordPolicyViolation", problem);
    consoleAccess = { password: c.password as string, passwordResetRequired: c.passwordResetRequired === true };
  }
  await createUser(targetOf(request), {
    name,
    console: consoleAccess,
    groups: iamNamesParam(body.groups, 128),
    copyFrom: body.copyFrom === undefined ? undefined : iamNameParam(body.copyFrom),
    policyArns: policyArnsParam(body.policyArns),
    permissionsBoundary: body.permissionsBoundary === undefined ? undefined : policyArnParam(body.permissionsBoundary),
    tags: tagsParam(body.tags),
  });
  return Response.json({ name }, { status: 201 });
});
