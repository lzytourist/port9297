/**
 * Shared types, Fargate CPU/memory matrix, status indicators, ARN helpers,
 * and validators for Amazon ECR and Amazon ECS.
 * Pure functions: safe in browser and server.
 */

export interface TagPair {
  key: string;
  value: string;
}

// ---------- Amazon ECR ----------

export interface EcrRepositorySummary {
  name: string;
  arn: string;
  uri: string;
  registryId: string;
  tagMutability: "MUTABLE" | "IMMUTABLE";
  scanOnPush: boolean;
  encryptionType: "AES256" | "KMS";
  kmsKey?: string;
  createdAt?: string;
}

export interface EcrImageSummary {
  digest: string;
  tags: string[];
  sizeBytes: number;
  pushedAt?: string;
  mediaType?: string;
}

export interface EcrPushCommands {
  login: string;
  build: string;
  tag: string;
  push: string;
}

export interface EcrRepositoryDetails extends EcrRepositorySummary {
  images: EcrImageSummary[];
  lifecyclePolicy: string | null;
  repositoryPolicy: string | null;
  pushCommands: EcrPushCommands;
  tags: TagPair[];
}

// ---------- Amazon ECS ----------

export const FARGATE_CPU_MEMORY = [
  {
    cpu: "256",
    label: ".25 vCPU (256)",
    memoryOptions: [
      { value: "512", label: "0.5 GB (512)" },
      { value: "1024", label: "1 GB (1024)" },
      { value: "2048", label: "2 GB (2048)" },
    ],
  },
  {
    cpu: "512",
    label: ".5 vCPU (512)",
    memoryOptions: [
      { value: "1024", label: "1 GB (1024)" },
      { value: "2048", label: "2 GB (2048)" },
      { value: "3072", label: "3 GB (3072)" },
      { value: "4096", label: "4 GB (4096)" },
    ],
  },
  {
    cpu: "1024",
    label: "1 vCPU (1024)",
    memoryOptions: [
      { value: "2048", label: "2 GB (2048)" },
      { value: "3072", label: "3 GB (3072)" },
      { value: "4096", label: "4 GB (4096)" },
      { value: "5120", label: "5 GB (5120)" },
      { value: "6144", label: "6 GB (6144)" },
      { value: "7168", label: "7 GB (7168)" },
      { value: "8192", label: "8 GB (8192)" },
    ],
  },
  {
    cpu: "2048",
    label: "2 vCPU (2048)",
    memoryOptions: [
      { value: "4096", label: "4 GB (4096)" },
      { value: "8192", label: "8 GB (8192)" },
      { value: "12288", label: "12 GB (12288)" },
      { value: "16384", label: "16 GB (16384)" },
    ],
  },
  {
    cpu: "4096",
    label: "4 vCPU (4096)",
    memoryOptions: [
      { value: "8192", label: "8 GB (8192)" },
      { value: "16384", label: "16 GB (16384)" },
      { value: "24576", label: "24 GB (24576)" },
      { value: "30720", label: "30 GB (30720)" },
    ],
  },
] as const;

export interface EcsClusterSummary {
  name: string;
  arn: string;
  status: string;
  runningTasksCount: number;
  pendingTasksCount: number;
  activeServicesCount: number;
  registeredContainerInstancesCount: number;
  capacityProviders: string[];
  containerInsights: boolean;
  tags: TagPair[];
}

export interface EcsContainerDef {
  name: string;
  image: string;
  essential: boolean;
  portMappings: { containerPort: number; protocol: "tcp" | "udp" }[];
  environment: { name: string; value: string }[];
  command?: string[];
  logGroup?: string;
  logRegion?: string;
  logStreamPrefix?: string;
}

export interface EcsTaskDefFamilySummary {
  family: string;
  latestRevision: number;
  latestArn: string;
  activeCount: number;
}

export interface EcsTaskDefRevisionItem {
  arn: string;
  family: string;
  revision: number;
}

export interface EcsTaskDefinitionDetails {
  arn: string;
  family: string;
  revision: number;
  status: string;
  networkMode: string;
  compatibilities: string[];
  cpu: string;
  memory: string;
  executionRoleArn?: string;
  taskRoleArn?: string;
  containers: EcsContainerDef[];
  registeredAt?: string;
  rawJson: string;
  tags: TagPair[];
}

