import "server-only";
import { GetMetricDataCommand, type MetricDataQuery } from "@aws-sdk/client-cloudwatch";
import { CreateLogGroupCommand } from "@aws-sdk/client-cloudwatch-logs";
import {
  CreateClusterCommand,
  CreateServiceCommand,
  DeleteClusterCommand,
  DeleteServiceCommand,
  DeregisterTaskDefinitionCommand,
  DescribeClustersCommand,
  DescribeServicesCommand,
  DescribeTaskDefinitionCommand,
  DescribeTasksCommand,
  ListClustersCommand,
  ListServicesCommand,
  ListTaskDefinitionFamiliesCommand,
  ListTaskDefinitionsCommand,
  ListTasksCommand,
  PutClusterCapacityProvidersCommand,
  RegisterTaskDefinitionCommand,
  RunTaskCommand,
  StopTaskCommand,
  TagResourceCommand,
  UntagResourceCommand,
  UpdateClusterSettingsCommand,
  UpdateServiceCommand,
  type Cluster,
  type ContainerDefinition,
  type ECSClient,
  type Service,
  type Task,
  type TaskDefinition,
} from "@aws-sdk/client-ecs";
import { CreateRoleCommand, GetRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  taskDefShort,
  taskIdFromArn,
  type EcsClusterDetails,
  type EcsClusterSummary,
  type EcsContainerDef,
  type EcsServiceDetails,
  type EcsServiceSummary,
  type EcsTaskDefFamilySummary,
  type EcsTaskDefRevisionItem,
  type EcsTaskDefinitionDetails,
  type EcsTaskSummary,
  type TagPair,
} from "@/lib/containers";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import type { MetricSeries } from "@/server/services/dynamodb-extras";
import type { Target } from "@/server/services/s3";

const ecs = (t: Target): Promise<ECSClient> => getClient("ecs", t.port, t.region);
const iso = (d?: Date) => d?.toISOString();

const DEFAULT_EXEC_ROLE = "ecsTaskExecutionRole";

function chunks<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/**
 * Ensures `ecsTaskExecutionRole` exists with permissions to pull ECR images,
 * write CloudWatch Logs, and read Secrets Manager / SSM parameters.
 */
export async function ensureEcsTaskExecutionRole(t: Target, roleName = DEFAULT_EXEC_ROLE): Promise<string> {
  const iam = await getClient("iam", t.port, t.region);
  let arn = "";
  try {
    const existing = await iam.send(new GetRoleCommand({ RoleName: roleName }));
    arn = existing.Role?.Arn ?? "";
  } catch {
    const created = await iam.send(
      new CreateRoleCommand({
        RoleName: roleName,
        Description: "ECS task execution role created by Port9297.",
        AssumeRolePolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: [
            {
              Effect: "Allow",
              Principal: { Service: "ecs-tasks.amazonaws.com" },
              Action: "sts:AssumeRole",
            },
          ],
        }),
      }),
    );
    arn = created.Role?.Arn ?? "";
  }

  await iam.send(
    new PutRolePolicyCommand({
      RoleName: roleName,
      PolicyName: "Port9297EcsTaskExecutionPolicy",
      PolicyDocument: JSON.stringify({
        Version: "2012-10-17",
        Statement: [
          {
            Effect: "Allow",
            Action: ["ecr:*", "logs:*", "secretsmanager:*", "ssm:*", "kms:*"],
            Resource: "*",
          },
        ],
      }),
    }),
  );

  return arn;
}

async function ensureLogGroup(t: Target, logGroupName: string) {
  const logs = await getClient("logs", t.port, t.region);
  await logs.send(new CreateLogGroupCommand({ logGroupName })).catch((e) => {
    if ((e as { name?: string }).name !== "ResourceAlreadyExistsException") throw e;
  });
}

