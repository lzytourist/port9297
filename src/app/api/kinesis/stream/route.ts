import { HttpError, readJson, route, targetOf } from "@/server/http";
import { consumerNameParam, nameQuery, obj, updateDataStreamParam } from "@/server/routes/kinesis";
import {
  deleteDataStream,
  deregisterConsumer,
  getDataStream,
  registerConsumer,
  updateDataStream,
} from "@/server/services/kinesis";

export const GET = route(async (request) =>
  Response.json(await getDataStream(targetOf(request), nameQuery(request, "data stream"))),
);

export const PATCH = route(async (request) => {
  const body = await readJson<unknown>(request);
  const qName = new URL(request.url).searchParams.get("name")?.trim() || undefined;
  await updateDataStream(targetOf(request), updateDataStreamParam(body, qName));
  return new Response(null, { status: 204 });
});

export const POST = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  if (body.action === "register-consumer") {
    const streamName = typeof body.streamName === "string" && body.streamName.trim() ? body.streamName.trim() : nameQuery(request, "data stream");
    const consumerName = consumerNameParam(body.consumerName);
    return Response.json(await registerConsumer(t, { streamName, consumerName }), { status: 201 });
  }
  if (body.action === "deregister-consumer") {
    const consumerArn = typeof body.consumerArn === "string" ? body.consumerArn.trim() : "";
    if (!consumerArn) throw new HttpError(400, "ValidationException", "Specify a consumer ARN.");
    await deregisterConsumer(t, { consumerArn });
    return new Response(null, { status: 204 });
  }
  throw new HttpError(400, "ValidationException", "Unsupported data stream action.");
});

export const DELETE = route(async (request) => {
  await deleteDataStream(targetOf(request), nameQuery(request, "data stream"));
  return new Response(null, { status: 204 });
});
