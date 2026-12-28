import { readJson, route, targetOf } from "@/server/http";
import { iteratorModeParam, nameQuery, putStreamRecordsParam } from "@/server/routes/kinesis";
import { getStreamRecords, putStreamRecords } from "@/server/services/kinesis";

export const GET = route(async (request) => {
  const params = new URL(request.url).searchParams;
  const streamName = nameQuery(request, "data stream");
  const shardId = params.get("shardId")?.trim() || undefined;
  const shardIterator = params.get("iterator")?.trim() || undefined;
  const mode = iteratorModeParam(params.get("mode"));
  const sequenceNumber = params.get("seq")?.trim() || undefined;
  const timestamp = params.get("ts")?.trim() || undefined;
  const rawLimit = Number(params.get("limit") ?? "25");
  const limit = Number.isFinite(rawLimit) ? rawLimit : 25;

  return Response.json(
    await getStreamRecords(targetOf(request), {
      streamName,
      shardId,
      iteratorMode: mode,
      sequenceNumber,
      timestamp,
      shardIterator,
      limit,
    }),
  );
});

export const POST = route(async (request) => {
  const body = await readJson<unknown>(request);
  return Response.json(await putStreamRecords(targetOf(request), putStreamRecordsParam(body)));
});
