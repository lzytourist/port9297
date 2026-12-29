import "server-only";
import {
  ecrImageTagError,
  ecrRepositoryNameError,
  ecsClusterNameError,
  ecsContainersError,
  ecsFamilyNameError,
  ecsServiceNameError,
  lifecyclePolicyJsonError,
  policyJsonOrEmptyError,
  type EcsContainerDef,
  type TagPair,
} from "@/lib/containers";
import { HttpError } from "@/server/http";
import { obj } from "@/server/routes/sqs";
import type { UpdateRepositoryInput } from "@/server/services/ecr";
import type { CreateServiceInput, RegisterTaskDefInput } from "@/server/services/ecs";

export { obj };

const bad = (message: string) => new HttpError(400, "ValidationException", message);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown, fallback = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const check = <T,>(value: T, problem: string | null): T => {
  if (problem) throw bad(problem);
  return value;
};

export function queryParam(request: Request, key: string, label: string): string {
  const val = new URL(request.url).searchParams.get(key)?.trim() ?? "";
  if (!val) throw bad(`Specify ${label}.`);
  return val;
}

export function tagsParam(v: unknown): TagPair[] {
  return (Array.isArray(v) ? v : [])
    .map((x) => ({ key: str(obj(x).key).trim(), value: str(obj(x).value) }))
    .filter((t) => Boolean(t.key));
}

// ---------- ECR Parsers ----------

export function createRepositoryParam(v: unknown) {
  const x = obj(v);
  const name = check(str(x.name).trim(), ecrRepositoryNameError(str(x.name).trim()));
  const tagMutability: "MUTABLE" | "IMMUTABLE" = x.tagMutability === "IMMUTABLE" ? "IMMUTABLE" : "MUTABLE";
  const encryptionType: "AES256" | "KMS" = x.encryptionType === "KMS" ? "KMS" : "AES256";
  return {
    name,
    tagMutability,
    scanOnPush: x.scanOnPush === true,
    encryptionType,
    kmsKey: encryptionType === "KMS" ? str(x.kmsKey).trim() || undefined : undefined,
    tags: tagsParam(x.tags),
  };
}

export function updateRepositoryParam(v: unknown, fallbackName?: string): UpdateRepositoryInput {
  const x = obj(v);
  const name = str(x.name).trim() || fallbackName || "";
  if (!name) throw bad("Specify a repository name.");

  if (x.kind === "mutability") {
    return { name, kind: "mutability", tagMutability: x.tagMutability === "IMMUTABLE" ? "IMMUTABLE" : "MUTABLE" };
  }
  if (x.kind === "scanning") {
    return { name, kind: "scanning", scanOnPush: x.scanOnPush === true };
  }
  if (x.kind === "lifecycle") {
    const policyText = str(x.policyText);
    check(policyText, lifecyclePolicyJsonError(policyText));
    return { name, kind: "lifecycle", policyText };
  }
  if (x.kind === "policy") {
    const policyText = str(x.policyText);
    check(policyText, policyJsonOrEmptyError(policyText));
    return { name, kind: "policy", policyText };
  }
  if (x.kind === "tags") {
    return { name, kind: "tags", tags: tagsParam(x.tags) };
  }
  throw bad("Unsupported repository update kind.");
}

export function pushSampleImageParam(v: unknown, fallbackName?: string) {
  const x = obj(v);
  const repositoryName = str(x.name).trim() || str(x.repositoryName).trim() || fallbackName || "";
  if (!repositoryName) throw bad("Specify a repository name.");
  const imageTag = check(str(x.imageTag).trim(), ecrImageTagError(str(x.imageTag).trim()));
  const architecture: "amd64" | "arm64" = x.architecture === "arm64" ? "arm64" : "amd64";
  const exposedPort = Math.round(num(x.exposedPort, 8080));
  return {
    repositoryName,
    imageTag,
    architecture,
    exposedPort,
    label: str(x.label).trim() || undefined,
  };
}

// ---------- ECS Parsers ----------

export function createClusterParam(v: unknown) {
  const x = obj(v);
  const name = check(str(x.name).trim(), ecsClusterNameError(str(x.name).trim()));
  const capacityProviders = strs(x.capacityProviders).filter((p) => p === "FARGATE" || p === "FARGATE_SPOT");
  return {
    name,
    containerInsights: x.containerInsights !== false,
    capacityProviders: capacityProviders.length ? capacityProviders : ["FARGATE", "FARGATE_SPOT"],
    tags: tagsParam(x.tags),
  };
}

