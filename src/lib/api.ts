"use client";

/** Matches the server's ApiError (src/server/http.ts). */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly notImplemented = false,
  ) {
    super(message);
  }
}

/** Server response header naming the SDK calls a request made (see src/server/http.ts). */
const CALLS_HEADER = "x-cloudlab-calls";
/** Window event fired with those call ids, so the API call log can show them. */
export const CALLS_EVENT = "cloudlab:calls";

// The active emulator and region, set by InstanceProvider and sent with every request.
const target: { port: number | null; region: string } = { port: null, region: "us-east-1" };

export function setApiTarget(port: number | null, region: string) {
  target.port = port;
  target.region = region;
}

/** Calls a console API route. Throws ApiRequestError with the server's code and message. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (target.port) headers.set("x-emulator-port", String(target.port));
  headers.set("x-emulator-region", target.region);
  if (init.body && typeof init.body === "string" && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }

  const response = await fetch(path, { ...init, headers });
  const callIds = response.headers.get(CALLS_HEADER);
  if (callIds) {
    window.dispatchEvent(new CustomEvent<string[]>(CALLS_EVENT, { detail: callIds.split(",") }));
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = data?.error ?? {};
    throw new ApiRequestError(
      response.status,
      error.code ?? "Error",
      error.message ?? `Request failed (${response.status}).`,
      Boolean(error.notImplemented),
    );
  }
  return data as T;
}

/**
 * Opens a streaming console API route (such as Live Tail) and returns its body reader.
 * Errors before the stream starts throw ApiRequestError, as `api` does.
 */
export async function apiStream(path: string, signal: AbortSignal): Promise<ReadableStreamDefaultReader<Uint8Array>> {
  const headers = new Headers();
  if (target.port) headers.set("x-emulator-port", String(target.port));
  headers.set("x-emulator-region", target.region);
  const response = await fetch(path, { headers, signal });
  const callIds = response.headers.get(CALLS_HEADER);
  if (callIds) window.dispatchEvent(new CustomEvent<string[]>(CALLS_EVENT, { detail: callIds.split(",") }));
  if (!response.ok || !response.body) {
    const error = (await response.json().catch(() => null))?.error ?? {};
    throw new ApiRequestError(response.status, error.code ?? "Error", error.message ?? `Request failed (${response.status}).`, Boolean(error.notImplemented));
  }
  return response.body.getReader();
}
