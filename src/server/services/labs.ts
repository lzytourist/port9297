import "server-only";
import { DescribeTableCommand } from "@aws-sdk/client-dynamodb";
import { HeadBucketCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { ListSubscriptionsByTopicCommand } from "@aws-sdk/client-sns";
import {
  GUIDED_LABS,
  type LabStepStatus,
  type LabVerificationResult,
} from "@/lib/platform";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import { listApis } from "@/server/services/apigw";
import { listAthenaQueryExecutions, listWorkGroups } from "@/server/services/athena";
import { listDistributions } from "@/server/services/cloudfront";
import { listGlueTables } from "@/server/services/glue";
import { getFunction } from "@/server/services/lambda";
import { listQueues, listTopics } from "@/server/services/lambda-extras";
import { listPipes } from "@/server/services/scheduler-pipes";

type Target = { port: number; region: string };

function finish(labId: string, steps: LabStepStatus[]): LabVerificationResult {
  const passedCount = steps.filter((s) => s.passed).length;
  return {
    labId,
    completed: steps.length > 0 && passedCount === steps.length,
    passedCount,
    totalCount: steps.length,
    steps,
  };
}

export async function verifyLab(t: Target, labId: string): Promise<LabVerificationResult> {
  if (!GUIDED_LABS.some((l) => l.id === labId)) {
    throw new HttpError(404, "NotFoundException", `Guided lab "${labId}" not found.`);
  }

  if (labId === "s3-cloudfront-cdn") {
    const s3 = await getClient("s3", t.port, t.region);
    let hasBucket = false;
    try {
      await s3.send(new HeadBucketCommand({ Bucket: "lab-site-bucket" }));
      hasBucket = true;
    } catch {
      hasBucket = false;
    }
    let hasIndex = false;
    if (hasBucket) {
      try {
        await s3.send(new HeadObjectCommand({ Bucket: "lab-site-bucket", Key: "index.html" }));
        hasIndex = true;
      } catch {
        hasIndex = false;
      }
    }
    const dists = await listDistributions(t).catch(() => []);
    const matchedDist = dists.find((d) => (d.primaryOriginDomain ?? "").includes("lab-site-bucket"));

    return finish(labId, [
      {
        id: "bucket",
        passed: hasBucket,
        detail: hasBucket ? "Found S3 bucket lab-site-bucket." : "Bucket lab-site-bucket does not exist yet.",
      },
      {
        id: "index-html",
        passed: hasIndex,
        detail: hasIndex
          ? "Found index.html inside lab-site-bucket."
          : "Upload an object named index.html to lab-site-bucket.",
      },
      {
        id: "distribution",
        passed: Boolean(matchedDist),
        detail: matchedDist
          ? `Found CloudFront distribution ${matchedDist.id} fronting lab-site-bucket.`
          : "Create a CloudFront distribution with lab-site-bucket as its origin.",
      },
    ]);
  }

  if (labId === "sns-sqs-fanout") {
    const [topics, queues, sns] = await Promise.all([
      listTopics(t).catch(() => []),
      listQueues(t).catch(() => []),
      getClient("sns", t.port, t.region),
    ]);
    const topic = topics.find((x) => x.name === "lab-orders-topic");
    const billingQ = queues.find((q) => q.name === "lab-billing-queue");
    const shippingQ = queues.find((q) => q.name === "lab-shipping-queue");
    const hasBothQueues = Boolean(billingQ && shippingQ);

    let hasBothSubs = false;
    let subDetail = "Subscribe both lab-billing-queue and lab-shipping-queue to lab-orders-topic.";
    if (topic) {
      const subs = await sns
        .send(new ListSubscriptionsByTopicCommand({ TopicArn: topic.arn }))
        .catch(() => null);
      const endpoints = new Set((subs?.Subscriptions ?? []).map((s) => s.Endpoint ?? ""));
      const hasB = Boolean(billingQ && endpoints.has(billingQ.arn));
      const hasS = Boolean(shippingQ && endpoints.has(shippingQ.arn));
      hasBothSubs = hasB && hasS;
      if (hasBothSubs) subDetail = "Both SQS queues are subscribed to lab-orders-topic.";
      else if (hasB || hasS) subDetail = "One queue is subscribed; subscribe the second SQS queue as well.";
    }

    return finish(labId, [
      {
        id: "topic",
        passed: Boolean(topic),
        detail: topic ? `Found SNS topic ${topic.arn}.` : "Create SNS topic lab-orders-topic.",
      },
      {
        id: "queues",
        passed: hasBothQueues,
        detail: hasBothQueues
          ? "Found both lab-billing-queue and lab-shipping-queue."
          : "Create both lab-billing-queue and lab-shipping-queue in SQS.",
      },
      { id: "subscriptions", passed: hasBothSubs, detail: subDetail },
    ]);
  }

  if (labId === "serverless-http-api") {
    const ddb = await getClient("dynamodb", t.port, t.region);
    let hasTable = false;
    try {
      const desc = await ddb.send(new DescribeTableCommand({ TableName: "LabTasks" }));
      hasTable = Boolean(desc.Table?.KeySchema?.some((k) => k.AttributeName === "id" && k.KeyType === "HASH"));
    } catch {
      hasTable = false;
    }

    const fn = await getFunction(t, "lab-tasks-fn").catch(() => null);
    const apis = await listApis(t).catch(() => []);
    const matchedApi = apis.find((a) => a.name === "lab-tasks-api");

    return finish(labId, [
      {
        id: "table",
        passed: hasTable,
        detail: hasTable ? "Found DynamoDB table LabTasks with partition key id." : "Create DynamoDB table LabTasks (partition key: id).",
      },
      {
        id: "function",
        passed: Boolean(fn),
        detail: fn ? "Found Lambda function lab-tasks-fn." : "Create Lambda function lab-tasks-fn.",
      },
      {
        id: "api",
        passed: Boolean(matchedApi),
        detail: matchedApi ? `Found HTTP API ${matchedApi.name} (${matchedApi.id}).` : "Create HTTP API lab-tasks-api in API Gateway.",
      },
    ]);
  }

  if (labId === "eventbridge-pipes-enrichment") {
    const [queues, fn, allPipes] = await Promise.all([
      listQueues(t).catch(() => []),
      getFunction(t, "lab-enricher").catch(() => null),
      listPipes(t).catch(() => []),
    ]);
    const rawQ = queues.find((q) => q.name === "lab-raw-events");
    const outQ = queues.find((q) => q.name === "lab-enriched-events");
    const hasQueues = Boolean(rawQ && outQ);
    const pipe = allPipes.find(
      (p) =>
        p.name === "lab-enrichment-pipe" &&
        rawQ &&
        outQ &&
        p.sourceArn === rawQ.arn &&
        p.targetArn === outQ.arn &&
        Boolean(p.enrichmentArn?.includes("lab-enricher")),
    );

    return finish(labId, [
      {
        id: "queues",
        passed: hasQueues,
        detail: hasQueues ? "Found lab-raw-events and lab-enriched-events." : "Create SQS queues lab-raw-events and lab-enriched-events.",
      },
      {
        id: "enricher",
        passed: Boolean(fn),
        detail: fn ? "Found Lambda function lab-enricher." : "Create Lambda function lab-enricher.",
      },
      {
        id: "pipe",
        passed: Boolean(pipe),
        detail: pipe
          ? `Found pipe lab-enrichment-pipe (${pipe.currentState}).`
          : "Create EventBridge Pipe lab-enrichment-pipe connecting lab-raw-events → lab-enricher → lab-enriched-events.",
      },
    ]);
  }

  // datalake-athena-sql
  const [tables, workGroups] = await Promise.all([
    listGlueTables(t).catch(() => []),
    listWorkGroups(t).catch(() => [{ name: "primary" }]),
  ]);
  const ordersTable = tables.find((tbl) => tbl.name === "orders");
  const allExecs = (
    await Promise.all(workGroups.map((w) => listAthenaQueryExecutions(t, w.name).catch(() => [])))
  ).flat();
  const succeededSelect = allExecs.find(
    (q) => q.state === "SUCCEEDED" && q.query.trim().toUpperCase().startsWith("SELECT"),
  );

  return finish(labId, [
    {
      id: "catalog-table",
      passed: Boolean(ordersTable),
      detail: ordersTable
        ? `Found Glue table ${ordersTable.databaseName}.${ordersTable.name}.`
        : "Seed the sample data lake or create an external S3 table named orders in AWS Glue.",
    },
    {
      id: "athena-query",
      passed: Boolean(succeededSelect),
      detail: succeededSelect
        ? `Found succeeded Athena SELECT query (${succeededSelect.id.slice(0, 8)}…, scanned ${succeededSelect.dataScannedBytes} B).`
        : "Run a SELECT SQL query in Amazon Athena Query Editor.",
    },
  ]);
}
