import "server-only";
import { NoEmulatorError } from "@/server/aws/clients";
import { parsePort } from "@/server/emulator/config";
import { withCallScope } from "@/server/recorder/recorder";

export const PORT_HEADER = "x-emulator-port";
export const REGION_HEADER = "x-emulator-region";
export const DEFAULT_REGION = "us-east-1";
/** Response header listing the ids of the SDK calls a console request made. */
export const CALLS_HEADER = "x-port9297-calls";

/** The JSON shape every API error uses. */
export interface ApiError {
  code: string;
  message: string;
  /** The emulator answered 501 NotImplemented: the operation exists in AWS but not here yet. */
  notImplemented?: boolean;
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function errorJson(status: number, error: ApiError): Response {
  return Response.json({ error }, { status });
}

/** Turns thrown errors (ours or the AWS SDK's) into a JSON response. */
export function toErrorResponse(error: unknown): Response {
  if (error instanceof HttpError) {
    return errorJson(error.status, { code: error.code, message: error.message });
  }
  if (error instanceof NoEmulatorError) {
    return errorJson(409, { code: "NoEmulator", message: error.message });
  }
  const sdk = error as { name?: string; message?: string; $metadata?: { httpStatusCode?: number } };
  const status = sdk.$metadata?.httpStatusCode;
  if (status) {
    const notImplemented = status === 501 || sdk.name === "NotImplemented";
    return errorJson(status >= 400 && status < 600 ? status : 502, {
      code: sdk.name ?? "Error",
      message: notImplemented
        ? "AWS Emulator doesn't support this operation yet."
        : (sdk.message ?? "The emulator returned an error."),
      notImplemented,
    });
  }
  if ((error as NodeJS.ErrnoException)?.code === "ECONNREFUSED") {
    return errorJson(503, { code: "EmulatorUnavailable", message: "The emulator isn't answering." });
  }
  console.error(error);
  return errorJson(500, { code: "InternalError", message: "Something went wrong in the console." });
}

/**
 * Blocks requests that other web pages send to this local server.
 * Browsers mark cross-site requests with Sec-Fetch-Site and Origin.
 */
export function assertSameOrigin(request: Request): void {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    throw new HttpError(403, "CrossOriginBlocked", "Requests from other sites are not allowed.");
  }
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && host && new URL(origin).host !== host) {
    throw new HttpError(403, "CrossOriginBlocked", "Requests from other sites are not allowed.");
  }
}

/** Reads which emulator instance and region the browser has selected. */
export function targetOf(request: Request): { port: number; region: string } {
  const port = parsePort(request.headers.get(PORT_HEADER));
  if (!port) {
    throw new HttpError(409, "NoEmulatorSelected", "Select a running emulator first.");
  }
  const region = request.headers.get(REGION_HEADER) ?? DEFAULT_REGION;
  if (!/^[a-z]{2}(-[a-z]+)+-\d{1,2}$/.test(region)) {
    throw new HttpError(400, "InvalidRegion", `"${region}" is not a valid region name.`);
  }
  return { port, region };
}

type Handler<C> = (request: Request, context: C) => Promise<Response>;

/**
 * Wraps a route handler: same-origin check on every method, uniform error responses,
 * and a header naming the SDK calls made, so the UI can show their CLI/SDK code.
 */
export function route<C>(handler: Handler<C>): Handler<C> {
  return async (request, context) => {
    const { result, callIds } = await withCallScope(async () => {
      try {
        assertSameOrigin(request);
        return await handler(request, context);
      } catch (error) {
        return toErrorResponse(error);
      }
    });
    if (callIds.length === 0) return result;
    const response = new Response(result.body, result);
    response.headers.set(CALLS_HEADER, callIds.join(","));
    return response;
  };
}

export async function readJson<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    throw new HttpError(400, "InvalidJson", "The request body must be JSON.");
  }
}
