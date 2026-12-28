import "server-only";
import {
  AttachLoadBalancerTargetGroupsCommand,
  CancelInstanceRefreshCommand,
  CreateAutoScalingGroupCommand,
  DeleteAutoScalingGroupCommand,
  DeletePolicyCommand,
  DescribeAutoScalingGroupsCommand,
  DescribeInstanceRefreshesCommand,
  DescribePoliciesCommand,
  DescribeScalingActivitiesCommand,
  DetachLoadBalancerTargetGroupsCommand,
  ExecutePolicyCommand,
  PutScalingPolicyCommand,
  StartInstanceRefreshCommand,
  UpdateAutoScalingGroupCommand,
  type AutoScalingClient,
  type AutoScalingGroup,
  type ScalingPolicy,
} from "@aws-sdk/client-auto-scaling";
import { GetMetricDataCommand, type MetricDataQuery } from "@aws-sdk/client-cloudwatch";
import {
  CreateLaunchTemplateCommand,
  CreateLaunchTemplateVersionCommand,
  DeleteLaunchTemplateCommand,
  DescribeLaunchTemplatesCommand,
  DescribeLaunchTemplateVersionsCommand,
  ModifyLaunchTemplateCommand,
  RunInstancesCommand,
  type EC2Client,
  type LaunchTemplate,
  type LaunchTemplateVersion,
  type RequestLaunchTemplateData,
} from "@aws-sdk/client-ec2";
import type {
  AutoScalingGroupDetails,
  AutoScalingGroupSummary,
  InstanceRefreshInfo,
  LaunchTemplateDetails,
  LaunchTemplateSummary,
  LaunchTemplateVersionData,
  LaunchTemplateVersionInfo,
  ScalingActivityInfo,
  ScalingPolicySummary,
  TagPair,
} from "@/lib/elb-asg";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import type { MetricSeries } from "@/server/services/dynamodb-extras";
import type { Target } from "@/server/services/s3";

const ec2 = (t: Target): Promise<EC2Client> => getClient("ec2", t.port, t.region);
const asg = (t: Target): Promise<AutoScalingClient> => getClient("ec2Autoscaling", t.port, t.region);
const iso = (d?: Date) => d?.toISOString();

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

// ---------- Launch Templates (EC2) ----------

function toLtSummary(lt: LaunchTemplate): LaunchTemplateSummary {
  return {
    id: lt.LaunchTemplateId ?? "",
    name: lt.LaunchTemplateName ?? "",
    defaultVersionNumber: lt.DefaultVersionNumber ?? 1,
    latestVersionNumber: lt.LatestVersionNumber ?? 1,
    createdBy: lt.CreatedBy,
    createdAt: iso(lt.CreateTime),
    tags: (lt.Tags ?? []).map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" })),
  };
}

function toLtVersion(v: LaunchTemplateVersion): LaunchTemplateVersionInfo {
  const d = v.LaunchTemplateData;
  const ebs = d?.BlockDeviceMappings?.[0]?.Ebs;
  const userData = d?.UserData ? Buffer.from(d.UserData, "base64").toString("utf8") : undefined;
  return {
    versionNumber: v.VersionNumber ?? 1,
    description: v.VersionDescription,
    createdAt: iso(v.CreateTime),
    isDefault: Boolean(v.DefaultVersion),
    data: {
      imageId: d?.ImageId,
      instanceType: d?.InstanceType,
      keyName: d?.KeyName,
      securityGroupIds: d?.SecurityGroupIds ?? d?.NetworkInterfaces?.[0]?.Groups ?? [],
      iamInstanceProfile: d?.IamInstanceProfile?.Name ?? d?.IamInstanceProfile?.Arn,
      userData,
      volumeSize: ebs?.VolumeSize,
      volumeType: ebs?.VolumeType,
      deleteOnTermination: ebs?.DeleteOnTermination,
      associatePublicIp: d?.NetworkInterfaces?.[0]?.AssociatePublicIpAddress,
    },
  };
}

