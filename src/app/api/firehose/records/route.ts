import { HttpError, readJson, route, targetOf } from "@/server/http";
import { putFirehoseRecordsParam } from "@/server/routes/kinesis";
import { listDeliveredObjects, putFirehoseRecords } from "@/server/services/firehose";

export const GET = route(async (request) => {
  const params = new URL(request.url).searchParams;
  const bucketName = params.get("bucket")?.trim() ?? "";
  const prefix = params.get("prefix")?.trim() || undefined;
  if (!bucketName) throw new HttpError(400, "ValidationException", "Specify an S3 bucket name.");
  return Response.json({ objects: await listDeliveredObjects(targetOf(request), { bucketName, prefix }) });
});

export const POST = route(async (request) => {
  const body = await readJson<unknown>(request);
  return Response.json(await putFirehoseRecords(targetOf(request), putFirehoseRecordsParam(body)));
});
