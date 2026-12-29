import "server-only";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import {
  buildShapeSkeleton,
  curatedConsoleForService,
  stripAwsDocHtml,
  type BotocoreShape,
} from "@/lib/platform";
import { SERVICE_NAMES, snippetsFor, xformName, type Snippets } from "@/lib/snippets";
import type { ServiceId } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import { listCalls } from "@/server/recorder/recorder";

interface BotocoreModel {
  metadata?: {
    serviceFullName?: string;
    serviceId?: string;
    apiVersion?: string;
    protocol?: string;
    endpointPrefix?: string;
  };
  documentation?: string;
  operations?: Record<
    string,
    {
      name?: string;
      documentation?: string;
      input?: { shape?: string };
    }
  >;
  shapes?: Record<string, BotocoreShape>;
}

/** Explicit static loaders so Next.js 16 bundles cleanly without dynamic import(variable) warnings. */
export const SDK_CLIENT_LOADERS: Record<ServiceId, () => Promise<Record<string, unknown>>> = {
  sts: () => import("@aws-sdk/client-sts") as unknown as Promise<Record<string, unknown>>,
  s3: () => import("@aws-sdk/client-s3") as unknown as Promise<Record<string, unknown>>,
  lambda: () => import("@aws-sdk/client-lambda") as unknown as Promise<Record<string, unknown>>,
  dynamodb: () => import("@aws-sdk/client-dynamodb") as unknown as Promise<Record<string, unknown>>,
  iam: () => import("@aws-sdk/client-iam") as unknown as Promise<Record<string, unknown>>,
  logs: () => import("@aws-sdk/client-cloudwatch-logs") as unknown as Promise<Record<string, unknown>>,
  sqs: () => import("@aws-sdk/client-sqs") as unknown as Promise<Record<string, unknown>>,
  sns: () => import("@aws-sdk/client-sns") as unknown as Promise<Record<string, unknown>>,
  secretsmanager: () => import("@aws-sdk/client-secrets-manager") as unknown as Promise<Record<string, unknown>>,
  ssm: () => import("@aws-sdk/client-ssm") as unknown as Promise<Record<string, unknown>>,
  sfn: () => import("@aws-sdk/client-sfn") as unknown as Promise<Record<string, unknown>>,
  apigatewayv2: () => import("@aws-sdk/client-apigatewayv2") as unknown as Promise<Record<string, unknown>>,
  events: () => import("@aws-sdk/client-eventbridge") as unknown as Promise<Record<string, unknown>>,
  schemas: () => import("@aws-sdk/client-schemas") as unknown as Promise<Record<string, unknown>>,
  autoscaling: () => import("@aws-sdk/client-application-auto-scaling") as unknown as Promise<Record<string, unknown>>,
  kinesis: () => import("@aws-sdk/client-kinesis") as unknown as Promise<Record<string, unknown>>,
  kms: () => import("@aws-sdk/client-kms") as unknown as Promise<Record<string, unknown>>,
  cloudwatch: () => import("@aws-sdk/client-cloudwatch") as unknown as Promise<Record<string, unknown>>,
  ec2: () => import("@aws-sdk/client-ec2") as unknown as Promise<Record<string, unknown>>,
  firehose: () => import("@aws-sdk/client-firehose") as unknown as Promise<Record<string, unknown>>,
  rds: () => import("@aws-sdk/client-rds") as unknown as Promise<Record<string, unknown>>,
  rdsData: () => import("@aws-sdk/client-rds-data") as unknown as Promise<Record<string, unknown>>,
  cloudformation: () => import("@aws-sdk/client-cloudformation") as unknown as Promise<Record<string, unknown>>,
  elbv2: () => import("@aws-sdk/client-elastic-load-balancing-v2") as unknown as Promise<Record<string, unknown>>,
  ec2Autoscaling: () => import("@aws-sdk/client-auto-scaling") as unknown as Promise<Record<string, unknown>>,
  ecs: () => import("@aws-sdk/client-ecs") as unknown as Promise<Record<string, unknown>>,
  ecr: () => import("@aws-sdk/client-ecr") as unknown as Promise<Record<string, unknown>>,
  route53: () => import("@aws-sdk/client-route-53") as unknown as Promise<Record<string, unknown>>,
  acm: () => import("@aws-sdk/client-acm") as unknown as Promise<Record<string, unknown>>,
  cloudfront: () => import("@aws-sdk/client-cloudfront") as unknown as Promise<Record<string, unknown>>,
  cognito: () => import("@aws-sdk/client-cognito-identity-provider") as unknown as Promise<Record<string, unknown>>,
  cognitoIdentity: () => import("@aws-sdk/client-cognito-identity") as unknown as Promise<Record<string, unknown>>,
  elasticache: () => import("@aws-sdk/client-elasticache") as unknown as Promise<Record<string, unknown>>,
  cloudtrail: () => import("@aws-sdk/client-cloudtrail") as unknown as Promise<Record<string, unknown>>,
  config: () => import("@aws-sdk/client-config-service") as unknown as Promise<Record<string, unknown>>,
  sesv2: () => import("@aws-sdk/client-sesv2") as unknown as Promise<Record<string, unknown>>,
  athena: () => import("@aws-sdk/client-athena") as unknown as Promise<Record<string, unknown>>,
  glue: () => import("@aws-sdk/client-glue") as unknown as Promise<Record<string, unknown>>,
  scheduler: () => import("@aws-sdk/client-scheduler") as unknown as Promise<Record<string, unknown>>,
  pipes: () => import("@aws-sdk/client-pipes") as unknown as Promise<Record<string, unknown>>,
};

