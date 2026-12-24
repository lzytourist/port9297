import { HttpError, route, targetOf } from "@/server/http";
import { listCustomerKeys, listKinesisStreams } from "@/server/services/dynamodb-extras";

/** Pickers: `?type=kinesis` (data streams) or `?type=kms` (customer managed keys). */
export const GET = route(async (request) => {
  const type = new URL(request.url).searchParams.get("type");
  const target = targetOf(request);
  if (type === "kinesis") return Response.json({ streams: await listKinesisStreams(target) });
  if (type === "kms") return Response.json({ keys: await listCustomerKeys(target) });
  throw new HttpError(400, "InvalidType", "type must be kinesis or kms.");
});