export interface EcsDeploymentInfo {
  id: string;
  status: string;
  rolloutState?: string;
  taskDefinition: string;
  desiredCount: number;
  runningCount: number;
  pendingCount: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface EcsServiceEvent {
  id: string;
  createdAt?: string;
  message: string;
}

export interface EcsServiceSummary {
  name: string;
  arn: string;
  clusterArn: string;
  status: string;
  desiredCount: number;
  runningCount: number;
  pendingCount: number;
  launchType: string;
  taskDefinition: string;
  createdAt?: string;
}

export interface EcsTaskSummary {
  arn: string;
  id: string;
  clusterArn: string;
  taskDefinitionArn: string;
  lastStatus: string;
  desiredStatus: string;
  launchType: string;
  cpu?: string;
  memory?: string;
  group?: string;
  startedAt?: string;
  stoppedReason?: string;
  privateIp?: string;
  subnetId?: string;
  containers: {
    name: string;
    image?: string;
    lastStatus: string;
    exitCode?: number;
    reason?: string;
  }[];
}

export interface EcsServiceDetails extends EcsServiceSummary {
  subnetIds: string[];
  securityGroupIds: string[];
  assignPublicIp: boolean;
  loadBalancers: { targetGroupArn: string; containerName: string; containerPort: number }[];
  deployments: EcsDeploymentInfo[];
  events: EcsServiceEvent[];
  tasks: EcsTaskSummary[];
  tags: TagPair[];
}

export interface EcsClusterDetails {
  cluster: EcsClusterSummary;
  services: EcsServiceSummary[];
  tasks: EcsTaskSummary[];
}

// ---------- Status & ARN Helpers ----------

export type EcsStatusType = "success" | "in-progress" | "error" | "stopped" | "pending";

const TRANSITIONAL = new Set([
  "PROVISIONING",
  "PENDING",
  "ACTIVATING",
  "DEACTIVATING",
  "STOPPING",
  "DRAINING",
  "IN_PROGRESS",
]);

export function ecsStatusIndicator(status: string): { type: EcsStatusType; label: string } {
  const s = (status || "").toUpperCase();
  if (s === "ACTIVE" || s === "RUNNING" || s === "COMPLETED" || s === "PRIMARY") {
    return { type: "success", label: s };
  }
  if (TRANSITIONAL.has(s)) return { type: "in-progress", label: s };
  if (s === "INACTIVE" || s === "STOPPED" || s === "DEPROVISIONING") return { type: "stopped", label: s };
  if (s === "FAILED") return { type: "error", label: s };
  return { type: "pending", label: status || "UNKNOWN" };
}

export function pollEcs(statuses: (string | undefined)[]): number {
  return statuses.some((s) => Boolean(s && TRANSITIONAL.has(s.toUpperCase()))) ? 2000 : 0;
}

export function taskIdFromArn(arn: string): string {
  const idx = arn.lastIndexOf("/");
  return idx >= 0 ? arn.slice(idx + 1) : arn;
}

export function taskDefShort(arnOrRef: string): string {
  const marker = ":task-definition/";
  const idx = arnOrRef.indexOf(marker);
  return idx >= 0 ? arnOrRef.slice(idx + marker.length) : arnOrRef;
}

export function clusterNameFromArn(arn: string): string {
  const marker = ":cluster/";
  const idx = arn.indexOf(marker);
  return idx >= 0 ? arn.slice(idx + marker.length) : arn;
}

// ---------- Validators ----------

const ECR_REPO_RE = /^(?:[a-z0-9]+(?:[._-][a-z0-9]+)*\/)*[a-z0-9]+(?:[._-][a-z0-9]+)*$/;

export function ecrRepositoryNameError(name: string): string | null {
  if (!name) return "Enter a repository name.";
  if (name.length < 2 || name.length > 256) return "Repository name must be 2 to 256 characters long.";
  if (!ECR_REPO_RE.test(name)) {
    return "Repository name must start with a lowercase letter or digit and contain only lowercase letters, digits, ., _, -, and /.";
  }
  return null;
}

export function ecrImageTagError(tag: string): string | null {
  if (!tag) return "Enter an image tag.";
  if (tag.length > 128) return "Image tag must be 128 characters or fewer.";
  if (!/^[a-zA-Z0-9._-]+$/.test(tag)) {
    return "Image tag can contain only letters, digits, periods (.), underscores (_), and hyphens (-).";
  }
  return null;
}

export function ecsClusterNameError(name: string): string | null {
  if (!name) return "Enter a cluster name.";
  if (name.length > 255) return "Cluster name must be 255 characters or fewer.";
  if (!/^[a-zA-Z0-9_-]+$/.test(name)) {
    return "Cluster name can contain only letters, digits, hyphens (-), and underscores (_).";
  }
  return null;
}

export function ecsFamilyNameError(family: string): string | null {
  if (!family) return "Enter a task definition family name.";
  if (family.length > 255) return "Family name must be 255 characters or fewer.";
  if (!/^[a-zA-Z0-9_-]+$/.test(family)) {
    return "Family name can contain only letters, digits, hyphens (-), and underscores (_).";
  }
  return null;
}

export function ecsServiceNameError(name: string): string | null {
  if (!name) return "Enter a service name.";
  if (name.length > 255) return "Service name must be 255 characters or fewer.";
  if (!/^[a-zA-Z0-9_-]+$/.test(name)) {
    return "Service name can contain only letters, digits, hyphens (-), and underscores (_).";
  }
  return null;
}

export function ecsContainersError(containers: EcsContainerDef[]): string | null {
  if (!containers.length) return "Add at least one container definition.";
  const names = new Set<string>();
  let hasEssential = false;
  for (const c of containers) {
    if (!c.name || !/^[a-zA-Z0-9_-]{1,255}$/.test(c.name)) {
      return "Each container name must be 1 to 255 letters, digits, hyphens, or underscores.";
    }
    if (names.has(c.name)) return `Duplicate container name "${c.name}".`;
    names.add(c.name);
    if (!c.image.trim()) return `Enter an image URI for container "${c.name}".`;
    if (c.essential) hasEssential = true;
    for (const pm of c.portMappings) {
      if (!Number.isInteger(pm.containerPort) || pm.containerPort < 1 || pm.containerPort > 65535) {
        return `Port mapping for "${c.name}" must be between 1 and 65535.`;
      }
    }
  }
  if (!hasEssential) return "Mark at least one container as essential.";
  return null;
}

export function policyJsonOrEmptyError(json: string): string | null {
  const trimmed = json.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return "Policy must be a JSON object.";
    }
    if (!Array.isArray((parsed as { Statement?: unknown }).Statement)) {
      return 'Policy must contain a "Statement" array.';
    }
    return null;
  } catch {
    return "Policy must be valid JSON.";
  }
}

export function lifecyclePolicyJsonError(json: string): string | null {
  const trimmed = json.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return "Lifecycle policy must be a JSON object.";
    }
    if (!Array.isArray((parsed as { rules?: unknown }).rules)) {
      return 'Lifecycle policy must contain a "rules" array.';
    }
    return null;
  } catch {
    return "Lifecycle policy must be valid JSON.";
  }
}
