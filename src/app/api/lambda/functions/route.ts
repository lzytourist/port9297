import { functionNameError, isRuntime } from "@/lib/lambda";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { createFunction, listFunctions } from "@/server/services/lambda";

export const GET = route(async (request) => {
  return Response.json({ functions: await listFunctions(targetOf(request)) });
});

/**
 * Creates a function from starter code. Body:
 * `{ name, runtime, architecture?: "x86_64" | "arm64", roleArn?: string }` (no roleArn: a new
 * execution role is created, like the console does).
 */
export const POST = route(async (request) => {
  const body = await readJson<{ name?: unknown; runtime?: unknown; architecture?: unknown; roleArn?: unknown }>(request);
  const name = typeof body.name === "string" ? body.name : "";
  const problem = functionNameError(name);
  if (problem) throw new HttpError(400, "InvalidFunctionName", problem);
  if (!isRuntime(body.runtime)) throw new HttpError(400, "InvalidRuntime", "Choose a supported runtime.");
  const architecture = body.architecture === "arm64" ? "arm64" : "x86_64";
  if (body.roleArn !== undefined && (typeof body.roleArn !== "string" || !body.roleArn.startsWith("arn:aws:iam::"))) {
    throw new HttpError(400, "InvalidRole", "Choose an existing role.");
  }
  const created = await createFunction(targetOf(request), {
    name,
    runtime: body.runtime,
    architecture,
    roleArn: body.roleArn as string | undefined,
  });
  return Response.json(created, { status: 201 });
});
