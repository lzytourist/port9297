import { functionNameError, isRuntime } from "@/lib/lambda";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { tagsParam, urlParam } from "@/server/routes/lambda";
import { createFunction, listFunctions } from "@/server/services/lambda";

export const GET = route(async (request) => {
  return Response.json({ functions: await listFunctions(targetOf(request)) });
});

/**
 * Creates a function from starter code. Body: `{ name, runtime, architecture, roleArn: string | null,
 * url: { authType, invokeMode, cors } | null, tags }`. Without a roleArn, a new execution role is created.
 */
export const POST = route(async (request) => {
  const body = await readJson<Record<string, unknown>>(request);
  const name = typeof body.name === "string" ? body.name : "";
  const problem = functionNameError(name);
  if (problem) throw new HttpError(400, "InvalidFunctionName", problem);
  if (!isRuntime(body.runtime)) throw new HttpError(400, "InvalidRuntime", "Choose a supported runtime.");
  if (body.roleArn != null && (typeof body.roleArn !== "string" || !body.roleArn.startsWith("arn:aws:iam::"))) {
    throw new HttpError(400, "InvalidRole", "Choose an existing role.");
  }
  const created = await createFunction(targetOf(request), {
    name,
    runtime: body.runtime,
    architecture: body.architecture === "arm64" ? "arm64" : "x86_64",
    roleArn: (body.roleArn as string | undefined) ?? null,
    url: body.url ? urlParam(body.url) : null,
    tags: body.tags === undefined ? [] : tagsParam(body.tags),
  });
  return Response.json(created, { status: 201 });
});
