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
