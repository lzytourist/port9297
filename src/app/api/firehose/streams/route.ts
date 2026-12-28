import { readJson, route, targetOf } from "@/server/http";
import { createFirehoseParam } from "@/server/routes/kinesis";
import { createFirehoseStream, listFirehoseStreamsDetailed } from "@/server/services/firehose";

export const GET = route(async (request) =>
  Response.json({ streams: await listFirehoseStreamsDetailed(targetOf(request)) }),
);

export const POST = route(async (request) => {
  const body = await readJson<unknown>(request);
  return Response.json(await createFirehoseStream(targetOf(request), createFirehoseParam(body)), { status: 201 });
});
