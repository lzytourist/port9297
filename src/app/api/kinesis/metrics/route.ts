import { HttpError, route, targetOf } from "@/server/http";
import { getFirehoseMetrics } from "@/server/services/firehose";
import { getKinesisMetrics } from "@/server/services/kinesis";

export const GET = route(async (request) => {
  const t = targetOf(request);
  const params = new URL(request.url).searchParams;
  const kind = params.get("kind");
  const name = params.get("name")?.trim() ?? "";
  const rawHours = Number(params.get("hours") ?? "1");
  const hours = Number.isFinite(rawHours) && rawHours >= 1 && rawHours <= 168 ? rawHours : 1;
  if (!name) throw new HttpError(400, "ValidationException", "Specify a stream name.");
  if (kind === "kinesis") return Response.json(await getKinesisMetrics(t, { streamName: name, hours }));
  if (kind === "firehose") return Response.json(await getFirehoseMetrics(t, { name, hours }));
  throw new HttpError(400, "ValidationException", 'Specify kind "kinesis" or "firehose".');
});
