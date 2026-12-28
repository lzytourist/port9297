import { readJson, route, targetOf } from "@/server/http";
import { createDataStreamParam } from "@/server/routes/kinesis";
import { createDataStream, listDataStreams } from "@/server/services/kinesis";

export const GET = route(async (request) => Response.json({ streams: await listDataStreams(targetOf(request)) }));

export const POST = route(async (request) => {
  const body = await readJson<unknown>(request);
  return Response.json(await createDataStream(targetOf(request), createDataStreamParam(body)), { status: 201 });
});