export const BOTOCORE_TO_SERVICE_ID: Record<string, ServiceId> = {
  sts: "sts",
  s3: "s3",
  s3api: "s3",
  lambda: "lambda",
  dynamodb: "dynamodb",
  iam: "iam",
  logs: "logs",
  sqs: "sqs",
  sns: "sns",
  secretsmanager: "secretsmanager",
  ssm: "ssm",
  stepfunctions: "sfn",
  states: "sfn",
  apigatewayv2: "apigatewayv2",
  events: "events",
  schemas: "schemas",
  "application-autoscaling": "autoscaling",
  kinesis: "kinesis",
  kms: "kms",
  cloudwatch: "cloudwatch",
  ec2: "ec2",
  firehose: "firehose",
  rds: "rds",
  "rds-data": "rdsData",
  cloudformation: "cloudformation",
  elbv2: "elbv2",
  autoscaling: "ec2Autoscaling",
  ecs: "ecs",
  ecr: "ecr",
  route53: "route53",
  acm: "acm",
  cloudfront: "cloudfront",
  "cognito-idp": "cognito",
  "cognito-identity": "cognitoIdentity",
  elasticache: "elasticache",
  cloudtrail: "cloudtrail",
  config: "config",
  configservice: "config",
  sesv2: "sesv2",
  athena: "athena",
  glue: "glue",
  scheduler: "scheduler",
  pipes: "pipes",
};

export interface CatalogServiceSummary {
  id: string;
  fullName: string;
  apiVersion: string;
  protocol: string;
  curatedHref: string | null;
  hasSdkClient: boolean;
}

export interface CatalogOperationSummary {
  name: string;
  cliName: string;
  summary: string;
}

export interface CatalogOperationDetail {
  service: string;
  operation: string;
  cliService: string;
  cliOperation: string;
  hasSdkClient: boolean;
  documentation: string;
  fields: { name: string; type: string; required: boolean; documentation: string }[];
  skeleton: Record<string, unknown>;
  requiredSkeleton: Record<string, unknown>;
  snippets: Snippets;
}

let cachedDataDir: string | null | undefined;
const modelCache = new Map<string, BotocoreModel | null>();
let cachedServiceList: CatalogServiceSummary[] | null = null;

export function findAwsCliBinary(): string | null {
  const pathEnv = process.env.PATH ?? "";
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, "aws");
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // ignore
    }
  }
  return null;
}

export function findBotocoreDataDir(): string | null {
  if (cachedDataDir !== undefined) return cachedDataDir;

  const candidates: string[] = [];
  if (process.env.BOTOCORE_DATA_DIR) candidates.push(process.env.BOTOCORE_DATA_DIR);

  const awsBin = findAwsCliBinary();
  if (awsBin) {
    try {
      const real = fs.realpathSync(awsBin);
      candidates.push(path.join(path.dirname(real), "awscli", "botocore", "data"));
    } catch {
      // ignore
    }
  }
  candidates.push("/usr/local/aws-cli/v2/current/dist/awscli/botocore/data");

  for (const dir of candidates) {
    try {
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory() && fs.existsSync(path.join(dir, "s3"))) {
        cachedDataDir = dir;
        return dir;
      }
    } catch {
      // ignore
    }
  }
  cachedDataDir = null;
  return null;
}

