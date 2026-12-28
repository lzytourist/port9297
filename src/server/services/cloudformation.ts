import "server-only";
import {
  CancelUpdateStackCommand,
  ContinueUpdateRollbackCommand,
  CreateChangeSetCommand,
  CreateStackCommand,
  DeleteChangeSetCommand,
  DeleteStackCommand,
  DescribeChangeSetCommand,
  DescribeStackDriftDetectionStatusCommand,
  DescribeStackEventsCommand,
  DescribeStackResourceDriftsCommand,
  DescribeStacksCommand,
  DetectStackDriftCommand,
  ExecuteChangeSetCommand,
  GetStackPolicyCommand,
  GetTemplateCommand,
  GetTemplateSummaryCommand,
  ListChangeSetsCommand,
  ListExportsCommand,
  ListImportsCommand,
  ListStackResourcesCommand,
  ListStacksCommand,
  RollbackStackCommand,
  SetStackPolicyCommand,
  UpdateStackCommand,
  UpdateTerminationProtectionCommand,
  type Capability,
  type CloudFormationClient,
  type Parameter,
  type Tag,
} from "@aws-sdk/client-cloudformation";
import { ListRolesCommand } from "@aws-sdk/client-iam";
import { ListBucketsCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { ListTopicsCommand } from "@aws-sdk/client-sns";
import {
  consoleHrefForResource,
  normalizeTemplateUrl,
  stackNameFromId,
  type CfnCapability,
  type CfnWizardOptions,
  type ChangeSetDetails,
  type ChangeSetSummary,
  type ResourceChangeItem,
  type ResourceDrift,
  type StackDetails,
  type StackEvent,
  type StackExport,
  type StackFilter,
  type StackOnFailure,
  type StackParameterVal,
  type StackResource,
  type StackSummary,
  type TagPair,
  type TemplateSummaryResult,
} from "@/lib/cloudformation";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import type { Target } from "@/server/services/s3";

const cfn = (t: Target): Promise<CloudFormationClient> => getClient("cloudformation", t.port, t.region);
const iso = (d?: Date) => d?.toISOString();
const sdkTags = (tags: TagPair[]): Tag[] => tags.map((x) => ({ Key: x.key, Value: x.value }));

async function pages<T>(fetch: (nextToken?: string) => Promise<{ items?: T[]; next?: string }>): Promise<T[]> {
  const out: T[] = [];
  let token: string | undefined;
  do {
    const page = await fetch(token);
    out.push(...(page.items ?? []));
    token = page.next;
  } while (token);
  return out;
}

function toSdkParameters(params: StackParameterVal[]): Parameter[] {
  return params.map((p) =>
    p.usePreviousValue
      ? { ParameterKey: p.key, UsePreviousValue: true }
      : { ParameterKey: p.key, ParameterValue: p.value },
  );
}

// ---------- Overview & Stacks ----------

export async function countActiveStacks(t: Target): Promise<number> {
  const client = await cfn(t);
  const all = await pages(async (NextToken) => {
    const r = await client.send(new ListStacksCommand({ NextToken }));
    return { items: r.StackSummaries, next: r.NextToken };
  });
  return all.filter((s) => s.StackStatus !== "DELETE_COMPLETE").length;
}

export async function listStacks(t: Target, filter: StackFilter = "active"): Promise<StackSummary[]> {
  const client = await cfn(t);
  const raw = await pages(async (NextToken) => {
    const r = await client.send(new ListStacksCommand({ NextToken }));
    return { items: r.StackSummaries, next: r.NextToken };
  });

  return raw
    .filter((s) => {
      if (filter === "active") return s.StackStatus !== "DELETE_COMPLETE";
      if (filter === "deleted") return s.StackStatus === "DELETE_COMPLETE";
      return true;
    })
    .map((s) => ({
      id: s.StackId ?? s.StackName ?? "",
      name: s.StackName ?? "",
      status: s.StackStatus ?? "UNKNOWN",
      statusReason: s.StackStatusReason,
      description: s.TemplateDescription,
      createdAt: iso(s.CreationTime),
      updatedAt: iso(s.LastUpdatedTime),
      deletedAt: iso(s.DeletionTime),
      driftStatus: s.DriftInformation?.StackDriftStatus ?? "NOT_CHECKED",
      lastDriftCheckAt: iso(s.DriftInformation?.LastCheckTimestamp),
      parentId: s.ParentId,
      rootId: s.RootId,
    }))
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

export async function getStack(t: Target, idOrName: string): Promise<StackDetails> {
  const client = await cfn(t);
  const res = await client.send(new DescribeStacksCommand({ StackName: idOrName }));
  const s = res.Stacks?.[0];
  if (!s) throw new HttpError(404, "StackNotFoundException", `Stack '${idOrName}' does not exist.`);

  return {
    id: s.StackId ?? s.StackName ?? idOrName,
    name: s.StackName ?? stackNameFromId(idOrName),
    status: s.StackStatus ?? "UNKNOWN",
    statusReason: s.StackStatusReason,
    description: s.Description,
    createdAt: iso(s.CreationTime),
    updatedAt: iso(s.LastUpdatedTime),
    deletedAt: iso(s.DeletionTime),
    driftStatus: s.DriftInformation?.StackDriftStatus ?? "NOT_CHECKED",
    lastDriftCheckAt: iso(s.DriftInformation?.LastCheckTimestamp),
    parentId: s.ParentId,
    rootId: s.RootId,
    parameters: (s.Parameters ?? []).map((p) => ({
      key: p.ParameterKey ?? "",
      value: p.ParameterValue ?? "",
      resolvedValue: p.ResolvedValue,
      usePreviousValue: p.UsePreviousValue,
    })),
    outputs: (s.Outputs ?? []).map((o) => ({
      key: o.OutputKey ?? "",
      value: o.OutputValue ?? "",
      description: o.Description,
      exportName: o.ExportName,
    })),
    capabilities: s.Capabilities ?? [],
    roleArn: s.RoleARN,
    notificationArns: s.NotificationARNs ?? [],
    disableRollback: Boolean(s.DisableRollback),
    terminationProtection: Boolean(s.EnableTerminationProtection),
    timeoutInMinutes: s.TimeoutInMinutes,
    tags: (s.Tags ?? []).map((x) => ({ key: x.Key ?? "", value: x.Value ?? "" })),
    changeSetId: s.ChangeSetId,
  };
}

export async function listStackEvents(t: Target, idOrName: string): Promise<StackEvent[]> {
  const client = await cfn(t);
  const raw = await pages(async (NextToken) => {
    const r = await client.send(new DescribeStackEventsCommand({ StackName: idOrName, NextToken }));
    return { items: r.StackEvents, next: r.NextToken };
  });
  return raw.map((e) => ({
    id: e.EventId ?? `${e.LogicalResourceId}-${e.Timestamp?.toISOString() ?? ""}`,
    timestamp: iso(e.Timestamp),
    logicalId: e.LogicalResourceId ?? "",
    physicalId: e.PhysicalResourceId,
    resourceType: e.ResourceType ?? "",
    status: e.ResourceStatus ?? "",
    statusReason: e.ResourceStatusReason,
  }));
}

export async function listStackResources(t: Target, idOrName: string): Promise<StackResource[]> {
  const client = await cfn(t);
  const raw = await pages(async (NextToken) => {
    const r = await client.send(new ListStackResourcesCommand({ StackName: idOrName, NextToken }));
    return { items: r.StackResourceSummaries, next: r.NextToken };
  }).catch(() => []);

  return raw.map((r) => ({
    logicalId: r.LogicalResourceId ?? "",
    physicalId: r.PhysicalResourceId,
    resourceType: r.ResourceType ?? "",
    status: r.ResourceStatus ?? "",
    statusReason: r.ResourceStatusReason,
    updatedAt: iso(r.LastUpdatedTimestamp),
    driftStatus: r.DriftInformation?.StackResourceDriftStatus ?? "NOT_CHECKED",
    consoleHref: consoleHrefForResource(r.ResourceType ?? "", r.PhysicalResourceId),
  }));
}

export async function getStackTemplate(t: Target, idOrName: string, stage: "Original" | "Processed" = "Original") {
  const client = await cfn(t);
  const res = await client.send(new GetTemplateCommand({ StackName: idOrName, TemplateStage: stage }));
  const rawBody = res.TemplateBody as unknown;
  const templateBody = typeof rawBody === "string" ? rawBody : JSON.stringify(rawBody ?? "", null, 2);
  return {
    templateBody,
    stagesAvailable: res.StagesAvailable ?? ["Original", "Processed"],
  };
}

export async function getStackPolicy(t: Target, idOrName: string) {
  const client = await cfn(t);
  const res = await client.send(new GetStackPolicyCommand({ StackName: idOrName }));
  return { policyBody: res.StackPolicyBody ?? "" };
}

export async function setStackPolicy(t: Target, idOrName: string, policyBody: string) {
  const client = await cfn(t);
  await client.send(new SetStackPolicyCommand({ StackName: idOrName, StackPolicyBody: policyBody }));
}

// ---------- Template Inspection & Wizard Options ----------

export async function inspectTemplate(
  t: Target,
  input: { templateBody?: string; templateUrl?: string },
): Promise<TemplateSummaryResult> {
  const client = await cfn(t);
  const res = await client.send(
    new GetTemplateSummaryCommand(
      input.templateUrl
        ? { TemplateURL: normalizeTemplateUrl(input.templateUrl) }
        : { TemplateBody: input.templateBody },
    ),
  );

  const resources: { logicalId: string; type: string }[] = [];
  for (const summary of res.ResourceIdentifierSummaries ?? []) {
    const type = summary.ResourceType ?? "";
    for (const logicalId of summary.LogicalResourceIds ?? []) {
      resources.push({ logicalId, type });
    }
  }
  resources.sort((a, b) => a.logicalId.localeCompare(b.logicalId));

  return {
    description: res.Description,
    version: res.Version,
    parameters: (res.Parameters ?? []).map((p) => ({
      key: p.ParameterKey ?? "",
      defaultValue: p.DefaultValue,
      type: p.ParameterType ?? "String",
      noEcho: Boolean(p.NoEcho),
      description: p.Description,
      allowedValues: p.ParameterConstraints?.AllowedValues,
    })),
    capabilities: res.Capabilities ?? [],
    capabilitiesReason: res.CapabilitiesReason,
    resourceTypes: res.ResourceTypes ?? [],
    resources,
  };
}

export async function listWizardOptions(t: Target): Promise<CfnWizardOptions> {
  const [sns, iam, s3] = await Promise.all([
    getClient("sns", t.port, t.region),
    getClient("iam", t.port, t.region),
    getClient("s3", t.port, t.region),
  ]);

  const [topicsRes, rolesRes, bucketsRes] = await Promise.all([
    sns.send(new ListTopicsCommand({})).catch(() => ({ Topics: [] })),
    iam.send(new ListRolesCommand({ MaxItems: 100 })).catch(() => ({ Roles: [] })),
    s3.send(new ListBucketsCommand({})).catch(() => ({ Buckets: [] })),
  ]);

  const topics = (topicsRes.Topics ?? [])
    .map((x) => x.TopicArn ?? "")
    .filter(Boolean)
    .map((arn) => ({ arn, name: arn.split(":").pop() ?? arn }));

  const roles = (rolesRes.Roles ?? [])
    .filter((r) => r.Arn && r.RoleName)
    .map((r) => ({ name: r.RoleName!, arn: r.Arn! }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const templateExt = /\.(ya?ml|json|template)$/i;
  const bucketNames = (bucketsRes.Buckets ?? [])
    .map((b) => b.Name ?? "")
    .filter(Boolean)
    .slice(0, 15);
  const objectLists = await Promise.all(
    bucketNames.map(async (bucket) => {
      const r = await s3.send(new ListObjectsV2Command({ Bucket: bucket, MaxKeys: 50 })).catch(() => ({ Contents: [] }));
      return (r.Contents ?? [])
        .map((o) => o.Key ?? "")
        .filter((key) => templateExt.test(key))
        .map((key) => ({ bucket, key, url: `https://${bucket}.s3.amazonaws.com/${key}` }));
    }),
  );

  return {
    topics,
    roles,
    s3Templates: objectLists.flat().sort((a, b) => a.url.localeCompare(b.url)),
  };
}

// ---------- Create, Update, Actions, Delete ----------

export interface CreateStackInput {
  stackName: string;
  templateBody?: string;
  templateUrl?: string;
  parameters: StackParameterVal[];
  capabilities: CfnCapability[];
  onFailure: StackOnFailure;
  terminationProtection: boolean;
  timeoutInMinutes?: number;
  roleArn?: string;
  notificationArns: string[];
  stackPolicyBody?: string;
  tags: TagPair[];
}

export async function createStack(t: Target, input: CreateStackInput) {
  const client = await cfn(t);
  // Never pass both OnFailure and DisableRollback: CloudFormation rejects the combination.
  const res = await client.send(
    new CreateStackCommand({
      StackName: input.stackName,
      ...(input.templateUrl
        ? { TemplateURL: normalizeTemplateUrl(input.templateUrl) }
        : { TemplateBody: input.templateBody }),
      ...(input.parameters.length ? { Parameters: toSdkParameters(input.parameters) } : {}),
      ...(input.capabilities.length ? { Capabilities: input.capabilities as Capability[] } : {}),
      OnFailure: input.onFailure,
      EnableTerminationProtection: input.terminationProtection,
      ...(input.timeoutInMinutes ? { TimeoutInMinutes: input.timeoutInMinutes } : {}),
      ...(input.roleArn ? { RoleARN: input.roleArn } : {}),
      ...(input.notificationArns.length ? { NotificationARNs: input.notificationArns } : {}),
      ...(input.stackPolicyBody ? { StackPolicyBody: input.stackPolicyBody } : {}),
      ...(input.tags.length ? { Tags: sdkTags(input.tags) } : {}),
    }),
  );
  return { stackId: res.StackId ?? input.stackName };
}

export interface UpdateStackInput {
  id: string;
  usePreviousTemplate: boolean;
  templateBody?: string;
  templateUrl?: string;
  parameters: StackParameterVal[];
  capabilities: CfnCapability[];
  roleArn?: string;
  notificationArns?: string[];
  stackPolicyBody?: string;
  tags: TagPair[];
}

export async function updateStack(t: Target, input: UpdateStackInput) {
  const client = await cfn(t);
  const res = await client.send(
    new UpdateStackCommand({
      StackName: input.id,
      ...(input.usePreviousTemplate
        ? { UsePreviousTemplate: true }
        : input.templateUrl
          ? { TemplateURL: normalizeTemplateUrl(input.templateUrl) }
          : { TemplateBody: input.templateBody }),
      ...(input.parameters.length ? { Parameters: toSdkParameters(input.parameters) } : {}),
      ...(input.capabilities.length ? { Capabilities: input.capabilities as Capability[] } : {}),
      ...(input.roleArn ? { RoleARN: input.roleArn } : {}),
      ...(input.notificationArns ? { NotificationARNs: input.notificationArns } : {}),
      ...(input.stackPolicyBody ? { StackPolicyBody: input.stackPolicyBody } : {}),
      Tags: sdkTags(input.tags),
    }),
  );
  return { stackId: res.StackId ?? input.id };
}

export async function runStackAction(
  t: Target,
  input:
    | { id: string; action: "termination-protection"; enabled: boolean }
    | { id: string; action: "cancel-update" | "continue-rollback" | "rollback" },
) {
  const client = await cfn(t);
  if (input.action === "termination-protection") {
    await client.send(
      new UpdateTerminationProtectionCommand({
        StackName: input.id,
        EnableTerminationProtection: input.enabled,
      }),
    );
  } else if (input.action === "cancel-update") {
    await client.send(new CancelUpdateStackCommand({ StackName: input.id }));
  } else if (input.action === "continue-rollback") {
    await client.send(new ContinueUpdateRollbackCommand({ StackName: input.id }));
  } else {
    await client.send(new RollbackStackCommand({ StackName: input.id }));
  }
}

export async function deleteStack(t: Target, input: { id: string; retainResources?: string[] }) {
  const client = await cfn(t);
  await client.send(
    new DeleteStackCommand({
      StackName: input.id,
      ...(input.retainResources?.length ? { RetainResources: input.retainResources } : {}),
    }),
  );
}

// ---------- Change Sets ----------

export async function listChangeSets(t: Target, stackIdOrName: string): Promise<ChangeSetSummary[]> {
  const client = await cfn(t);
  const raw = await pages(async (NextToken) => {
    const r = await client.send(new ListChangeSetsCommand({ StackName: stackIdOrName, NextToken }));
    return { items: r.Summaries, next: r.NextToken };
  }).catch(() => []);

  return raw
    .map((cs) => ({
      id: cs.ChangeSetId ?? cs.ChangeSetName ?? "",
      name: cs.ChangeSetName ?? "",
      stackId: cs.StackId ?? stackIdOrName,
      stackName: cs.StackName ?? stackNameFromId(stackIdOrName),
      status: cs.Status ?? "UNKNOWN",
      statusReason: cs.StatusReason,
      executionStatus: cs.ExecutionStatus ?? "UNAVAILABLE",
      description: cs.Description,
      createdAt: iso(cs.CreationTime),
    }))
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

export async function getChangeSet(t: Target, stackIdOrName: string, changeSetNameOrId: string): Promise<ChangeSetDetails> {
  const client = await cfn(t);
  const cs = await client.send(
    new DescribeChangeSetCommand({
      StackName: stackIdOrName,
      ChangeSetName: changeSetNameOrId,
    }),
  );

  const changes: ResourceChangeItem[] = (cs.Changes ?? [])
    .filter((c) => c.ResourceChange)
    .map((c) => {
      const rc = c.ResourceChange!;
      return {
        action: rc.Action ?? "Modify",
        logicalId: rc.LogicalResourceId ?? "",
        physicalId: rc.PhysicalResourceId,
        resourceType: rc.ResourceType ?? "",
        replacement: rc.Replacement ?? "False",
        scope: rc.Scope ?? [],
        details: (rc.Details ?? []).map((d) => ({
          attribute: d.Target?.Attribute ?? "",
          name: d.Target?.Name,
          requiresRecreation: d.Target?.RequiresRecreation,
          changeSource: d.ChangeSource,
          causingEntity: d.CausingEntity,
        })),
        consoleHref: consoleHrefForResource(rc.ResourceType ?? "", rc.PhysicalResourceId),
      };
    });

  return {
    id: cs.ChangeSetId ?? changeSetNameOrId,
    name: cs.ChangeSetName ?? changeSetNameOrId,
    stackId: cs.StackId ?? stackIdOrName,
    stackName: cs.StackName ?? stackNameFromId(stackIdOrName),
    status: cs.Status ?? "UNKNOWN",
    statusReason: cs.StatusReason,
    executionStatus: cs.ExecutionStatus ?? "UNAVAILABLE",
    description: cs.Description,
    createdAt: iso(cs.CreationTime),
    parameters: (cs.Parameters ?? []).map((p) => ({
      key: p.ParameterKey ?? "",
      value: p.ParameterValue ?? "",
      resolvedValue: p.ResolvedValue,
      usePreviousValue: p.UsePreviousValue,
    })),
    capabilities: cs.Capabilities ?? [],
    changes,
  };
}

export interface CreateChangeSetInput {
  stackName: string;
  changeSetName: string;
  changeSetType: "CREATE" | "UPDATE";
  description?: string;
  usePreviousTemplate?: boolean;
  templateBody?: string;
  templateUrl?: string;
  parameters: StackParameterVal[];
  capabilities: CfnCapability[];
  roleArn?: string;
  notificationArns: string[];
  tags: TagPair[];
}

export async function createChangeSet(t: Target, input: CreateChangeSetInput) {
  const client = await cfn(t);
  const res = await client.send(
    new CreateChangeSetCommand({
      StackName: input.stackName,
      ChangeSetName: input.changeSetName,
      ChangeSetType: input.changeSetType,
      ...(input.description ? { Description: input.description } : {}),
      ...(input.usePreviousTemplate
        ? { UsePreviousTemplate: true }
        : input.templateUrl
          ? { TemplateURL: normalizeTemplateUrl(input.templateUrl) }
          : { TemplateBody: input.templateBody }),
      ...(input.parameters.length ? { Parameters: toSdkParameters(input.parameters) } : {}),
      ...(input.capabilities.length ? { Capabilities: input.capabilities as Capability[] } : {}),
      ...(input.roleArn ? { RoleARN: input.roleArn } : {}),
      ...(input.notificationArns.length ? { NotificationARNs: input.notificationArns } : {}),
      ...(input.tags.length ? { Tags: sdkTags(input.tags) } : {}),
    }),
  );
  return { id: res.Id ?? input.changeSetName, stackId: res.StackId ?? input.stackName };
}

export async function executeChangeSet(t: Target, stackIdOrName: string, changeSetNameOrId: string) {
  const client = await cfn(t);
  await client.send(new ExecuteChangeSetCommand({ StackName: stackIdOrName, ChangeSetName: changeSetNameOrId }));
}

export async function deleteChangeSet(t: Target, stackIdOrName: string, changeSetNameOrId: string) {
  const client = await cfn(t);
  await client.send(new DeleteChangeSetCommand({ StackName: stackIdOrName, ChangeSetName: changeSetNameOrId }));
}

// ---------- Drift Detection ----------

export async function detectStackDrift(t: Target, stackIdOrName: string) {
  const client = await cfn(t);
  const start = await client.send(new DetectStackDriftCommand({ StackName: stackIdOrName }));
  const detectionId = start.StackDriftDetectionId!;

  let status = await client.send(new DescribeStackDriftDetectionStatusCommand({ StackDriftDetectionId: detectionId }));
  for (let i = 0; i < 10 && status.DetectionStatus === "DETECTION_IN_PROGRESS"; i++) {
    await new Promise((r) => setTimeout(r, 250));
    status = await client.send(new DescribeStackDriftDetectionStatusCommand({ StackDriftDetectionId: detectionId }));
  }

  return {
    detectionId,
    detectionStatus: status.DetectionStatus ?? "UNKNOWN",
    detectionStatusReason: status.DetectionStatusReason,
    stackDriftStatus: status.StackDriftStatus ?? "UNKNOWN",
    driftedResourceCount: status.DriftedStackResourceCount ?? 0,
    timestamp: iso(status.Timestamp),
  };
}

export async function listResourceDrifts(t: Target, stackIdOrName: string): Promise<ResourceDrift[]> {
  const client = await cfn(t);
  const raw = await pages(async (NextToken) => {
    const r = await client.send(new DescribeStackResourceDriftsCommand({ StackName: stackIdOrName, NextToken }));
    return { items: r.StackResourceDrifts, next: r.NextToken };
  }).catch(() => []);

  return raw.map((d) => ({
    logicalId: d.LogicalResourceId ?? "",
    physicalId: d.PhysicalResourceId,
    resourceType: d.ResourceType ?? "",
    driftStatus: d.StackResourceDriftStatus ?? "NOT_CHECKED",
    expectedProperties: d.ExpectedProperties,
    actualProperties: d.ActualProperties,
    propertyDifferences: (d.PropertyDifferences ?? []).map((p) => ({
      path: p.PropertyPath ?? "",
      expected: p.ExpectedValue ?? "",
      actual: p.ActualValue ?? "",
      type: p.DifferenceType ?? "",
    })),
    timestamp: iso(d.Timestamp),
    consoleHref: consoleHrefForResource(d.ResourceType ?? "", d.PhysicalResourceId),
  }));
}

// ---------- Exports ----------

export async function listExports(t: Target): Promise<StackExport[]> {
  const client = await cfn(t);
  const raw = await pages(async (NextToken) => {
    const r = await client.send(new ListExportsCommand({ NextToken }));
    return { items: r.Exports, next: r.NextToken };
  });

  const exportsWithImports = await Promise.all(
    raw.map(async (e) => {
      const name = e.Name ?? "";
      // ListImports throws ValidationError when no stack imports the export; treat that as [].
      const imports = name
        ? await pages(async (NextToken) => {
            const r = await client.send(new ListImportsCommand({ ExportName: name, NextToken }));
            return { items: r.Imports, next: r.NextToken };
          }).catch(() => [])
        : [];
      const stackId = e.ExportingStackId ?? "";
      return {
        name,
        value: e.Value ?? "",
        exportingStackId: stackId,
        exportingStackName: stackNameFromId(stackId),
        importingStacks: imports,
      };
    }),
  );

  return exportsWithImports.sort((a, b) => a.name.localeCompare(b.name));
}
