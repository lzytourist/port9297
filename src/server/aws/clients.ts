import "server-only";
import https from "node:https";
import { ACMClient } from "@aws-sdk/client-acm";
import { ApplicationAutoScalingClient } from "@aws-sdk/client-application-auto-scaling";
import { AthenaClient } from "@aws-sdk/client-athena";
import { AwsJson1_1Protocol } from "@aws-sdk/core/protocols";
import { AutoScalingClient } from "@aws-sdk/client-auto-scaling";
import { CloudFormationClient } from "@aws-sdk/client-cloudformation";
import { CloudFrontClient } from "@aws-sdk/client-cloudfront";
import { CloudTrailClient } from "@aws-sdk/client-cloudtrail";
import { CloudWatchClient } from "@aws-sdk/client-cloudwatch";
import { CloudWatchLogsClient } from "@aws-sdk/client-cloudwatch-logs";
import { CognitoIdentityClient } from "@aws-sdk/client-cognito-identity";
import { CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import { ConfigServiceClient } from "@aws-sdk/client-config-service";
import { FirehoseClient } from "@aws-sdk/client-firehose";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { EC2Client } from "@aws-sdk/client-ec2";
import { ECRClient } from "@aws-sdk/client-ecr";
import { ECSClient } from "@aws-sdk/client-ecs";
import { ElasticLoadBalancingV2Client } from "@aws-sdk/client-elastic-load-balancing-v2";
import { ElastiCacheClient } from "@aws-sdk/client-elasticache";
import { EventBridgeClient } from "@aws-sdk/client-eventbridge";
import { GlueClient } from "@aws-sdk/client-glue";
import { IAMClient } from "@aws-sdk/client-iam";
import { KinesisClient } from "@aws-sdk/client-kinesis";
import { KMSClient } from "@aws-sdk/client-kms";
import { LambdaClient } from "@aws-sdk/client-lambda";
import { PipesClient } from "@aws-sdk/client-pipes";
import { RDSClient } from "@aws-sdk/client-rds";
import { RDSDataClient } from "@aws-sdk/client-rds-data";
import { Route53Client } from "@aws-sdk/client-route-53";
import { S3Client } from "@aws-sdk/client-s3";
import { SchedulerClient } from "@aws-sdk/client-scheduler";
import { SchemasClient } from "@aws-sdk/client-schemas";
import { SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { SESv2Client } from "@aws-sdk/client-sesv2";
import { SNSClient } from "@aws-sdk/client-sns";
import { SQSClient } from "@aws-sdk/client-sqs";
import { SSMClient } from "@aws-sdk/client-ssm";
import { SFNClient } from "@aws-sdk/client-sfn";
import { ApiGatewayV2Client } from "@aws-sdk/client-apigatewayv2";
import { STSClient } from "@aws-sdk/client-sts";
import { NodeHttpHandler } from "@smithy/node-http-handler";
import { EMULATOR_HOST, endpointFor } from "@/server/emulator/config";
import { readInstanceFiles, type InstanceFiles } from "@/server/emulator/files";
import { recordCall } from "@/server/recorder/recorder";

/** Settings every SDK client shares for one emulator instance. */
interface BaseConfig {
  endpoint: string;
  region: string;
  credentials: InstanceFiles["credentials"];
  requestHandler: { httpsAgent: https.Agent };
  maxAttempts: number;
}

const factories = {
  sts: (c: BaseConfig) => new STSClient(c),
  // Path-style: the emulator is reached by IP, so bucket-name hostnames can't work.
  s3: (c: BaseConfig) => new S3Client({ ...c, forcePathStyle: true }),
  lambda: (c: BaseConfig) => new LambdaClient(c),
  dynamodb: (c: BaseConfig) => new DynamoDBClient(c),
  iam: (c: BaseConfig) => new IAMClient(c),
  logs: (c: BaseConfig) => new CloudWatchLogsClient(c),
  sqs: (c: BaseConfig) => new SQSClient(c),
  sns: (c: BaseConfig) => new SNSClient(c),
  secretsmanager: (c: BaseConfig) => new SecretsManagerClient(c),
  ssm: (c: BaseConfig) => new SSMClient(c),
  sfn: (c: BaseConfig) => new SFNClient(c),
  apigatewayv2: (c: BaseConfig) => new ApiGatewayV2Client(c),
  events: (c: BaseConfig) => new EventBridgeClient(c),
  schemas: (c: BaseConfig) => new SchemasClient(c),
  autoscaling: (c: BaseConfig) => new ApplicationAutoScalingClient(c),
  // Kinesis defaults to an HTTP/2 handler (for SubscribeToShard); the emulator speaks HTTP/1.1.
  kinesis: (c: BaseConfig) => new KinesisClient({ ...c, requestHandler: new NodeHttpHandler({ httpsAgent: c.requestHandler.httpsAgent }) }),
  kms: (c: BaseConfig) => new KMSClient(c),
  cloudwatch: (c: BaseConfig) => new CloudWatchClient(c),
  ec2: (c: BaseConfig) => new EC2Client(c),
  firehose: (c: BaseConfig) => new FirehoseClient(c),
  rds: (c: BaseConfig) => new RDSClient(c),
  rdsData: (c: BaseConfig) => new RDSDataClient(c),
  cloudformation: (c: BaseConfig) => new CloudFormationClient(c),
  elbv2: (c: BaseConfig) => new ElasticLoadBalancingV2Client(c),
  ec2Autoscaling: (c: BaseConfig) => new AutoScalingClient(c),
  ecs: (c: BaseConfig) => new ECSClient(c),
  ecr: (c: BaseConfig) => new ECRClient(c),
  route53: (c: BaseConfig) => new Route53Client(c),
  acm: (c: BaseConfig) => new ACMClient(c),
  cloudfront: (c: BaseConfig) => new CloudFrontClient(c),
  cognito: (c: BaseConfig) => new CognitoIdentityProviderClient(c),
  cognitoIdentity: (c: BaseConfig) => new CognitoIdentityClient(c),
  elasticache: (c: BaseConfig) => new ElastiCacheClient(c),
  cloudtrail: (c: BaseConfig) => new CloudTrailClient(c),
  config: (c: BaseConfig) => new ConfigServiceClient(c),
  sesv2: (c: BaseConfig) => new SESv2Client(c),
  // The SDK defaults Athena to restJson; the emulator speaks AWS JSON 1.1 (x-amz-target).
  athena: (c: BaseConfig) => new AthenaClient({ ...c, protocol: AwsJson1_1Protocol }),
  glue: (c: BaseConfig) => new GlueClient(c),
  scheduler: (c: BaseConfig) => new SchedulerClient(c),
  pipes: (c: BaseConfig) => new PipesClient(c),
};

export type ServiceId = keyof typeof factories;

/** The service name used in the call log and code snippets. */
const recordedServiceName: Record<ServiceId, string> = {
  sts: "sts",
  s3: "s3",
  lambda: "lambda",
  dynamodb: "dynamodb",
  iam: "iam",
  logs: "logs",
  sqs: "sqs",
  sns: "sns",
  secretsmanager: "secretsmanager",
  ssm: "ssm",
  sfn: "states",
  apigatewayv2: "apigatewayv2",
  events: "events",
  schemas: "schemas",
  autoscaling: "application-autoscaling",
  kinesis: "kinesis",
  kms: "kms",
  cloudwatch: "cloudwatch",
  ec2: "ec2",
  firehose: "firehose",
  rds: "rds",
  rdsData: "rds-data",
  cloudformation: "cloudformation",
  elbv2: "elbv2",
  ec2Autoscaling: "autoscaling",
  ecs: "ecs",
  ecr: "ecr",
  route53: "route53",
  acm: "acm",
  cloudfront: "cloudfront",
  cognito: "cognito-idp",
  cognitoIdentity: "cognito-identity",
  elasticache: "elasticache",
  cloudtrail: "cloudtrail",
  config: "configservice",
  sesv2: "sesv2",
  athena: "athena",
  glue: "glue",
  scheduler: "scheduler",
  pipes: "pipes",
};

interface Recordable {
  middlewareStack: {
    add: (
      middleware: (
        next: (args: { input: unknown }) => Promise<{ output: unknown }>,
        context: { commandName?: string },
      ) => (args: { input: unknown }) => Promise<{ output: unknown }>,
      options: { step: "build"; name: string; override: boolean },
    ) => void;
  };
}

/**
 * Records every call this client makes for the API call log. Runs in the build step, when
 * the input is complete (defaults filled in) but not yet serialized.
 */
function attachRecorder(client: Recordable, service: string, port: number, region: string) {
  client.middlewareStack.add(
    (next, context) => async (args) => {
      const operation = (context.commandName ?? "Unknown").replace(/Command$/, "");
      const started = performance.now();
      try {
        const result = await next(args);
        // getSignedUrl runs the command only to sign it: nothing is sent, so nothing is recorded.
        if ((result.output as { presigned?: unknown })?.presigned) return result;
        const metadata = (result.output as { $metadata?: { httpStatusCode?: number; requestId?: string } })
          ?.$metadata;
        recordCall({
          port,
          region,
          service,
          operation,
          input: args.input,
          output: result.output,
          ok: true,
          httpStatus: metadata?.httpStatusCode,
          requestId: metadata?.requestId,
          durationMs: Math.round(performance.now() - started),
        });
        return result;
      } catch (error) {
        const e = error as { name?: string; message?: string; $metadata?: { httpStatusCode?: number; requestId?: string } };
        recordCall({
          port,
          region,
          service,
          operation,
          input: args.input,
          ok: false,
          httpStatus: e.$metadata?.httpStatusCode,
          requestId: e.$metadata?.requestId,
          errorCode: e.name,
          errorMessage: e.message,
          durationMs: Math.round(performance.now() - started),
        });
        throw error;
      }
    },
    { step: "build", name: "port9297Recorder", override: true },
  );
}
type ClientFor<S extends ServiceId> = ReturnType<(typeof factories)[S]>;

interface Connection {
  mtimeMs: number;
  agent: https.Agent;
  files: InstanceFiles;
  clients: Map<string, unknown>;
}

// Module-level on purpose (not globalThis): after a hot reload, clients are rebuilt with
// the current recorder code. Rebuilding is cheap.
const connections = new Map<number, Connection>();

export class NoEmulatorError extends Error {}

/**
 * Returns a cached client for `service` on the emulator at `port`.
 * The emulator makes new keys and a new CA on every start, so clients are rebuilt
 * whenever its credentials file changes.
 */
export async function getClient<S extends ServiceId>(
  service: S,
  port: number,
  region: string,
): Promise<ClientFor<S>> {
  const files = await readInstanceFiles(port);
  if (!files) {
    throw new NoEmulatorError(`No emulator is running on port ${port}.`);
  }

  let connection = connections.get(port);
  if (!connection || connection.mtimeMs !== files.credentialsMtimeMs) {
    connection?.agent.destroy();
    connection = {
      mtimeMs: files.credentialsMtimeMs,
      agent: new https.Agent({ ca: files.ca, keepAlive: true }),
      files,
      clients: new Map(),
    };
    connections.set(port, connection);
  }

  const key = `${service}:${region}`;
  let client = connection.clients.get(key) as ClientFor<S> | undefined;
  if (!client) {
    client = factories[service]({
      endpoint: endpointFor(port),
      region,
      credentials: connection.files.credentials,
      requestHandler: { httpsAgent: connection.agent },
      // A local emulator either answers or doesn't; retries only slow the UI down.
      maxAttempts: 1,
    }) as ClientFor<S>;
    attachRecorder(client as unknown as Recordable, recordedServiceName[service], port, region);
    connection.clients.set(key, client);
  }
  return client;
}

/**
 * Downloads a URL the emulator handed out (for example a Lambda code location), trusting
 * the emulator's CA. Only URLs on the selected emulator are fetched, so this can't be used
 * to reach other hosts.
 */
export async function fetchFromEmulator(port: number, url: string, maxBytes = 50 * 1024 * 1024): Promise<Uint8Array> {
  const target = new URL(url);
  if (target.protocol !== "https:" || target.hostname !== EMULATOR_HOST || Number(target.port) !== port) {
    throw new Error("Refusing to fetch a URL that isn't on the selected emulator.");
  }
  const files = await readInstanceFiles(port);
  if (!files) throw new NoEmulatorError(`No emulator is running on port ${port}.`);

  return new Promise((resolve, reject) => {
    const request = https.get(target, { ca: files.ca, timeout: 30_000 }, (response) => {
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(`The emulator answered ${response.statusCode} for the download.`));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes) {
          request.destroy(new Error("The download is too large."));
          return;
        }
        chunks.push(chunk);
      });
      response.on("end", () => resolve(new Uint8Array(Buffer.concat(chunks))));
      response.on("error", reject);
    });
    request.on("timeout", () => request.destroy(new Error("The download timed out.")));
    request.on("error", reject);
  });
}

/**
 * A new CloudWatch Logs client for one Live Tail session. StartLiveTail keeps its response open
 * as an event stream, so the session gets its own connection (sharing the cached client's would
 * hold up other calls). The emulator speaks HTTP/1.1, and its endpoint takes no "stream-" host
 * prefix, so both SDK defaults are turned off. The caller destroys the client when done.
 */
export async function liveTailClient(port: number, region: string): Promise<CloudWatchLogsClient> {
  const files = await readInstanceFiles(port);
  if (!files) throw new NoEmulatorError(`No emulator is running on port ${port}.`);
  const client = new CloudWatchLogsClient({
    endpoint: endpointFor(port),
    region,
    credentials: files.credentials,
    maxAttempts: 1,
    disableHostPrefix: true,
    requestHandler: new NodeHttpHandler({ httpsAgent: new https.Agent({ ca: files.ca }) }),
  });
  attachRecorder(client as unknown as Recordable, "logs", port, region);
  return client;
}