function toSdkLtData(data: LaunchTemplateVersionData): RequestLaunchTemplateData {
  const out: RequestLaunchTemplateData = {};
  if (data.imageId) out.ImageId = data.imageId;
  if (data.instanceType) out.InstanceType = data.instanceType as RequestLaunchTemplateData["InstanceType"];
  if (data.keyName) out.KeyName = data.keyName;
  if (data.securityGroupIds.length) out.SecurityGroupIds = data.securityGroupIds;
  if (data.iamInstanceProfile) {
    out.IamInstanceProfile = data.iamInstanceProfile.startsWith("arn:")
      ? { Arn: data.iamInstanceProfile }
      : { Name: data.iamInstanceProfile };
  }
  if (data.userData?.trim()) out.UserData = Buffer.from(data.userData, "utf8").toString("base64");
  if (data.volumeSize && data.volumeSize > 0) {
    out.BlockDeviceMappings = [
      {
        DeviceName: "/dev/xvda",
        Ebs: {
          VolumeSize: data.volumeSize,
          VolumeType: (data.volumeType || "gp3") as "gp3" | "gp2" | "io1" | "io2",
          DeleteOnTermination: data.deleteOnTermination !== false,
        },
      },
    ];
  }
  return out;
}

export async function countLaunchTemplates(t: Target): Promise<number> {
  const client = await ec2(t);
  const all = await pages(async (NextToken) => {
    const r = await client.send(new DescribeLaunchTemplatesCommand({ NextToken }));
    return { items: r.LaunchTemplates, next: r.NextToken };
  });
  return all.length;
}