function loadBotocoreModel(service: string): BotocoreModel | null {
  if (modelCache.has(service)) return modelCache.get(service) ?? null;
  if (!/^[a-z0-9-]+$/.test(service)) return null;
  const root = findBotocoreDataDir();
  if (!root) return null;

  const svcDir = path.join(root, service);
  if (!fs.existsSync(svcDir)) {
    modelCache.set(service, null);
    return null;
  }
  const versions = fs
    .readdirSync(svcDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(d.name))
    .map((d) => d.name)
    .sort()
    .reverse();

  for (const ver of versions) {
    const jsonPath = path.join(svcDir, ver, "service-2.json");
    const gzPath = path.join(svcDir, ver, "service-2.json.gz");
    try {
      if (fs.existsSync(jsonPath)) {
        const parsed = JSON.parse(fs.readFileSync(jsonPath, "utf8")) as BotocoreModel;
        modelCache.set(service, parsed);
        return parsed;
      }
      if (fs.existsSync(gzPath)) {
        const parsed = JSON.parse(zlib.gunzipSync(fs.readFileSync(gzPath)).toString("utf8")) as BotocoreModel;
        modelCache.set(service, parsed);
        return parsed;
      }
    } catch {
      // try next version
    }
  }
  modelCache.set(service, null);
  return null;
}

export function cliServiceNameFor(botocoreService: string): string {
  if (botocoreService === "s3") return "s3api";
  if (botocoreService === "states") return "stepfunctions";
  if (botocoreService === "config") return "configservice";
  return SERVICE_NAMES[botocoreService]?.cli ?? botocoreService;
}

export async function listCatalogServices(): Promise<{
  source: "botocore" | "sdk-fallback";
  awsCliAvailable: boolean;
  services: CatalogServiceSummary[];
  notImplementedCalls: { service: string; operation: string; time: string }[];
}> {
  const dataDir = findBotocoreDataDir();
  const awsCliAvailable = Boolean(findAwsCliBinary());

  if (!cachedServiceList) {
    if (dataDir) {
      const dirs = fs
        .readdirSync(dataDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && /^[a-z0-9-]+$/.test(d.name))
        .map((d) => d.name)
        .sort();

      cachedServiceList = dirs.map((id) => {
        const curated = curatedConsoleForService(id);
        return {
          id,
          fullName: curated?.name ?? id,
          apiVersion: "",
          protocol: "",
          curatedHref: curated?.href ?? null,
          hasSdkClient: Boolean(BOTOCORE_TO_SERVICE_ID[id]),
        };
      });
    } else {
      cachedServiceList = Object.keys(BOTOCORE_TO_SERVICE_ID)
        .filter((k) => k !== "s3api" && k !== "states" && k !== "configservice")
        .sort()
        .map((id) => {
          const curated = curatedConsoleForService(id);
          return {
            id,
            fullName: curated?.name ?? id,
            apiVersion: "",
            protocol: "",
            curatedHref: curated?.href ?? null,
            hasSdkClient: true,
          };
        });
    }
  }

  const seen501 = new Set<string>();
  const notImplementedCalls: { service: string; operation: string; time: string }[] = [];
  for (const call of [...listCalls()].reverse()) {
    if (call.httpStatus === 501 || call.errorCode === "NotImplemented") {
      const key = `${call.service}:${call.operation}`;
      if (!seen501.has(key)) {
        seen501.add(key);
        notImplementedCalls.push({ service: call.service, operation: call.operation, time: call.time });
      }
    }
  }

  return {
    source: dataDir ? "botocore" : "sdk-fallback",
    awsCliAvailable,
    services: cachedServiceList,
    notImplementedCalls,
  };
}

