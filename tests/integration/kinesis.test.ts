import { rmdirSync } from "node:fs";
import zlib from "node:zlib";
import { CreateBucketCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getClient } from "@/server/aws/clients";
import { instanceDir } from "@/server/emulator/config";
import { startEmulator, stopEmulator } from "@/server/emulator/manager";
import { clearCalls, listCalls } from "@/server/recorder/recorder";
import * as fh from "@/server/services/firehose";
import * as kinesis from "@/server/services/kinesis";
import * as lambda from "@/server/services/lambda";

let port = 0;

beforeAll(async () => {
  ({ port } = await startEmulator(0));
});

afterAll(async () => {
  if (!port) return;
  await stopEmulator(port).catch(() => {});
  try {
    rmdirSync(instanceDir(port));
  } catch {
    // leave if non-empty
  }
});

async function waitFor<T>(fn: () => Promise<T>, ready: (v: T) => boolean, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last = await fn();
  while (!ready(last) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 250));
    last = await fn();
  }
  return last;
}

describe("Kinesis Data Streams and Amazon Data Firehose against aws-emulator", () => {
  it("runs Data Streams (put/get, reshard, retention, EFO consumer, policy, tags) and Firehose (DirectPut + Lambda transform -> S3 and KinesisStreamAsSource -> GZIP S3)", async () => {
    const t = { port, region: "us-east-1" };
    clearCalls(port);

    // 1. Create a PROVISIONED Kinesis Data Stream (2 shards) and wait until ACTIVE
    await kinesis.createDataStream(t, {
      name: "it-orders-stream",
      mode: "PROVISIONED",
      shardCount: 2,
      tags: [{ key: "Env", value: "Test" }],
    });

    const activeStream = await waitFor(
      () => kinesis.getDataStream(t, "it-orders-stream"),
      (s) => s.status === "ACTIVE" && s.shards.length === 2,
    );
    expect(activeStream.status).toBe("ACTIVE");
    expect(activeStream.openShardCount).toBe(2);
    expect(activeStream.tags).toContainEqual({ key: "Env", value: "Test" });

    // 2. Put single + batch records and read them back via Data Viewer API
    const singlePut = await kinesis.putStreamRecords(t, {
      streamName: "it-orders-stream",
      records: [{ partitionKey: "ord-1", data: JSON.stringify({ orderId: 1 }) }],
    });
    expect(singlePut.failedCount).toBe(0);
    const targetShardId = singlePut.results[0].shardId;
    expect(targetShardId).toMatch(/^shardId-/);

    const batchPut = await kinesis.putStreamRecords(t, {
      streamName: "it-orders-stream",
      records: [
        { partitionKey: "ord-1", data: JSON.stringify({ orderId: 2 }) },
        { partitionKey: "ord-2", data: JSON.stringify({ orderId: 3 }) },
      ],
    });
    expect(batchPut.failedCount).toBe(0);

    const readRes = await kinesis.getStreamRecords(t, {
      streamName: "it-orders-stream",
      shardId: targetShardId,
      iteratorMode: "TRIM_HORIZON",
      limit: 10,
    });
    expect(readRes.records.length).toBeGreaterThanOrEqual(2);
    expect(JSON.parse(readRes.records[0].dataText)).toEqual({ orderId: 1 });
    expect(readRes.nextShardIterator).toBeTruthy();

    // 3. Reshard 2 -> 4, update retention to 48h, EFO consumer, resource policy, tags
    await kinesis.updateDataStream(t, { name: "it-orders-stream", kind: "shards", shardCount: 4 });
    const resharded = await waitFor(
      () => kinesis.getDataStream(t, "it-orders-stream"),
      (s) => s.status === "ACTIVE" && s.openShardCount === 4,
    );
    expect(resharded.openShardCount).toBe(4);
    expect(resharded.shards.some((s) => s.closed)).toBe(true);

    await kinesis.updateDataStream(t, { name: "it-orders-stream", kind: "retention", retentionHours: 48 });
    const retained = await waitFor(
      () => kinesis.getDataStream(t, "it-orders-stream"),
      (s) => s.status === "ACTIVE" && s.retentionHours === 48,
    );
    expect(retained.retentionHours).toBe(48);

    const cons = await kinesis.registerConsumer(t, { streamName: "it-orders-stream", consumerName: "it-efo" });
    const withCons = await waitFor(
      () => kinesis.getDataStream(t, "it-orders-stream"),
      (s) => s.consumers.some((c) => c.name === "it-efo" && c.status === "ACTIVE"),
    );
    expect(withCons.consumers.some((c) => c.arn === cons.arn)).toBe(true);
    await kinesis.deregisterConsumer(t, { consumerArn: cons.arn });

    const policyDoc = JSON.stringify({
      Version: "2012-10-17",
      Statement: [
        {
          Sid: "AllowRead",
          Effect: "Allow",
          Principal: { AWS: "000000000000" },
          Action: ["kinesis:GetRecords"],
          Resource: activeStream.arn,
        },
      ],
    });
    await kinesis.updateDataStream(t, { name: "it-orders-stream", kind: "policy", policy: policyDoc });
    await kinesis.updateDataStream(t, {
      name: "it-orders-stream",
      kind: "tags",
      tags: [{ key: "Team", value: "Analytics" }],
    });
    const afterMeta = await kinesis.getDataStream(t, "it-orders-stream");
    expect(afterMeta.resourcePolicy).toContain("AllowRead");
    expect(afterMeta.tags).toEqual([{ key: "Team", value: "Analytics" }]);

    // 4. Create S3 bucket + Lambda transformer + DirectPut Firehose stream -> verify transformed S3 object
    const s3Client = await getClient("s3", port, "us-east-1");
    await s3Client.send(new CreateBucketCommand({ Bucket: "it-firehose-dest" }));

    await lambda.createFunction(t, {
      name: "it-fh-transform",
      runtime: "nodejs22.x",
      architecture: "x86_64",
      roleArn: null,
      url: null,
      tags: [],
    });
    await lambda.deployFiles(t, "it-fh-transform", {
      "index.mjs": `export const handler = async (event) => ({
        records: event.records.map((rec) => {
          const parsed = JSON.parse(Buffer.from(rec.data, "base64").toString("utf8").trim());
          const out = JSON.stringify({ ...parsed, enriched: true }) + "\\n";
          return { recordId: rec.recordId, result: "Ok", data: Buffer.from(out).toString("base64") };
        }),
      });`,
    });
    const fnDetails = await lambda.getFunction(t, "it-fh-transform");

    await fh.createFirehoseStream(t, {
      name: "it-direct-to-s3",
      sourceType: "DirectPut",
      bucketName: "it-firehose-dest",
      prefix: "direct/",
      errorOutputPrefix: "errors/",
      bufferSizeMBs: 1,
      bufferIntervalSeconds: 1,
      compressionFormat: "UNCOMPRESSED",
      lambdaProcessorArn: fnDetails.config.arn,
      roleArn: "auto",
      tags: [{ key: "Stage", value: "Raw" }],
    });

    const activeDirectFh = await waitFor(
      () => fh.getFirehoseStream(t, "it-direct-to-s3"),
      (d) => d.status === "ACTIVE",
    );
    expect(activeDirectFh.processingEnabled).toBe(true);
    expect(activeDirectFh.tags).toContainEqual({ key: "Stage", value: "Raw" });

    await fh.putFirehoseRecords(t, {
      name: "it-direct-to-s3",
      records: [JSON.stringify({ msg: "hello-firehose" })],
      appendNewline: true,
    });

    const directObjs = await waitFor(
      () => fh.listDeliveredObjects(t, { bucketName: "it-firehose-dest", prefix: "direct/" }),
      (objs) => objs.length > 0,
    );
    expect(directObjs.length).toBeGreaterThan(0);

    const directBody = await (
      await s3Client.send(new GetObjectCommand({ Bucket: "it-firehose-dest", Key: directObjs[0].key }))
    ).Body!.transformToString();
    expect(JSON.parse(directBody.trim())).toEqual({ msg: "hello-firehose", enriched: true });

    // 5. Create KinesisStreamAsSource Firehose stream (GZIP) -> put to Kinesis -> verify GZIP S3 delivery
    await fh.createFirehoseStream(t, {
      name: "it-kinesis-to-s3",
      sourceType: "KinesisStreamAsSource",
      sourceKinesisStreamArn: activeStream.arn,
      bucketName: "it-firehose-dest",
      prefix: "from-kinesis/",
      bufferSizeMBs: 1,
      bufferIntervalSeconds: 1,
      compressionFormat: "GZIP",
      roleArn: "auto",
      tags: [],
    });

    await waitFor(
      () => fh.getFirehoseStream(t, "it-kinesis-to-s3"),
      (d) => d.status === "ACTIVE",
    );

    await kinesis.putStreamRecords(t, {
      streamName: "it-orders-stream",
      records: [{ partitionKey: "ord-fh", data: JSON.stringify({ streamed: "via-kinesis" }) + "\n" }],
    });

    const kinesisObjs = await waitFor(
      () => fh.listDeliveredObjects(t, { bucketName: "it-firehose-dest", prefix: "from-kinesis/" }),
      (objs) => objs.length > 0,
    );
    expect(kinesisObjs[0].key).toMatch(/\.gz$/);
    const gzBytes = Buffer.from(
      await (
        await s3Client.send(new GetObjectCommand({ Bucket: "it-firehose-dest", Key: kinesisObjs[0].key }))
      ).Body!.transformToByteArray(),
    );
    expect(zlib.gunzipSync(gzBytes).toString("utf8")).toContain('"streamed":"via-kinesis"');

    // 6. Clean teardown
    await fh.deleteFirehoseStream(t, "it-kinesis-to-s3");
    await fh.deleteFirehoseStream(t, "it-direct-to-s3");
    await kinesis.deleteDataStream(t, "it-orders-stream");
    await lambda.deleteFunction(t, "it-fh-transform");

    // 7. Verify recorded calls & base64 snippets (no __blob placeholders)
    const calls = listCalls({ port });
    const putKinesisCall = calls.find((c) => c.service === "kinesis" && c.operation === "PutRecord" && c.ok);
    expect(putKinesisCall).toBeTruthy();
    expect(putKinesisCall!.snippets.cli).toContain("aws kinesis put-record");
    expect(putKinesisCall!.snippets.cli).not.toContain("__blob");
    expect(putKinesisCall!.snippets.javascript).toContain("@aws-sdk/client-kinesis");
    expect(putKinesisCall!.snippets.python).toContain('boto3.client("kinesis")');

    const putFhCall = calls.find((c) => c.service === "firehose" && c.operation === "PutRecord" && c.ok);
    expect(putFhCall).toBeTruthy();
    expect(putFhCall!.snippets.cli).toContain("aws firehose put-record");
    expect(putFhCall!.snippets.cli).not.toContain("__blob");
    expect(putFhCall!.snippets.javascript).toContain("@aws-sdk/client-firehose");
    expect(putFhCall!.snippets.python).toContain('boto3.client("firehose")');
  }, 90_000);
});