function toClusterSummary(c: Cluster): EcsClusterSummary {
  const ci = c.settings?.find((s) => s.name === "containerInsights")?.value;
  return {
    name: c.clusterName ?? "",
    arn: c.clusterArn ?? "",
    status: c.status ?? "UNKNOWN",
    runningTasksCount: c.runningTasksCount ?? 0,
    pendingTasksCount: c.pendingTasksCount ?? 0,
    activeServicesCount: c.activeServicesCount ?? 0,
    registeredContainerInstancesCount: c.registeredContainerInstancesCount ?? 0,
    capacityProviders: c.capacityProviders ?? [],
    containerInsights: ci === "enabled" || ci === "enhanced",
    tags: (c.tags ?? [])
      .filter((x) => Boolean(x.key))
      .map((x) => ({ key: x.key!, value: x.value ?? "" }))
      .sort((a, b) => a.key.localeCompare(b.key)),
  };
}

function toServiceSummary(s: Service): EcsServiceSummary {
  return {
    name: s.serviceName ?? "",
    arn: s.serviceArn ?? "",
    clusterArn: s.clusterArn ?? "",
    status: s.status ?? "UNKNOWN",
    desiredCount: s.desiredCount ?? 0,
    runningCount: s.runningCount ?? 0,
    pendingCount: s.pendingCount ?? 0,
    launchType: s.launchType ?? "FARGATE",
    taskDefinition: s.taskDefinition ?? "",
    createdAt: iso(s.createdAt),
  };
}

function toTaskSummary(task: Task): EcsTaskSummary {
  const eni = task.attachments?.find((a) => a.type === "ElasticNetworkInterface");
  const detail = (name: string) => eni?.details?.find((d) => d.name === name)?.value;
  return {
    arn: task.taskArn ?? "",
    id: taskIdFromArn(task.taskArn ?? ""),
    clusterArn: task.clusterArn ?? "",
    taskDefinitionArn: task.taskDefinitionArn ?? "",
    lastStatus: task.lastStatus ?? "UNKNOWN",
    desiredStatus: task.desiredStatus ?? "UNKNOWN",
    launchType: task.launchType ?? "FARGATE",
    cpu: task.cpu,
    memory: task.memory,
    group: task.group,
    startedAt: iso(task.startedAt ?? task.createdAt),
    stoppedReason: task.stoppedReason,
    privateIp: detail("privateIPv4Address"),
    subnetId: detail("subnetId"),
    containers: (task.containers ?? []).map((c) => ({
      name: c.name ?? "",
      image: c.image,
      lastStatus: c.lastStatus ?? "UNKNOWN",
      exitCode: c.exitCode,
      reason: c.reason,
    })),
  };
}

function toContainerDef(c: ContainerDefinition): EcsContainerDef {
  const opts = c.logConfiguration?.options ?? {};
  return {
    name: c.name ?? "",
    image: c.image ?? "",
    essential: c.essential !== false,
    portMappings: (c.portMappings ?? [])
      .filter((p) => typeof p.containerPort === "number")
      .map((p) => ({
        containerPort: p.containerPort!,
        protocol: p.protocol === "udp" ? "udp" : "tcp",
      })),
    environment: (c.environment ?? [])
      .filter((e) => Boolean(e.name))
      .map((e) => ({ name: e.name!, value: e.value ?? "" })),
    command: c.command?.length ? c.command : undefined,
    logGroup: c.logConfiguration?.logDriver === "awslogs" ? opts["awslogs-group"] : undefined,
    logRegion: c.logConfiguration?.logDriver === "awslogs" ? opts["awslogs-region"] : undefined,
    logStreamPrefix: c.logConfiguration?.logDriver === "awslogs" ? opts["awslogs-stream-prefix"] : undefined,
  };
}

