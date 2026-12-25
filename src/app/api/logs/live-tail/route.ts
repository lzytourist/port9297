import { StartLiveTailCommand, type StartLiveTailResponseStream } from "@aws-sdk/client-cloudwatch-logs";
import { liveTailClient } from "@/server/aws/clients";
import { HttpError, route, targetOf } from "@/server/http";
import { logGroupParam, logStreamParam } from "@/server/routes/logs";
import { arnOf } from "@/server/services/logs";

export const dynamic = "force-dynamic";

/** Tailing stops on its own after this long (AWS allows three hours; a learning console needs less). */
const SESSION_MS = 30 * 60_000;

/**
 * Tails log groups, streaming updates as newline-delimited JSON:
 * `{ results: [{ group, stream, timestamp, message }], sampled }`, or `{ error: { code, message } }`
 * as the last line when the session can't start or fails.
 * Query: `group` (1 to 10), `stream` (only with one group), `pattern`.
 *
 * AWS Emulator answers StartLiveTail with about ten seconds of session updates in one response, then
 * ends the session (AWS streams one session for up to three hours). So this starts a new session
 * whenever one ends, until the browser stops reading: events arrive in batches about every 10 seconds.
 */
export const GET = route(async (request) => {
  const t = targetOf(request);
  const p = new URL(request.url).searchParams;
  const groups = p.getAll("group").map(logGroupParam);
  if (!groups.length || groups.length > 10) throw new HttpError(400, "InvalidParameterException", "Select 1 to 10 log groups.");
  const streams = p.getAll("stream").map(logStreamParam);
  if (streams.length && groups.length > 1) throw new HttpError(400, "InvalidParameterException", "Log streams can be chosen only when one log group is selected.");
  const pattern = (p.get("pattern") ?? "").slice(0, 1024);

  const client = await liveTailClient(t.port, t.region);
  const abort = new AbortController();
  const encoder = new TextEncoder();
  let closed = false;
  const stop = () => {
    if (closed) return;
    closed = true;
    abort.abort();
    client.destroy();
  };
  request.signal.addEventListener("abort", stop);
  const deadline = Date.now() + SESSION_MS;

  const session = async (): Promise<AsyncIterable<StartLiveTailResponseStream> | StartLiveTailResponseStream[]> => {
    const r = await client.send(
      new StartLiveTailCommand({
        logGroupIdentifiers: groups.map((g) => arnOf(t, g)),
        logStreamNames: streams.length ? streams : undefined,
        logEventFilterPattern: pattern || undefined,
      }),
      { abortSignal: abort.signal },
    );
    return r.responseStream ?? [];
  };

  // The loop runs on its own: a stream doesn't deliver chunks until start() returns.
  const pump = async (controller: ReadableStreamDefaultController<Uint8Array>) => {
    const send = (value: unknown) => controller.enqueue(encoder.encode(JSON.stringify(value) + "\n"));
    const timer = setTimeout(stop, SESSION_MS);
    try {
      while (!closed && Date.now() < deadline) {
        for await (const event of await session()) {
          if (closed) break;
          const update = event.sessionUpdate;
          if (!update) continue;
          const results = (update.sessionResults ?? []).map((r) => ({
            group: (r.logGroupIdentifier ?? "").replace(/^arn:aws:logs:[^:]+:\d+:log-group:/, ""),
            stream: r.logStreamName,
            timestamp: new Date(r.timestamp ?? 0).toISOString(),
            message: r.message ?? "",
          }));
          send({ results, sampled: Boolean(update.sessionMetadata?.sampled) });
        }
      }
    } catch (error) {
      if (!closed) {
        const e = error as { name?: string; message?: string };
        try {
          send({ error: { code: e.name ?? "Error", message: e.message ?? "Live Tail failed." } });
        } catch {
          // The browser already went away.
        }
      }
    } finally {
      clearTimeout(timer);
      stop();
      try {
        controller.close();
      } catch {
        // Already closed by the browser.
      }
    }
  };
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      void pump(controller);
    },
    cancel: stop,
  });
  return new Response(body, { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
});
