import { passwordError } from "@/lib/iam";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { iamNameParam, setConsoleAccess } from "@/server/services/iam";

/** Body: `{ enabled: false }` or `{ enabled: true, password, passwordResetRequired }`. */
export const PUT = route(async (request, { params }: RouteContext<"/api/iam/users/[user]/console-access">) => {
  const user = iamNameParam((await params).user);
  const body = await readJson<{ enabled?: unknown; password?: unknown; passwordResetRequired?: unknown }>(request);
  if (body.enabled !== true) {
    await setConsoleAccess(targetOf(request), user, { enabled: false });
  } else {
    const problem = typeof body.password === "string" ? passwordError(body.password, user) : "Enter a password.";
    if (problem) throw new HttpError(400, "PasswordPolicyViolation", problem);
    await setConsoleAccess(targetOf(request), user, {
      enabled: true,
      password: body.password as string,
      passwordResetRequired: body.passwordResetRequired === true,
    });
  }
  return new Response(null, { status: 204 });
});