function toTaskDefDetails(td: TaskDefinition, tags: TagPair[]): EcsTaskDefinitionDetails {
  return {
    arn: td.taskDefinitionArn ?? "",
    family: td.family ?? "",
    revision: td.revision ?? 1,
    status: td.status ?? "ACTIVE",
    networkMode: td.networkMode ?? "awsvpc",
    compatibilities: td.requiresCompatibilities ?? td.compatibilities ?? [],
    cpu: td.cpu ?? "",
    memory: td.memory ?? "",
    executionRoleArn: td.executionRoleArn,
    taskRoleArn: td.taskRoleArn,
    containers: (td.containerDefinitions ?? []).map(toContainerDef),
    registeredAt: iso(td.registeredAt),
    rawJson: JSON.stringify(td, null, 2),
    tags,
  };
}

async function listClusterArns(client: ECSClient): Promise<string[]> {
  const out: string[] = [];
  let nextToken: string | undefined;
  do {
    const res = await client.send(new ListClustersCommand({ nextToken }));
    out.push(...(res.clusterArns ?? []));
    nextToken = res.nextToken;
  } while (nextToken);
  return out;
}

async function listServicesForCluster(client: ECSClient, cluster: string): Promise<EcsServiceSummary[]> {
  const arns: string[] = [];
  let nextToken: string | undefined;
  do {
    const res = await client.send(new ListServicesCommand({ cluster, nextToken }));
    arns.push(...(res.serviceArns ?? []));
    nextToken = res.nextToken;
  } while (nextToken);

  const services: EcsServiceSummary[] = [];
  for (const batch of chunks(arns, 10)) {
    const res = await client.send(new DescribeServicesCommand({ cluster, services: batch }));
    for (const s of res.services ?? []) {
      if (s.status !== "INACTIVE") services.push(toServiceSummary(s));
    }
  }
  return services.sort((a, b) => a.name.localeCompare(b.name));
}

async function listTasksForCluster(client: ECSClient, cluster: string, serviceName?: string): Promise<EcsTaskSummary[]> {
  const [runningRes, stoppedRes] = await Promise.all([
    client
      .send(new ListTasksCommand({ cluster, ...(serviceName ? { serviceName } : {}), desiredStatus: "RUNNING", maxResults: 50 }))
      .catch(() => ({ taskArns: [] })),
    client
      .send(new ListTasksCommand({ cluster, ...(serviceName ? { serviceName } : {}), desiredStatus: "STOPPED", maxResults: 25 }))
      .catch(() => ({ taskArns: [] })),
  ]);
  const arns = [...new Set([...(runningRes.taskArns ?? []), ...(stoppedRes.taskArns ?? [])])];
  if (!arns.length) return [];

  const tasks: EcsTaskSummary[] = [];
  for (const batch of chunks(arns, 100)) {
    const res = await client.send(new DescribeTasksCommand({ cluster, tasks: batch }));
    tasks.push(...(res.tasks ?? []).map(toTaskSummary));
  }
  return tasks.sort((a, b) => (b.startedAt ?? "").localeCompare(a.startedAt ?? ""));
}

// ---------- Clusters ----------

export async function countClusters(t: Target): Promise<number> {
  return (await listClusters(t)).length;
}

export async function listClusters(t: Target): Promise<EcsClusterSummary[]> {
  const client = await ecs(t);
  const arns = await listClusterArns(client);
  if (!arns.length) return [];

  const clusters: EcsClusterSummary[] = [];
  for (const batch of chunks(arns, 100)) {
    const res = await client.send(
      new DescribeClustersCommand({ clusters: batch, include: ["SETTINGS", "STATISTICS", "TAGS"] }),
    );
    for (const c of res.clusters ?? []) {
      if (c.status !== "INACTIVE") clusters.push(toClusterSummary(c));
    }
  }
  return clusters.sort((a, b) => a.name.localeCompare(b.name));
}

export async function getCluster(t: Target, name: string): Promise<EcsClusterDetails> {
  const client = await ecs(t);
  const res = await client.send(
    new DescribeClustersCommand({ clusters: [name], include: ["SETTINGS", "STATISTICS", "TAGS"] }),
  );
  const c = res.clusters?.[0];
  if (!c || c.status === "INACTIVE") {
    throw new HttpError(404, "ClusterNotFoundException", `ECS cluster '${name}' not found.`);
  }
  const [services, tasks] = await Promise.all([
    listServicesForCluster(client, name).catch(() => []),
    listTasksForCluster(client, name).catch(() => []),
  ]);
  return { cluster: toClusterSummary(c), services, tasks };
}