export function registerTaskDefParam(v: unknown): RegisterTaskDefInput {
  const x = obj(v);
  const family = check(str(x.family).trim(), ecsFamilyNameError(str(x.family).trim()));
  const cpu = str(x.cpu).trim() || "256";
  const memory = str(x.memory).trim() || "512";

  const rawContainers = Array.isArray(x.containers) ? x.containers : [];
  const containers: EcsContainerDef[] = rawContainers.map((item) => {
    const c = obj(item);
    const portMappings = (Array.isArray(c.portMappings) ? c.portMappings : [])
      .map((p) => ({
        containerPort: Math.round(num(obj(p).containerPort, 0)),
        protocol: obj(p).protocol === "udp" ? ("udp" as const) : ("tcp" as const),
      }))
      .filter((p) => p.containerPort > 0);
    const environment = (Array.isArray(c.environment) ? c.environment : [])
      .map((e) => ({ name: str(obj(e).name).trim(), value: str(obj(e).value) }))
      .filter((e) => Boolean(e.name));
    const command = strs(c.command).map((s) => s.trim()).filter(Boolean);
    return {
      name: str(c.name).trim(),
      image: str(c.image).trim(),
      essential: c.essential !== false,
      portMappings,
      environment,
      command: command.length ? command : undefined,
      logGroup: str(c.logGroup).trim() || undefined,
      logRegion: str(c.logRegion).trim() || undefined,
      logStreamPrefix: str(c.logStreamPrefix).trim() || undefined,
    };
  });

  check(containers, ecsContainersError(containers));

  return {
    family,
    cpu,
    memory,
    executionRoleArn: str(x.executionRoleArn).trim() || "auto",
    taskRoleArn: str(x.taskRoleArn).trim() || undefined,
    containers,
    tags: tagsParam(x.tags),
  };
}

export function createServiceParam(v: unknown): CreateServiceInput {
  const x = obj(v);
  const cluster = str(x.cluster).trim();
  if (!cluster) throw bad("Select an ECS cluster.");
  const serviceName = check(str(x.serviceName).trim(), ecsServiceNameError(str(x.serviceName).trim()));
  const taskDefinition = str(x.taskDefinition).trim();
  if (!taskDefinition) throw bad("Select a task definition.");
  const desiredCount = Math.round(num(x.desiredCount, 1));
  if (!Number.isInteger(desiredCount) || desiredCount < 0 || desiredCount > 100) {
    throw bad("Desired tasks must be between 0 and 100.");
  }
  const subnetIds = strs(x.subnetIds).filter(Boolean);
  if (!subnetIds.length) throw bad("Select at least one subnet.");

  const loadBalancers = (Array.isArray(x.loadBalancers) ? x.loadBalancers : [])
    .map((item) => {
      const lb = obj(item);
      return {
        targetGroupArn: str(lb.targetGroupArn).trim(),
        containerName: str(lb.containerName).trim(),
        containerPort: Math.round(num(lb.containerPort, 80)),
      };
    })
    .filter((lb) => Boolean(lb.targetGroupArn && lb.containerName));

  return {
    cluster,
    serviceName,
    taskDefinition,
    desiredCount,
    subnetIds,
    securityGroupIds: strs(x.securityGroupIds).filter(Boolean),
    assignPublicIp: x.assignPublicIp !== false,
    loadBalancers,
    tags: tagsParam(x.tags),
  };
}

export function runTaskParam(v: unknown) {
  const x = obj(v);
  const cluster = str(x.cluster).trim();
  if (!cluster) throw bad("Specify an ECS cluster.");
  const taskDefinition = str(x.taskDefinition).trim();
  if (!taskDefinition) throw bad("Select a task definition.");
  const count = Math.round(num(x.count, 1));
  if (!Number.isInteger(count) || count < 1 || count > 10) {
    throw bad("Task count must be between 1 and 10.");
  }
  const subnetIds = strs(x.subnetIds).filter(Boolean);
  if (!subnetIds.length) throw bad("Select at least one subnet.");
  return {
    cluster,
    taskDefinition,
    count,
    subnetIds,
    securityGroupIds: strs(x.securityGroupIds).filter(Boolean),
    assignPublicIp: x.assignPublicIp !== false,
  };
}