export async function getCatalogService(serviceName: string): Promise<{
  id: string;
  fullName: string;
  apiVersion: string;
  protocol: string;
  documentation: string;
  curatedHref: string | null;
  hasSdkClient: boolean;
  operations: CatalogOperationSummary[];
}> {
  const id = serviceName.trim().toLowerCase();
  if (!/^[a-z0-9-]+$/.test(id)) {
    throw new HttpError(400, "ValidationException", `Invalid service name "${serviceName}".`);
  }
  const curated = curatedConsoleForService(id);
  const hasSdkClient = Boolean(BOTOCORE_TO_SERVICE_ID[id]);
  const model = loadBotocoreModel(id);

  if (model) {
    const operations: CatalogOperationSummary[] = Object.entries(model.operations ?? {})
      .map(([opName, op]) => {
        const doc = stripAwsDocHtml(op.documentation, 180);
        const firstLine = doc.split("\n")[0] ?? "";
        return {
          name: opName,
          cliName: xformName(opName),
          summary: firstLine,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    return {
      id,
      fullName: model.metadata?.serviceFullName ?? curated?.name ?? id,
      apiVersion: model.metadata?.apiVersion ?? "",
      protocol: model.metadata?.protocol ?? "",
      documentation: stripAwsDocHtml(model.documentation, 600),
      curatedHref: curated?.href ?? null,
      hasSdkClient,
      operations,
    };
  }

  // Fallback: inspect exported *Command classes from our installed SDK v3 package
  const serviceId = BOTOCORE_TO_SERVICE_ID[id];
  if (!serviceId) {
    throw new HttpError(404, "NotFoundException", `Service "${id}" not found in catalog.`);
  }
  const mod = await SDK_CLIENT_LOADERS[serviceId]();
  const operations: CatalogOperationSummary[] = Object.keys(mod)
    .filter((k) => k.endsWith("Command") && k.length > "Command".length && k !== "Command")
    .map((k) => k.slice(0, -"Command".length))
    .sort()
    .map((opName) => ({ name: opName, cliName: xformName(opName), summary: "" }));

  return {
    id,
    fullName: curated?.name ?? id,
    apiVersion: "",
    protocol: "sdk-v3",
    documentation: "",
    curatedHref: curated?.href ?? null,
    hasSdkClient: true,
    operations,
  };
}

export async function getCatalogOperation(
  serviceName: string,
  operationName: string,
): Promise<CatalogOperationDetail> {
  const id = serviceName.trim().toLowerCase();
  const opName = operationName.trim();
  const cliService = cliServiceNameFor(id);
  const cliOperation = xformName(opName);
  const hasSdkClient = Boolean(BOTOCORE_TO_SERVICE_ID[id]);
  const model = loadBotocoreModel(id);

  if (model) {
    const op = model.operations?.[opName];
    if (!op) {
      throw new HttpError(404, "NotFoundException", `Operation "${opName}" not found on service "${id}".`);
    }
    const shapes = model.shapes ?? {};
    const inputShapeName = op.input?.shape;
    const inputShape = inputShapeName ? shapes[inputShapeName] : undefined;
    const reqSet = new Set(inputShape?.required ?? []);

    const fields = Object.entries(inputShape?.members ?? {}).map(([fieldName, ref]) => {
      const targetShape = shapes[ref.shape];
      return {
        name: fieldName,
        type: targetShape?.type ?? ref.shape,
        required: reqSet.has(fieldName),
        documentation: stripAwsDocHtml(ref.documentation ?? targetShape?.documentation, 220),
      };
    });
    fields.sort((a, b) => Number(b.required) - Number(a.required) || a.name.localeCompare(b.name));

    const skeleton = (inputShapeName ? buildShapeSkeleton(shapes, inputShapeName) : {}) as Record<string, unknown>;
    const requiredSkeleton = (
      inputShapeName ? buildShapeSkeleton(shapes, inputShapeName, { requiredOnly: true }) : {}
    ) as Record<string, unknown>;

    const snippetService = id === "stepfunctions" ? "states" : id === "config" ? "configservice" : id;
    return {
      service: id,
      operation: opName,
      cliService,
      cliOperation,
      hasSdkClient,
      documentation: stripAwsDocHtml(op.documentation, 1000),
      fields,
      skeleton,
      requiredSkeleton,
      snippets: snippetsFor(snippetService, opName, requiredSkeleton),
    };
  }

  // Fallback when botocore is unavailable
  const svc = await getCatalogService(id);
  if (!svc.operations.some((o) => o.name === opName)) {
    throw new HttpError(404, "NotFoundException", `Operation "${opName}" not found on service "${id}".`);
  }
  const snippetService = id === "stepfunctions" ? "states" : id === "config" ? "configservice" : id;
  return {
    service: id,
    operation: opName,
    cliService,
    cliOperation,
    hasSdkClient,
    documentation: "",
    fields: [],
    skeleton: {},
    requiredSkeleton: {},
    snippets: snippetsFor(snippetService, opName, {}),
  };
}