export async function createCluster(
  t: Target,
  input: { name: string; containerInsights: boolean; capacityProviders: string[]; tags: TagPair[] },
) {
  const client = await ecs(t);
  const res = await client.send(
    new CreateClusterCommand({
      clusterName: input.name,
      settings: [{ name: "containerInsights", value: input.containerInsights ? "enabled" : "disabled" }],
      ...(input.capacityProviders.length ? { capacityProviders: input.capacityProviders } : {}),
      ...(input.tags.length ? { tags: input.tags.map((x) => ({ key: x.key, value: x.value })) } : {}),
    }),
  );
  return { name: res.cluster?.clusterName ?? input.name, arn: res.cluster?.clusterArn ?? "" };
}

export async function updateCluster(
  t: Target,
  input:
    | { name: string; kind: "settings"; containerInsights: boolean; capacityProviders?: string[] }
    | { name: string; kind: "tags"; tags: TagPair[] },
) {
  const client = await ecs(t);
  if (input.kind === "settings") {
    await client.send(
      new UpdateClusterSettingsCommand({
        cluster: input.name,
        settings: [{ name: "containerInsights", value: input.containerInsights ? "enabled" : "disabled" }],
      }),
    );
    if (input.capacityProviders) {
      await client.send(
        new PutClusterCapacityProvidersCommand({
          cluster: input.name,
          capacityProviders: input.capacityProviders,
          defaultCapacityProviderStrategy: [],
        }),
      );
    }
    return;
  }

  const desc = await client.send(new DescribeClustersCommand({ clusters: [input.name], include: ["TAGS"] }));
  const c = desc.clusters?.[0];
  if (!c?.clusterArn) throw new HttpError(404, "ClusterNotFoundException", `ECS cluster '${input.name}' not found.`);
  const current = c.tags ?? [];
  const nextKeys = new Set(input.tags.map((x) => x.key));
  const removed = current.map((x) => x.key!).filter((k) => Boolean(k) && !nextKeys.has(k));
  if (removed.length) await client.send(new UntagResourceCommand({ resourceArn: c.clusterArn, tagKeys: removed }));
  if (input.tags.length) {
    await client.send(
      new TagResourceCommand({
        resourceArn: c.clusterArn,
        tags: input.tags.map((x) => ({ key: x.key, value: x.value })),
      }),
    );
  }
}

export async function deleteCluster(t: Target, name: string) {
  const client = await ecs(t);
  await client.send(new DeleteClusterCommand({ cluster: name }));
}

// ---------- Task Definitions ----------

export async function listTaskDefinitions(t: Target, familyPrefix?: string): Promise<EcsTaskDefRevisionItem[]> {
  const client = await ecs(t);
  const arns: string[] = [];
  let nextToken: string | undefined;
  do {
    const res = await client.send(
      new ListTaskDefinitionsCommand({
        ...(familyPrefix ? { familyPrefix } : {}),
        status: "ACTIVE",
        sort: "DESC",
        nextToken,
      }),
    );
    arns.push(...(res.taskDefinitionArns ?? []));
    nextToken = res.nextToken;
  } while (nextToken);

  return arns.map((arn) => {
    const short = taskDefShort(arn);
    const colon = short.lastIndexOf(":");
    const family = colon >= 0 ? short.slice(0, colon) : short;
    const revision = colon >= 0 ? Number(short.slice(colon + 1)) || 1 : 1;
    return { arn, family, revision };
  });
}

