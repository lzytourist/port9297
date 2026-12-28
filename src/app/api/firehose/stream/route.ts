import { FIREHOSE_COMPRESSIONS, firehoseBufferError, type FirehoseCompression } from "@/lib/kinesis";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { nameQuery, obj, tagsParam } from "@/server/routes/kinesis";
import {
  deleteFirehoseStream,
  getFirehoseStream,
  setFirehoseEncryption,
  updateFirehoseDestination,
  updateFirehoseTags,
} from "@/server/services/firehose";

const VALID_COMP = new Set<string>(FIREHOSE_COMPRESSIONS);

export const GET = route(async (request) =>
  Response.json(await getFirehoseStream(targetOf(request), nameQuery(request, "Firehose stream"))),
);

export const PATCH = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : nameQuery(request, "Firehose stream");

  if (body.kind === "destination") {
    const bufferSizeMBs = typeof body.bufferSizeMBs === "number" ? Math.round(body.bufferSizeMBs) : undefined;
    const bufferIntervalSeconds = typeof body.bufferIntervalSeconds === "number" ? Math.round(body.bufferIntervalSeconds) : undefined;
    if (bufferSizeMBs !== undefined && bufferIntervalSeconds !== undefined) {
      const err = firehoseBufferError(bufferSizeMBs, bufferIntervalSeconds);
      if (err) throw new HttpError(400, "ValidationException", err);
    }
    const compRaw = typeof body.compressionFormat === "string" ? body.compressionFormat.trim() : "";
    await updateFirehoseDestination(t, {
      name,
      bucketName: typeof body.bucketName === "string" ? body.bucketName.trim() || undefined : undefined,
      prefix: typeof body.prefix === "string" ? body.prefix.trim() : undefined,
      errorOutputPrefix: typeof body.errorOutputPrefix === "string" ? body.errorOutputPrefix.trim() : undefined,
      bufferSizeMBs,
      bufferIntervalSeconds,
      compressionFormat: VALID_COMP.has(compRaw) ? (compRaw as FirehoseCompression) : undefined,
      lambdaProcessorArn:
        body.lambdaProcessorArn === null
          ? null
          : typeof body.lambdaProcessorArn === "string"
            ? body.lambdaProcessorArn.trim() || null
            : undefined,
    });
    return new Response(null, { status: 204 });
  }

  if (body.kind === "encryption") {
    await setFirehoseEncryption(t, {
      name,
      enabled: body.enabled === true,
      kmsKeyArn: typeof body.kmsKeyArn === "string" ? body.kmsKeyArn.trim() || undefined : undefined,
    });
    return new Response(null, { status: 204 });
  }

  if (body.kind === "tags") {
    await updateFirehoseTags(t, { name, tags: tagsParam(body.tags) });
    return new Response(null, { status: 204 });
  }

  throw new HttpError(400, "ValidationException", "Unsupported Firehose update kind.");
});

export const DELETE = route(async (request) => {
  await deleteFirehoseStream(targetOf(request), nameQuery(request, "Firehose stream"));
  return new Response(null, { status: 204 });
});
