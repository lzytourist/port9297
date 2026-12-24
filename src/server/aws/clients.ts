import "server-only";
import https from "node:https";
import { CloudWatchLogsClient } from "@aws-sdk/client-cloudwatch-logs";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { IAMClient } from "@aws-sdk/client-iam";
import { LambdaClient } from "@aws-sdk/client-lambda";
import { S3Client } from "@aws-sdk/client-s3";
import { STSClient } from "@aws-sdk/client-sts";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { endpointFor } from "@/server/emulator/config";
import { readInstanceFiles, type InstanceFiles } from "@/server/emulator/files";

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
  dynamodbDocument: (c: BaseConfig) =>
    DynamoDBDocumentClient.from(new DynamoDBClient(c), {
      marshallOptions: { removeUndefinedValues: true },
    }),
  iam: (c: BaseConfig) => new IAMClient(c),
  logs: (c: BaseConfig) => new CloudWatchLogsClient(c),
};

export type ServiceId = keyof typeof factories;
type ClientFor<S extends ServiceId> = ReturnType<(typeof factories)[S]>;

interface Connection {
  mtimeMs: number;
  agent: https.Agent;
  files: InstanceFiles;
  clients: Map<string, unknown>;
}

const connections = ((globalThis as { __cloudlabConnections?: Map<number, Connection> })
  .__cloudlabConnections ??= new Map<number, Connection>());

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
    connection.clients.set(key, client);
  }
  return client;
}