export async function listTaskDefinitionFamilies(t: Target): Promise<EcsTaskDefFamilySummary[]> {
  const client = await ecs(t);
  const families: string[] = [];
  let nextToken: string | undefined;
  do {
    const res = await client.send(new ListTaskDefinitionFamiliesCommand({ status: "ACTIVE", nextToken }));
    families.push(...(res.families ?? []));
    nextToken = res.nextToken;
  } while (nextToken);

  const allDefs = await listTaskDefinitions(t);
  const byFamily = new Map<string, EcsTaskDefRevisionItem[]>();
  for (const d of allDefs) {
    const list = byFamily.get(d.family) ?? [];
    list.push(d);
    byFamily.set(d.family, list);
  }

  return families
    .map((family) => {
      const revs = (byFamily.get(family) ?? []).sort((a, b) => b.revision - a.revision);
      return {
        family,
        latestRevision: revs[0]?.revision ?? 1,
        latestArn: revs[0]?.arn ?? "",
        activeCount: revs.length,
      };
    })
    .sort((a, b) => a.family.localeCompare(b.family));
}

export async function getTaskDefinition(t: Target, taskDef: string): Promise<EcsTaskDefinitionDetails> {
  const client = await ecs(t);
  try {
    const res = await client.send(new DescribeTaskDefinitionCommand({ taskDefinition: taskDef, include: ["TAGS"] }));
    if (!res.taskDefinition) {
      throw new HttpError(404, "ClientException", `Task definition '${taskDef}' not found.`);
    }
    const tags: TagPair[] = (res.tags ?? [])
      .filter((x) => Boolean(x.key))
      .map((x) => ({ key: x.key!, value: x.value ?? "" }))
      .sort((a, b) => a.key.localeCompare(b.key));
    return toTaskDefDetails(res.taskDefinition, tags);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    if ((err as { name?: string }).name === "ClientException") {
      throw new HttpError(404, "ClientException", `Task definition '${taskDef}' not found.`);
    }
    throw err;
  }
}

export interface RegisterTaskDefInput {
  family: string;
  cpu: string;
  memory: string;
  executionRoleArn?: string;
  taskRoleArn?: string;
  containers: EcsContainerDef[];
  tags: TagPair[];
}

export async function registerTaskDefinition(t: Target, input: RegisterTaskDefInput) {
  const client = await ecs(t);
  const executionRoleArn =
    !input.executionRoleArn || input.executionRoleArn === "auto"
      ? await ensureEcsTaskExecutionRole(t)
      : input.executionRoleArn;

  for (const c of input.containers) {
    if (c.logGroup?.trim()) {
      await ensureLogGroup(t, c.logGroup.trim());
    }
  }

  const res = await client.send(
    new RegisterTaskDefinitionCommand({
      family: input.family,
      networkMode: "awsvpc",
      requiresCompatibilities: ["FARGATE"],
      cpu: input.cpu,
      memory: input.memory,
      executionRoleArn,
      ...(input.taskRoleArn ? { taskRoleArn: input.taskRoleArn } : {}),
      containerDefinitions: input.containers.map((c) => ({
        name: c.name,
        image: c.image,
        essential: c.essential,
        ...(c.portMappings.length
          ? { portMappings: c.portMappings.map((p) => ({ containerPort: p.containerPort, protocol: p.protocol })) }
          : {}),
        ...(c.environment.length ? { environment: c.environment.map((e) => ({ name: e.name, value: e.value })) } : {}),
        ...(c.command?.length ? { command: c.command } : {}),
        ...(c.logGroup?.trim()
          ? {
              logConfiguration: {
                logDriver: "awslogs",
                options: {
                  "awslogs-group": c.logGroup.trim(),
                  "awslogs-region": c.logRegion?.trim() || t.region,
                  "awslogs-stream-prefix": c.logStreamPrefix?.trim() || "ecs",
                },
              },
            }
          : {}),
      })),
      ...(input.tags.length ? { tags: input.tags.map((x) => ({ key: x.key, value: x.value })) } : {}),
    }),
  );

  const td = res.taskDefinition;
  const family = td?.family ?? input.family;
  const revision = td?.revision ?? 1;
  return {
    arn: td?.taskDefinitionArn ?? "",
    family,
    revision,
    id: `${family}:${revision}`,
  };
}

