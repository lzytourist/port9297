import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { snippetsFor, type BlobPlaceholder, type Snippets } from "@/lib/snippets";

export interface RecordedCall {
  id: string;
  time: string;
  port: number;
  region: string;
  service: string;
  operation: string;
  /** Input with secrets masked and binary data replaced by placeholders. */
  input: Record<string, unknown>;
  ok: boolean;
  httpStatus?: number;
  durationMs: number;
  requestId?: string;
  errorCode?: string;
  errorMessage?: string;
  /** Output with secrets masked, cut down to a readable size. */
  output?: unknown;
  outputTruncated?: boolean;
  snippets: Snippets;
}

const MAX_CALLS = 500;
const MAX_OUTPUT_CHARS = 20_000;
const MASK = "********";

// Kept on globalThis so the log survives Next.js hot reloads in development.
const store = ((globalThis as { __port9297Calls?: RecordedCall[] }).__port9297Calls ??= []);

/** Collects the ids of calls made while handling one console request. */
const requestScope = new AsyncLocalStorage<string[]>();

export function withCallScope<T>(fn: () => Promise<T>): Promise<{ result: T; callIds: string[] }> {
  const ids: string[] = [];
  return requestScope.run(ids, async () => ({ result: await fn(), callIds: ids }));
}

const SECRET_KEY = /secret|password|token|privatekey|credentials/i;

/** Binary values up to this size are shown as base64 when `binaryAsBase64` is set. */
const MAX_BASE64_BYTES = 64 * 1024;

/**
 * Makes a JSON-safe copy: masks secret fields, replaces bytes and streams with a
 * placeholder, and drops SDK metadata. With `binaryAsBase64`, small binary values become
 * base64 text instead (DynamoDB's B values, which the CLI writes as base64).
 */
export function sanitize(value: unknown, depth = 0, options: { binaryAsBase64?: boolean } = {}): unknown {
  if (value === null || value === undefined) return value;
  if (depth > 12) return "…";
  if (value instanceof Uint8Array) {
    if (options.binaryAsBase64 && value.byteLength <= MAX_BASE64_BYTES) return Buffer.from(value).toString("base64");
    return { __blob: true, bytes: value.byteLength } satisfies BlobPlaceholder;
  }
  if (typeof value === "object" && value !== null && ("pipe" in value || "getReader" in value)) {
    return { __blob: true } satisfies BlobPlaceholder; // a stream
  }
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Set) return [...value].map((v) => sanitize(v, depth + 1, options));
  if (Array.isArray(value)) return value.map((v) => sanitize(v, depth + 1, options));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value)) {
      if (key === "$metadata" || v === undefined) continue;
      out[key] = SECRET_KEY.test(key) && typeof v === "string" ? MASK : sanitize(v, depth + 1, options);
    }
    return out;
  }
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "function") return undefined;
  return value;
}

/**
 * Parameters the SDK fills in by itself. Learners wouldn't type them, and the CLI adds the
 * same defaults, so they are left out of the log and the snippets.
 */
const SDK_DEFAULTS: Record<string, Record<string, unknown>> = {
  s3: { ChecksumAlgorithm: "CRC32", ChecksumMode: "ENABLED" },
};

export function withoutSdkDefaults(service: string, input: Record<string, unknown>): Record<string, unknown> {
  const defaults = SDK_DEFAULTS[service];
  if (!defaults) return input;
  return Object.fromEntries(Object.entries(input).filter(([k, v]) => defaults[k] !== v));
}

function trimOutput(output: unknown): { output: unknown; truncated: boolean } {
  const text = JSON.stringify(output);
  if (!text || text.length <= MAX_OUTPUT_CHARS) return { output, truncated: false };
  return { output: `${text.slice(0, MAX_OUTPUT_CHARS)}…`, truncated: true };
}

export function recordCall(call: Omit<RecordedCall, "id" | "time" | "snippets" | "input" | "output"> & {
  input: unknown;
  output?: unknown;
}): RecordedCall {
  const options = {
    binaryAsBase64: call.service === "dynamodb" || call.service === "kinesis" || call.service === "firehose",
  };
  const input = withoutSdkDefaults(call.service, (sanitize(call.input, 0, options) ?? {}) as Record<string, unknown>);
  const { output, truncated } = trimOutput(sanitize(call.output, 0, options));
  const entry: RecordedCall = {
    ...call,
    id: randomUUID(),
    time: new Date().toISOString(),
    input,
    output,
    outputTruncated: truncated || undefined,
    snippets: snippetsFor(call.service, call.operation, input),
  };
  store.push(entry);
  if (store.length > MAX_CALLS) store.splice(0, store.length - MAX_CALLS);
  requestScope.getStore()?.push(entry.id);
  return entry;
}

/** Recorded calls, oldest first. */
export function listCalls(filter: { port?: number } = {}): RecordedCall[] {
  return store.filter((c) => filter.port === undefined || c.port === filter.port);
}

export function clearCalls(port?: number): void {
  if (port === undefined) {
    store.length = 0;
    return;
  }
  const keep = store.filter((c) => c.port !== port);
  store.length = 0;
  store.push(...keep);
}
