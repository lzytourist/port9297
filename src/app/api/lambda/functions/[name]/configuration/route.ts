import { envKeyError } from "@/lib/lambda";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { functionParam, updateConfiguration } from "@/server/services/lambda";

/** Updates general settings and environment variables. Every field is optional. */
export const PATCH = route(
  async (request, { params }: RouteContext<"/api/lambda/functions/[name]/configuration">) => {
    const name = functionParam((await params).name);
    const body = await readJson<{
      memorySize?: unknown;
      timeout?: unknown;
      description?: unknown;
      handler?: unknown;
      environment?: unknown;
    }>(request);

    const changes: Parameters<typeof updateConfiguration>[2] = {};
    if (body.memorySize !== undefined) {
      if (!Number.isInteger(body.memorySize) || (body.memorySize as number) < 128 || (body.memorySize as number) > 10240) {
        throw new HttpError(400, "InvalidMemory", "Memory must be a whole number of MB from 128 to 10240.");
      }
      changes.memorySize = body.memorySize as number;
    }
    if (body.timeout !== undefined) {
      if (!Number.isInteger(body.timeout) || (body.timeout as number) < 1 || (body.timeout as number) > 900) {
        throw new HttpError(400, "InvalidTimeout", "Timeout must be a whole number of seconds from 1 to 900.");
      }
      changes.timeout = body.timeout as number;
    }
    if (body.description !== undefined) {
      if (typeof body.description !== "string" || body.description.length > 256) {
        throw new HttpError(400, "InvalidDescription", "Descriptions can be at most 256 characters long.");
      }
      changes.description = body.description;
    }
    if (body.handler !== undefined) {
      if (typeof body.handler !== "string" || !/^[^\s]{1,128}$/.test(body.handler)) {
        throw new HttpError(400, "InvalidHandler", "Enter a handler such as index.handler.");
      }
      changes.handler = body.handler;
    }
    if (body.environment !== undefined) {
      if (!body.environment || typeof body.environment !== "object" || Array.isArray(body.environment)) {
        throw new HttpError(400, "InvalidEnvironment", "Environment variables must be key/value pairs.");
      }
      for (const [key, value] of Object.entries(body.environment)) {
        const problem = envKeyError(key);
        if (problem) throw new HttpError(400, "InvalidEnvironment", `${key}: ${problem}`);
        if (typeof value !== "string") throw new HttpError(400, "InvalidEnvironment", `${key}: values must be text.`);
      }
      changes.environment = body.environment as Record<string, string>;
    }
    await updateConfiguration(targetOf(request), name, changes);
    return new Response(null, { status: 204 });
  },
);