export async function deregisterTaskDefinition(t: Target, taskDef: string) {
  const client = await ecs(t);
  await client.send(new DeregisterTaskDefinitionCommand({ taskDefinition: taskDef }));
}

// ---------- Services & Tasks ----------

export interface CreateServiceInput {
  cluster: string;
  serviceName: string;
  taskDefinition: string;
  desiredCount: number;
  subnetIds: string[];
  securityGroupIds: string[];
  assignPublicIp: boolean;
  loadBalancers: { targetGroupArn: string; containerName: string; containerPort: number }[];
  tags: TagPair[];
}

export async function createService(t: Target, input: CreateServiceInput) {
  const client = await ecs(t);
  const res = await client.send(
    new CreateServiceCommand({
      cluster: input.cluster,
      serviceName: input.serviceName,
      taskDefinition: input.taskDefinition,
      desiredCount: input.desiredCount,
      launchType: "FARGATE",
      networkConfiguration: {
        awsvpcConfiguration: {
          subnets: input.subnetIds,
          ...(input.securityGroupIds.length ? { securityGroups: input.securityGroupIds } : {}),
          assignPublicIp: input.assignPublicIp ? "ENABLED" : "DISABLED",
        },
      },
      ...(input.loadBalancers.length ? { loadBalancers: input.loadBalancers } : {}),
      ...(input.tags.length ? { tags: input.tags.map((x) => ({ key: x.key, value: x.value })) } : {}),
    }),
  );
  return {
    name: res.service?.serviceName ?? input.serviceName,
    arn: res.service?.serviceArn ?? "",
  };
}

export async function getService(t: Target, input: { cluster: string; service: string }): Promise<EcsServiceDetails> {
  const client = await ecs(t);
  const res = await client.send(
    new DescribeServicesCommand({ cluster: input.cluster, services: [input.service], include: ["TAGS"] }),
  );
  const s = res.services?.[0];
  if (!s || s.status === "INACTIVE") {
    throw new HttpError(404, "ServiceNotFoundException", `ECS service '${input.service}' not found.`);
  }
  const tasks = await listTasksForCluster(client, input.cluster, input.service).catch(() => []);
  const awsvpc = s.networkConfiguration?.awsvpcConfiguration;

  return {
    ...toServiceSummary(s),
    subnetIds: awsvpc?.subnets ?? [],
    securityGroupIds: awsvpc?.securityGroups ?? [],
    assignPublicIp: awsvpc?.assignPublicIp === "ENABLED",
    loadBalancers: (s.loadBalancers ?? [])
      .filter((lb) => Boolean(lb.targetGroupArn))
      .map((lb) => ({
        targetGroupArn: lb.targetGroupArn!,
        containerName: lb.containerName ?? "",
        containerPort: lb.containerPort ?? 80,
      })),
    deployments: (s.deployments ?? []).map((d) => ({
      id: d.id ?? "",
      status: d.status ?? "",
      rolloutState: d.rolloutState,
      taskDefinition: d.taskDefinition ?? "",
      desiredCount: d.desiredCount ?? 0,
      runningCount: d.runningCount ?? 0,
      pendingCount: d.pendingCount ?? 0,
      createdAt: iso(d.createdAt),
      updatedAt: iso(d.updatedAt),
    })),
    events: (s.events ?? []).slice(0, 40).map((e) => ({
      id: e.id ?? "",
      createdAt: iso(e.createdAt),
      message: e.message ?? "",
    })),
    tasks,
    tags: (s.tags ?? [])
      .filter((x) => Boolean(x.key))
      .map((x) => ({ key: x.key!, value: x.value ?? "" }))
      .sort((a, b) => a.key.localeCompare(b.key)),
  };
}

