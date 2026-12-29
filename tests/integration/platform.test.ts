import { mkdtempSync, rmSync, rmdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { CreateTableCommand, DescribeTableCommand, GetItemCommand, ListTablesCommand, PutItemCommand } from "@aws-sdk/client-dynamodb";
import { CreateRoleCommand } from "@aws-sdk/client-iam";
import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";
import { CreateBucketCommand, GetObjectCommand, ListBucketsCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { CreateSecretCommand, GetSecretValueCommand } from "@aws-sdk/client-secrets-manager";
import { CreateTopicCommand, SubscribeCommand } from "@aws-sdk/client-sns";
import { CreateQueueCommand, GetQueueAttributesCommand } from "@aws-sdk/client-sqs";
import { GetParameterCommand, PutParameterCommand } from "@aws-sdk/client-ssm";
import { strToU8, zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getClient } from "@/server/aws/clients";
import { getCatalogOperation, getCatalogService, listCatalogServices } from "@/server/catalog/catalog";
import { invokeCatalogOperation } from "@/server/catalog/invoke";
import { instanceDir } from "@/server/emulator/config";
import { resetEmulator, startEmulator, stopEmulator } from "@/server/emulator/manager";
import { verifyLab } from "@/server/services/labs";
import { deleteSavedSnapshot, exportSnapshot, importSnapshot, listSavedSnapshots } from "@/server/services/snapshots";

let port = 0;
let snapDir = "";

beforeAll(async () => {
  snapDir = mkdtempSync(path.join(os.tmpdir(), "port9297-snaps-"));
  process.env.PORT9297_SNAPSHOTS_DIR = snapDir;
  ({ port } = await startEmulator(0));
});

afterAll(async () => {
  delete process.env.PORT9297_SNAPSHOTS_DIR;
  if (snapDir) rmSync(snapDir, { recursive: true, force: true });
  if (!port) return;
  await stopEmulator(port).catch(() => {});
  try {
    rmdirSync(instanceDir(port));
  } catch {
    // leave if non-empty
  }
});

describe("Port9297 Platform Features (Generic API Console, State Snapshots & Reset, Guided Labs)", () => {
  it("explores and invokes operations via Generic API Console, exports/resets/replays full State Snapshots, and live-verifies a Guided Lab", async () => {
    const t = { port, region: "us-east-1" };

    // 1. Generic API Console: catalog discovery + live invoke
    const catalog = await listCatalogServices();
    expect(catalog.services.length).toBeGreaterThanOrEqual(35);

    const s3Svc = await getCatalogService("s3");
    expect(s3Svc.operations.some((o) => o.name === "CreateBucket")).toBe(true);

    const createOp = await getCatalogOperation("s3", "CreateBucket");
    expect(createOp.cliService).toBe("s3api");
    expect(createOp.cliOperation).toBe("create-bucket");

    const stsRes = await invokeCatalogOperation(t, { service: "sts", operation: "GetCallerIdentity", payload: {} });
    expect(stsRes.ok).toBe(true);
    expect((stsRes.output as { Account?: string })?.Account).toBe("000000000000");

    const bktRes = await invokeCatalogOperation(t, {
      service: "s3",
      operation: "CreateBucket",
      payload: { Bucket: "it-generic-bkt" },
    });
    expect(bktRes.ok).toBe(true);

    // 2. State Snapshots: seed multi-service state -> export -> resetEmulator -> verify empty -> import -> verify restored!
    const [s3, ddb, ssm, sm, sqs, sns, iam, lambda] = await Promise.all([
      getClient("s3", port, t.region),
      getClient("dynamodb", port, t.region),
      getClient("ssm", port, t.region),
      getClient("secretsmanager", port, t.region),
      getClient("sqs", port, t.region),
      getClient("sns", port, t.region),
      getClient("iam", port, t.region),
      getClient("lambda", port, t.region),
    ]);

    await s3.send(new CreateBucketCommand({ Bucket: "snap-bkt" }));
    await s3.send(new PutObjectCommand({ Bucket: "snap-bkt", Key: "hello.txt", Body: "hello-snapshot" }));

    await ddb.send(
      new CreateTableCommand({
        TableName: "SnapItems",
        AttributeDefinitions: [{ AttributeName: "id", AttributeType: "S" }],
        KeySchema: [{ AttributeName: "id", KeyType: "HASH" }],
        BillingMode: "PAY_PER_REQUEST",
      }),
    );
    for (let i = 0; i < 30; i++) {
      const desc = await ddb.send(new DescribeTableCommand({ TableName: "SnapItems" })).catch(() => null);
      if (desc?.Table?.TableStatus === "ACTIVE") break;
      await new Promise((r) => setTimeout(r, 150));
    }
    await ddb.send(new PutItemCommand({ TableName: "SnapItems", Item: { id: { S: "item-1" }, val: { S: "preserved" } } }));

    await ssm.send(new PutParameterCommand({ Name: "/snap/env", Type: "String", Value: "local-dev" }));
    await sm.send(new CreateSecretCommand({ Name: "snap-secret", SecretString: '{"token":"abc123"}' }));
    await sqs.send(new CreateQueueCommand({ QueueName: "snap-q" }));
    await sns.send(new CreateTopicCommand({ Name: "snap-topic" }));

    const roleRes = await iam.send(
      new CreateRoleCommand({
        RoleName: "snap-lambda-role",
        AssumeRolePolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }],
        }),
      }),
    );
    const zip = zipSync({ "index.js": strToU8('exports.handler = async () => ({ ok: true, restored: "yes" });') });
    await lambda.send(
      new CreateFunctionCommand({
        FunctionName: "snap-fn",
        Runtime: "nodejs22.x",
        Handler: "index.handler",
        Role: roleRes.Role!.Arn!,
        Code: { ZipFile: zip },
      }),
    );

    const exported = await exportSnapshot(t, { name: "it-full-snap", saveToDisk: true });
    expect(exported.bundle.counts.s3Buckets).toBeGreaterThanOrEqual(2);
    expect(exported.bundle.counts.dynamoTables).toBe(1);
    expect(exported.bundle.counts.lambdaFunctions).toBe(1);
    expect(listSavedSnapshots().some((s) => s.id === exported.summary.id)).toBe(true);

    // Reset the managed emulator on the same port -> verify in-memory state is wiped!
    await resetEmulator(port);
    const s3AfterReset = await getClient("s3", port, t.region);
    const ddbAfterReset = await getClient("dynamodb", port, t.region);
    expect((await s3AfterReset.send(new ListBucketsCommand({}))).Buckets ?? []).toHaveLength(0);
    expect((await ddbAfterReset.send(new ListTablesCommand({}))).TableNames ?? []).toHaveLength(0);

    // Import snapshot back into the fresh emulator!
    const report = await importSnapshot(t, exported.bundle);
    expect(report.errors).toEqual([]);
    expect(report.created).toBeGreaterThanOrEqual(8);

    // Verify restored resources + live Lambda invocation!
    const gotObj = await s3AfterReset.send(new GetObjectCommand({ Bucket: "snap-bkt", Key: "hello.txt" }));
    expect(await gotObj.Body?.transformToString()).toBe("hello-snapshot");

    const gotItem = await ddbAfterReset.send(new GetItemCommand({ TableName: "SnapItems", Key: { id: { S: "item-1" } } }));
    expect(gotItem.Item?.val?.S).toBe("preserved");

    const ssmAfter = await getClient("ssm", port, t.region);
    expect((await ssmAfter.send(new GetParameterCommand({ Name: "/snap/env" }))).Parameter?.Value).toBe("local-dev");

    const smAfter = await getClient("secretsmanager", port, t.region);
    expect((await smAfter.send(new GetSecretValueCommand({ SecretId: "snap-secret" }))).SecretString).toBe(
      '{"token":"abc123"}',
    );

    const lambdaAfter = await getClient("lambda", port, t.region);
    const inv = await lambdaAfter.send(new InvokeCommand({ FunctionName: "snap-fn", Payload: Buffer.from("{}") }));
    const invBody = JSON.parse(Buffer.from(inv.Payload ?? new Uint8Array()).toString("utf8")) as { restored?: string };
    expect(invBody.restored).toBe("yes");

    deleteSavedSnapshot(exported.summary.id);
    expect(listSavedSnapshots().some((s) => s.id === exported.summary.id)).toBe(false);

    // 3. Guided Labs: verify sns-sqs-fanout starts incomplete, then completes after creating resources
    const beforeLab = await verifyLab(t, "sns-sqs-fanout");
    expect(beforeLab.completed).toBe(false);
    expect(beforeLab.passedCount).toBe(0);

    const snsAfter = await getClient("sns", port, t.region);
    const sqsAfter = await getClient("sqs", port, t.region);
    const topicRes = await snsAfter.send(new CreateTopicCommand({ Name: "lab-orders-topic" }));
    const [bQ, sQ] = await Promise.all([
      sqsAfter.send(new CreateQueueCommand({ QueueName: "lab-billing-queue" })),
      sqsAfter.send(new CreateQueueCommand({ QueueName: "lab-shipping-queue" })),
    ]);
    const [bArn, sArn] = await Promise.all([
      sqsAfter.send(new GetQueueAttributesCommand({ QueueUrl: bQ.QueueUrl!, AttributeNames: ["QueueArn"] })),
      sqsAfter.send(new GetQueueAttributesCommand({ QueueUrl: sQ.QueueUrl!, AttributeNames: ["QueueArn"] })),
    ]);
    await Promise.all([
      snsAfter.send(new SubscribeCommand({ TopicArn: topicRes.TopicArn!, Protocol: "sqs", Endpoint: bArn.Attributes!.QueueArn! })),
      snsAfter.send(new SubscribeCommand({ TopicArn: topicRes.TopicArn!, Protocol: "sqs", Endpoint: sArn.Attributes!.QueueArn! })),
    ]);

    const afterLab = await verifyLab(t, "sns-sqs-fanout");
    expect(afterLab.completed).toBe(true);
    expect(afterLab.passedCount).toBe(3);
  }, 90_000);
});