export async function listLaunchTemplates(t: Target): Promise<LaunchTemplateSummary[]> {
  const client = await ec2(t);
  const raw = await pages(async (NextToken) => {
    const r = await client.send(new DescribeLaunchTemplatesCommand({ NextToken }));
    return { items: r.LaunchTemplates, next: r.NextToken };
  });
  return raw.map(toLtSummary).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getLaunchTemplate(t: Target, id: string): Promise<LaunchTemplateDetails> {
  const client = await ec2(t);
  const [tplRes, versionsRaw] = await Promise.all([
    client.send(new DescribeLaunchTemplatesCommand({ LaunchTemplateIds: [id] })),
    pages(async (NextToken) => {
      const r = await client.send(new DescribeLaunchTemplateVersionsCommand({ LaunchTemplateId: id, NextToken }));
      return { items: r.LaunchTemplateVersions, next: r.NextToken };
    }),
  ]);
  const lt = tplRes.LaunchTemplates?.[0];
  if (!lt) throw new HttpError(404, "InvalidLaunchTemplateId.NotFound", `Launch template '${id}' not found.`);
  return {
    template: toLtSummary(lt),
    versions: versionsRaw.map(toLtVersion).sort((a, b) => b.versionNumber - a.versionNumber),
  };
}

export async function createLaunchTemplate(
  t: Target,
  input: { name: string; versionDescription?: string; data: LaunchTemplateVersionData; tags: TagPair[] },
) {
  const client = await ec2(t);
  const res = await client.send(
    new CreateLaunchTemplateCommand({
      LaunchTemplateName: input.name,
      ...(input.versionDescription ? { VersionDescription: input.versionDescription } : {}),
      LaunchTemplateData: toSdkLtData(input.data),
      ...(input.tags.length
        ? { TagSpecifications: [{ ResourceType: "launch-template", Tags: input.tags.map((x) => ({ Key: x.key, Value: x.value })) }] }
        : {}),
    }),
  );
  return {
    id: res.LaunchTemplate?.LaunchTemplateId ?? "",
    name: res.LaunchTemplate?.LaunchTemplateName ?? input.name,
  };
}

export async function createLaunchTemplateVersion(
  t: Target,
  input: {
    id: string;
    sourceVersion?: string;
    versionDescription?: string;
    data: LaunchTemplateVersionData;
    setDefault?: boolean;
  },
) {
  const client = await ec2(t);
  const res = await client.send(
    new CreateLaunchTemplateVersionCommand({
      LaunchTemplateId: input.id,
      ...(input.sourceVersion ? { SourceVersion: input.sourceVersion } : {}),
      ...(input.versionDescription ? { VersionDescription: input.versionDescription } : {}),
      LaunchTemplateData: toSdkLtData(input.data),
    }),
  );
  const versionNumber = res.LaunchTemplateVersion?.VersionNumber ?? 1;
  if (input.setDefault) {
    await client.send(new ModifyLaunchTemplateCommand({ LaunchTemplateId: input.id, DefaultVersion: String(versionNumber) }));
  }
  return { versionNumber };
}

export async function setDefaultLaunchTemplateVersion(t: Target, input: { id: string; version: string }) {
  const client = await ec2(t);
  await client.send(new ModifyLaunchTemplateCommand({ LaunchTemplateId: input.id, DefaultVersion: input.version }));
}

export async function launchFromTemplate(t: Target, input: { id: string; version: string; count: number; subnetId?: string }) {
  const client = await ec2(t);
  const res = await client.send(
    new RunInstancesCommand({
      LaunchTemplate: { LaunchTemplateId: input.id, Version: input.version },
      MinCount: input.count,
      MaxCount: input.count,
      ...(input.subnetId ? { SubnetId: input.subnetId } : {}),
    }),
  );
  return { instanceIds: (res.Instances ?? []).map((i) => i.InstanceId!).filter(Boolean) };
}

export async function deleteLaunchTemplate(t: Target, id: string) {
  const client = await ec2(t);
  await client.send(new DeleteLaunchTemplateCommand({ LaunchTemplateId: id }));
}

// ---------- Auto Scaling Groups ----------

function toAsgSummary(g: AutoScalingGroup): AutoScalingGroupSummary {
  const lt = g.LaunchTemplate ?? g.MixedInstancesPolicy?.LaunchTemplate?.LaunchTemplateSpecification;
  return {
    name: g.AutoScalingGroupName ?? "",
    arn: g.AutoScalingGroupARN ?? "",
    status: g.Status,
    launchTemplate: lt
      ? {
          id: lt.LaunchTemplateId ?? "",
          name: lt.LaunchTemplateName ?? "",
          version: lt.Version ?? "$Default",
        }
      : undefined,
    minSize: g.MinSize ?? 0,
    maxSize: g.MaxSize ?? 0,
    desiredCapacity: g.DesiredCapacity ?? 0,
    defaultCooldown: g.DefaultCooldown ?? 300,
    availabilityZones: g.AvailabilityZones ?? [],
    subnetIds: (g.VPCZoneIdentifier ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    targetGroupArns: g.TargetGroupARNs ?? [],
    healthCheckType: g.HealthCheckType === "ELB" ? "ELB" : "EC2",
    healthCheckGracePeriod: g.HealthCheckGracePeriod ?? 300,
    instances: (g.Instances ?? []).map((i) => ({
      id: i.InstanceId ?? "",
      instanceType: i.InstanceType,
      az: i.AvailabilityZone,
      lifecycleState: i.LifecycleState ?? "Unknown",
      healthStatus: i.HealthStatus ?? "Unknown",
      launchTemplateId: i.LaunchTemplate?.LaunchTemplateId,
      launchTemplateName: i.LaunchTemplate?.LaunchTemplateName,
      launchTemplateVersion: i.LaunchTemplate?.Version,
      protectedFromScaleIn: Boolean(i.ProtectedFromScaleIn),
    })),
    createdAt: iso(g.CreatedTime),
    tags: (g.Tags ?? []).map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" })),
  };
}

function toPolicySummary(p: ScalingPolicy): ScalingPolicySummary {
  return {
    name: p.PolicyName ?? "",
    arn: p.PolicyARN ?? "",
    policyType: p.PolicyType ?? "SimpleScaling",
    targetTracking: p.TargetTrackingConfiguration
      ? {
          metricType: p.TargetTrackingConfiguration.PredefinedMetricSpecification?.PredefinedMetricType ?? "Custom",
          targetValue: p.TargetTrackingConfiguration.TargetValue ?? 0,
          disableScaleIn: Boolean(p.TargetTrackingConfiguration.DisableScaleIn),
        }
      : undefined,
    adjustmentType: p.AdjustmentType,
    scalingAdjustment: p.ScalingAdjustment,
    cooldown: p.Cooldown,
    alarms: (p.Alarms ?? []).map((a) => ({ name: a.AlarmName ?? "", arn: a.AlarmARN ?? "" })),
  };
}

export async function countAutoScalingGroups(t: Target): Promise<number> {
  const client = await asg(t);
  const all = await pages(async (NextToken) => {
    const r = await client.send(new DescribeAutoScalingGroupsCommand({ NextToken }));
    return { items: r.AutoScalingGroups, next: r.NextToken };
  });
  return all.length;
}

export async function listAutoScalingGroups(t: Target): Promise<AutoScalingGroupSummary[]> {
  const client = await asg(t);
  const raw = await pages(async (NextToken) => {
    const r = await client.send(new DescribeAutoScalingGroupsCommand({ NextToken }));
    return { items: r.AutoScalingGroups, next: r.NextToken };
  });
  return raw.map(toAsgSummary).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getAutoScalingGroup(t: Target, name: string): Promise<AutoScalingGroupDetails> {
  const client = await asg(t);
  const res = await client.send(new DescribeAutoScalingGroupsCommand({ AutoScalingGroupNames: [name] }));
  const g = res.AutoScalingGroups?.[0];
  if (!g) throw new HttpError(404, "ResourceNotFound", `Auto Scaling group '${name}' not found.`);

  const [policiesRes, activitiesRes, refreshesRes] = await Promise.all([
    client.send(new DescribePoliciesCommand({ AutoScalingGroupName: name })).catch(() => ({ ScalingPolicies: [] })),
    client.send(new DescribeScalingActivitiesCommand({ AutoScalingGroupName: name, MaxRecords: 50 })).catch(() => ({ Activities: [] })),
    client.send(new DescribeInstanceRefreshesCommand({ AutoScalingGroupName: name })).catch(() => ({ InstanceRefreshes: [] })),
  ]);

  const activities: ScalingActivityInfo[] = (activitiesRes.Activities ?? []).map((a) => ({
    id: a.ActivityId ?? "",
    cause: a.Cause ?? "",
    description: a.Description ?? "",
    statusCode: a.StatusCode ?? "",
    startTime: iso(a.StartTime),
    endTime: iso(a.EndTime),
    progress: a.Progress,
  }));

  const refreshes: InstanceRefreshInfo[] = (refreshesRes.InstanceRefreshes ?? []).map((r) => ({
    id: r.InstanceRefreshId ?? "",
    status: r.Status ?? "",
    statusReason: r.StatusReason,
    percentageComplete: r.PercentageComplete,
    instancesToUpdate: r.InstancesToUpdate,
    startTime: iso(r.StartTime),
    endTime: iso(r.EndTime),
  }));

  return {
    ...toAsgSummary(g),
    policies: (policiesRes.ScalingPolicies ?? []).map(toPolicySummary),
    activities,
    refreshes,
  };
}

export interface CreateAsgInput {
  name: string;
  launchTemplateId: string;
  launchTemplateVersion: string;
  minSize: number;
  maxSize: number;
  desiredCapacity: number;
  subnetIds: string[];
  targetGroupArns: string[];
  healthCheckType: "EC2" | "ELB";
  healthCheckGracePeriod: number;
  targetTrackingCpu?: number;
  tags: TagPair[];
}

export async function createAutoScalingGroup(t: Target, input: CreateAsgInput) {
  const client = await asg(t);
  await client.send(
    new CreateAutoScalingGroupCommand({
      AutoScalingGroupName: input.name,
      LaunchTemplate: {
        LaunchTemplateId: input.launchTemplateId,
        Version: input.launchTemplateVersion || "$Default",
      },
      MinSize: input.minSize,
      MaxSize: input.maxSize,
      DesiredCapacity: input.desiredCapacity,
      VPCZoneIdentifier: input.subnetIds.join(","),
      ...(input.targetGroupArns.length ? { TargetGroupARNs: input.targetGroupArns } : {}),
      HealthCheckType: input.healthCheckType,
      HealthCheckGracePeriod: input.healthCheckGracePeriod,
      ...(input.tags.length
        ? {
            Tags: input.tags.map((x) => ({
              Key: x.key,
              Value: x.value,
              PropagateAtLaunch: true,
            })),
          }
        : {}),
    }),
  );

  if (typeof input.targetTrackingCpu === "number" && input.targetTrackingCpu > 0) {
    await client.send(
      new PutScalingPolicyCommand({
        AutoScalingGroupName: input.name,
        PolicyName: "TargetTracking-CPU",
        PolicyType: "TargetTrackingScaling",
        TargetTrackingConfiguration: {
          PredefinedMetricSpecification: { PredefinedMetricType: "ASGAverageCPUUtilization" },
          TargetValue: input.targetTrackingCpu,
        },
      }),
    );
  }

  return { name: input.name };
}

export async function updateAutoScalingGroup(
  t: Target,
  input: {
    name: string;
    minSize?: number;
    maxSize?: number;
    desiredCapacity?: number;
    launchTemplateId?: string;
    launchTemplateVersion?: string;
    subnetIds?: string[];
    healthCheckType?: "EC2" | "ELB";
    healthCheckGracePeriod?: number;
    targetGroupArns?: string[];
  },
) {
  const client = await asg(t);
  const current = input.targetGroupArns
    ? (await client.send(new DescribeAutoScalingGroupsCommand({ AutoScalingGroupNames: [input.name] }))).AutoScalingGroups?.[0]
    : undefined;

  await client.send(
    new UpdateAutoScalingGroupCommand({
      AutoScalingGroupName: input.name,
      ...(typeof input.minSize === "number" ? { MinSize: input.minSize } : {}),
      ...(typeof input.maxSize === "number" ? { MaxSize: input.maxSize } : {}),
      ...(typeof input.desiredCapacity === "number" ? { DesiredCapacity: input.desiredCapacity } : {}),
      ...(input.launchTemplateId
        ? { LaunchTemplate: { LaunchTemplateId: input.launchTemplateId, Version: input.launchTemplateVersion || "$Default" } }
        : {}),
      ...(input.subnetIds?.length ? { VPCZoneIdentifier: input.subnetIds.join(",") } : {}),
      ...(input.healthCheckType ? { HealthCheckType: input.healthCheckType } : {}),
      ...(typeof input.healthCheckGracePeriod === "number" ? { HealthCheckGracePeriod: input.healthCheckGracePeriod } : {}),
    }),
  );

  if (input.targetGroupArns && current) {
    const prev = new Set(current.TargetGroupARNs ?? []);
    const next = new Set(input.targetGroupArns);
    const toAttach = [...next].filter((a) => !prev.has(a));
    const toDetach = [...prev].filter((a) => !next.has(a));
    if (toAttach.length) {
      await client.send(new AttachLoadBalancerTargetGroupsCommand({ AutoScalingGroupName: input.name, TargetGroupARNs: toAttach }));
    }
    if (toDetach.length) {
      await client.send(new DetachLoadBalancerTargetGroupsCommand({ AutoScalingGroupName: input.name, TargetGroupARNs: toDetach }));
    }
  }
}

export async function putScalingPolicy(
  t: Target,
  input:
    | {
        groupName: string;
        policyName: string;
        policyType: "TargetTrackingScaling";
        metricType: "ASGAverageCPUUtilization" | "ASGAverageNetworkIn" | "ASGAverageNetworkOut";
        targetValue: number;
        disableScaleIn?: boolean;
      }
    | {
        groupName: string;
        policyName: string;
        policyType: "SimpleScaling";
        adjustmentType: "ChangeInCapacity" | "ExactCapacity" | "PercentChangeInCapacity";
        scalingAdjustment: number;
        cooldown?: number;
      },
) {
  const client = await asg(t);
  if (input.policyType === "TargetTrackingScaling") {
    const res = await client.send(
      new PutScalingPolicyCommand({
        AutoScalingGroupName: input.groupName,
        PolicyName: input.policyName,
        PolicyType: "TargetTrackingScaling",
        TargetTrackingConfiguration: {
          PredefinedMetricSpecification: { PredefinedMetricType: input.metricType },
          TargetValue: input.targetValue,
          DisableScaleIn: Boolean(input.disableScaleIn),
        },
      }),
    );
    return { policyArn: res.PolicyARN ?? "" };
  }
  const res = await client.send(
    new PutScalingPolicyCommand({
      AutoScalingGroupName: input.groupName,
      PolicyName: input.policyName,
      PolicyType: "SimpleScaling",
      AdjustmentType: input.adjustmentType,
      ScalingAdjustment: input.scalingAdjustment,
      Cooldown: input.cooldown ?? 300,
    }),
  );
  return { policyArn: res.PolicyARN ?? "" };
}

export async function executeScalingPolicy(t: Target, input: { groupName: string; policyName: string }) {
  const client = await asg(t);
  await client.send(
    new ExecutePolicyCommand({
      AutoScalingGroupName: input.groupName,
      PolicyName: input.policyName,
      HonorCooldown: false,
    }),
  );
}

export async function deleteScalingPolicy(t: Target, input: { groupName: string; policyName: string }) {
  const client = await asg(t);
  await client.send(new DeletePolicyCommand({ AutoScalingGroupName: input.groupName, PolicyName: input.policyName }));
}

export async function startInstanceRefresh(t: Target, groupName: string) {
  const client = await asg(t);
  const res = await client.send(new StartInstanceRefreshCommand({ AutoScalingGroupName: groupName }));
  return { instanceRefreshId: res.InstanceRefreshId ?? "" };
}

export async function cancelInstanceRefresh(t: Target, groupName: string) {
  const client = await asg(t);
  await client.send(new CancelInstanceRefreshCommand({ AutoScalingGroupName: groupName }));
}

export async function deleteAutoScalingGroup(t: Target, input: { name: string; forceDelete: boolean }) {
  const client = await asg(t);
  await client.send(
    new DeleteAutoScalingGroupCommand({
      AutoScalingGroupName: input.name,
      ForceDelete: input.forceDelete,
    }),
  );
}

export async function getAsgMetrics(t: Target, input: { name: string; hours: number }) {
  const cw = await getClient("cloudwatch", t.port, t.region);
  const end = new Date();
  const start = new Date(end.getTime() - input.hours * 3600_000);
  const period = input.hours <= 3 ? 60 : input.hours <= 24 ? 300 : 3600;
  const dim = [{ Name: "AutoScalingGroupName", Value: input.name }];

  const defs = [
    { group: "inService", id: "ins", metric: "GroupInServiceInstances", label: "In-service instances" },
    { group: "desired", id: "des", metric: "GroupDesiredCapacity", label: "Desired capacity" },
    { group: "minMax", id: "min", metric: "GroupMinSize", label: "Min size" },
    { group: "minMax", id: "max", metric: "GroupMaxSize", label: "Max size" },
    { group: "pendingTerminating", id: "pen", metric: "GroupPendingInstances", label: "Pending instances" },
    { group: "pendingTerminating", id: "ter", metric: "GroupTerminatingInstances", label: "Terminating instances" },
  ] as const;

  const queries: MetricDataQuery[] = defs.map((d) => ({
    Id: d.id,
    MetricStat: { Metric: { Namespace: "AWS/AutoScaling", MetricName: d.metric, Dimensions: dim }, Period: period, Stat: "Average" },
  }));

  const res = await cw
    .send(new GetMetricDataCommand({ StartTime: start, EndTime: end, MetricDataQueries: queries }))
    .catch(() => ({ MetricDataResults: [] }));

  const out: Record<string, MetricSeries[]> = {
    inService: [],
    desired: [],
    minMax: [],
    pendingTerminating: [],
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