export async function updateService(
  t: Target,
  input: {
    cluster: string;
    service: string;
    desiredCount?: number;
    taskDefinition?: string;
    forceNewDeployment?: boolean;
  },
) {
  const client = await ecs(t);
  await client.send(
    new UpdateServiceCommand({
      cluster: input.cluster,
      service: input.service,
      ...(typeof input.desiredCount === "number" ? { desiredCount: input.desiredCount } : {}),
      ...(input.taskDefinition ? { taskDefinition: input.taskDefinition } : {}),
      ...(input.forceNewDeployment ? { forceNewDeployment: true } : {}),
    }),
  );
}

export async function deleteService(t: Target, input: { cluster: string; service: string }) {
  const client = await ecs(t);
  await client.send(new DeleteServiceCommand({ cluster: input.cluster, service: input.service, force: true }));
}

export async function runTask(
  t: Target,
  input: {
    cluster: string;
    taskDefinition: string;
    count: number;
    subnetIds: string[];
    securityGroupIds: string[];
    assignPublicIp: boolean;
  },
) {
  const client = await ecs(t);
  const res = await client.send(
    new RunTaskCommand({
      cluster: input.cluster,
      taskDefinition: input.taskDefinition,
      count: input.count,
      launchType: "FARGATE",
      networkConfiguration: {
        awsvpcConfiguration: {
          subnets: input.subnetIds,
          ...(input.securityGroupIds.length ? { securityGroups: input.securityGroupIds } : {}),
          assignPublicIp: input.assignPublicIp ? "ENABLED" : "DISABLED",
        },
      },
    }),
  );
  if (res.failures?.length && !(res.tasks?.length)) {
    throw new HttpError(400, "RunTaskFailed", res.failures[0].reason || "Failed to start task.");
  }
  return {
    taskArns: (res.tasks ?? []).map((x) => x.taskArn!).filter(Boolean),
  };
}

export async function stopTask(t: Target, input: { cluster: string; task: string; reason?: string }) {
  const client = await ecs(t);
  await client.send(
    new StopTaskCommand({
      cluster: input.cluster,
      task: input.task,
      reason: input.reason || "Stopped from Port9297 console",
    }),
  );
}

export async function getClusterMetrics(t: Target, input: { clusterName: string; hours: number }) {
  const cw = await getClient("cloudwatch", t.port, t.region);
  const end = new Date();
  const start = new Date(end.getTime() - input.hours * 3600_000);
  const period = input.hours <= 3 ? 60 : input.hours <= 24 ? 300 : 3600;
  const dim = [{ Name: "ClusterName", Value: input.clusterName }];

  const defs = [
    { group: "taskCount", id: "tc", metric: "TaskCount", label: "Task count" },
    { group: "serviceCount", id: "sc", metric: "ServiceCount", label: "Service count" },
    { group: "memoryUtilized", id: "mu", metric: "MemoryUtilized", label: "Memory utilized (MiB)" },
    { group: "networkBytes", id: "nrx", metric: "NetworkRxBytes", label: "Network RX bytes" },
    { group: "networkBytes", id: "ntx", metric: "NetworkTxBytes", label: "Network TX bytes" },
  ] as const;

  const queries: MetricDataQuery[] = defs.map((d) => ({
    Id: d.id,
    MetricStat: { Metric: { Namespace: "ECS/ContainerInsights", MetricName: d.metric, Dimensions: dim }, Period: period, Stat: "Average" },
  }));

  const res = await cw
    .send(new GetMetricDataCommand({ StartTime: start, EndTime: end, MetricDataQueries: queries }))
    .catch(() => ({ MetricDataResults: [] }));

  const out: Record<string, MetricSeries[]> = {
    taskCount: [],
    serviceCount: [],
    memoryUtilized: [],
    networkBytes: [],
  };

  for (const d of defs) {
    const r = res.MetricDataResults?.find((x) => x.Id === d.id);
    const points = (r?.Timestamps ?? [])
      .map((ts, i) => ({ x: ts.toISOString(), y: r!.Values![i] }))
      .sort((a, b) => a.x.localeCompare(b.x));
    if (points.length) out[d.group].push({ id: d.id, label: d.label, points });
  }
  return out;
}
