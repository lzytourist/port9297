import { route, targetOf } from "@/server/http";
import { listFirehoseStreamsDetailed } from "@/server/services/firehose";
import { listDataStreams } from "@/server/services/kinesis";

export const GET = route(async (request) => {
  const t = targetOf(request);
  const [dataStreams, firehoseStreams] = await Promise.all([
    listDataStreams(t).catch(() => []),
    listFirehoseStreamsDetailed(t).catch(() => []),
  ]);
  return Response.json({ dataStreams, firehoseStreams });
});
