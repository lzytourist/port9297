import "server-only";
import { GetMetricDataCommand, type MetricDataQuery } from "@aws-sdk/client-cloudwatch";
import {
  AssociateIamInstanceProfileCommand,
  AuthorizeSecurityGroupEgressCommand,
  AuthorizeSecurityGroupIngressCommand,
  CreateImageCommand,
  CreateKeyPairCommand,
  CreateSecurityGroupCommand,
  CreateTagsCommand,
  DeleteKeyPairCommand,
  DeleteSecurityGroupCommand,
  DeleteTagsCommand,
  DeregisterImageCommand,
  DescribeIamInstanceProfileAssociationsCommand,
  DescribeImagesCommand,
  DescribeInstanceAttributeCommand,
  DescribeInstancesCommand,
  DescribeInstanceStatusCommand,
  DescribeInstanceTypesCommand,
  DescribeKeyPairsCommand,
  DescribeSecurityGroupRulesCommand,
  DescribeSecurityGroupsCommand,
  DescribeSnapshotsCommand,
  DescribeSubnetsCommand,
  DescribeTagsCommand,
  DescribeVolumesCommand,
  DescribeVpcsCommand,
  DisassociateIamInstanceProfileCommand,
  GetConsoleOutputCommand,
  ImportKeyPairCommand,
  ModifyInstanceAttributeCommand,
  ModifyInstanceMetadataOptionsCommand,
  ModifySecurityGroupRulesCommand,
  MonitorInstancesCommand,
  RebootInstancesCommand,
  ReplaceIamInstanceProfileAssociationCommand,
  RevokeSecurityGroupEgressCommand,
  RevokeSecurityGroupIngressCommand,
  RunInstancesCommand,
  StartInstancesCommand,
  StopInstancesCommand,
  TerminateInstancesCommand,
  UnmonitorInstancesCommand,
  type EC2Client,
  type Instance,
  type Image as SdkImage,
  type IpPermission,
  type SecurityGroupRule,
  type Tag,
  type TagSpecification,
} from "@aws-sdk/client-ec2";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import { countAutoScalingGroups, countLaunchTemplates } from "@/server/services/autoscaling";
import { countLoadBalancers, countTargetGroups } from "@/server/services/elb";
import type { Target } from "@/server/services/s3";
import type { MetricSeries } from "@/server/services/dynamodb-extras";
import {
  nameOf,
  wizardRules,
  type Direction,
  type Image,
  type InstanceDetails,
  type InstanceState,
  type InstanceSummary,
  type InstanceType,
  type KeyPair,
  type LaunchForm,
  type Peer,
  type SecurityGroup,
  type SgRule,
  type Subnet,
  type TagPair,
  type Vpc,
} from "@/lib/ec2";

const ec2 = (t: Target): Promise<EC2Client> => getClient("ec2", t.port, t.region);
const iso = (d?: Date) => d?.toISOString();
const tagsOf = (tags?: Tag[]): TagPair[] => (tags ?? []).map((x) => ({ key: x.Key!, value: x.Value ?? "" }));
const sdkTags = (tags: TagPair[]): Tag[] => tags.map((x) => ({ Key: x.key, Value: x.value }));

async function pages<T>(fetch: (token?: string) => Promise<{ items?: T[]; next?: string }>): Promise<T[]> {
  const out: T[] = [];
  let token: string | undefined;
  do {
    const page = await fetch(token);
    out.push(...(page.items ?? []));
    token = page.next;
  } while (token);
  return out;
}

// ---------- Instances ----------

function summary(i: Instance): InstanceSummary {
  const tags = tagsOf(i.Tags);
  return {
    id: i.InstanceId!,
    name: nameOf(tags),
    state: (i.State?.Name ?? "pending") as InstanceState,
    type: i.InstanceType ?? "",
    az: i.Placement?.AvailabilityZone ?? "",
    publicIp: i.PublicIpAddress,
    publicDns: i.PublicDnsName || undefined,
    privateIp: i.PrivateIpAddress,
    privateDns: i.PrivateDnsName || undefined,
    keyName: i.KeyName,
    launchTime: iso(i.LaunchTime),
    imageId: i.ImageId ?? "",
    platformDetails: i.PlatformDetails ?? "Linux/UNIX",
    architecture: i.Architecture ?? "",
    monitoring: i.Monitoring?.State ?? "disabled",
    securityGroups: (i.SecurityGroups ?? []).map((g) => ({ id: g.GroupId!, name: g.GroupName ?? "" })),
    vpcId: i.VpcId,
    subnetId: i.SubnetId,
    rootDeviceType: i.RootDeviceType ?? "ebs",
    transitionReason: i.StateTransitionReason || undefined,
    tags,
  };
}

async function describe(client: EC2Client, ids?: string[]): Promise<Instance[]> {
  const reservations = await pages(async (NextToken) => {
    const r = await client.send(new DescribeInstancesCommand({ InstanceIds: ids, NextToken }));
    return { items: r.Reservations, next: r.NextToken };
  });
  return reservations.flatMap((r) => r.Instances ?? []);
}

async function statuses(client: EC2Client, ids?: string[]) {
  const all = await pages(async (NextToken) => {
    const r = await client.send(new DescribeInstanceStatusCommand({ InstanceIds: ids, IncludeAllInstances: true, NextToken }));
    return { items: r.InstanceStatuses, next: r.NextToken };
  }).catch(() => []);
  return new Map(all.map((s) => [s.InstanceId!, { system: s.SystemStatus?.Status, instance: s.InstanceStatus?.Status }]));
}

export async function listInstances(t: Target): Promise<InstanceSummary[]> {
  const client = await ec2(t);
  const [instances, checks] = await Promise.all([describe(client), statuses(client)]);
  return instances
    .map((i) => ({ ...summary(i), systemStatus: checks.get(i.InstanceId!)?.system, instanceStatus: checks.get(i.InstanceId!)?.instance }))
    .sort((a, b) => (b.launchTime ?? "").localeCompare(a.launchTime ?? ""));
}

async function attribute<K extends string>(client: EC2Client, id: string, name: K) {
  return client.send(new DescribeInstanceAttributeCommand({ InstanceId: id, Attribute: name as never })).catch(() => null);
}

export async function getInstance(t: Target, id: string): Promise<InstanceDetails> {
  const client = await ec2(t);
  const [i] = await describe(client, [id]);
  if (!i) throw new HttpError(404, "InvalidInstanceID.NotFound", `The instance ID '${id}' does not exist`);
  const volumeIds = (i.BlockDeviceMappings ?? []).map((b) => b.Ebs?.VolumeId).filter((v): v is string => Boolean(v));
  const [checks, termination, stop, shutdown, userData, volumes, image] = await Promise.all([
    statuses(client, [id]),
    attribute(client, id, "disableApiTermination"),
    attribute(client, id, "disableApiStop"),
    attribute(client, id, "instanceInitiatedShutdownBehavior"),
    attribute(client, id, "userData"),
    volumeIds.length ? client.send(new DescribeVolumesCommand({ VolumeIds: volumeIds })).catch(() => null) : null,
    i.ImageId ? client.send(new DescribeImagesCommand({ ImageIds: [i.ImageId] })).catch(() => null) : null,
  ]);
  const vol = new Map((volumes?.Volumes ?? []).map((v) => [v.VolumeId!, v]));
  const s = summary(i);
  return {
    ...s,
    systemStatus: checks.get(id)?.system,
    instanceStatus: checks.get(id)?.instance,
    arn: `arn:aws:ec2:${t.region}:${i.NetworkInterfaces?.[0]?.OwnerId ?? "000000000000"}:instance/${id}`,
    ownerId: i.NetworkInterfaces?.[0]?.OwnerId ?? "",
    imageName: image?.Images?.[0]?.Name,
    rootDeviceName: i.RootDeviceName,
    hypervisor: i.Hypervisor,
    virtualization: i.VirtualizationType,
    ebsOptimized: Boolean(i.EbsOptimized),
    tenancy: i.Placement?.Tenancy,
    stateReason: i.StateReason?.Message,
    iamProfileArn: i.IamInstanceProfile?.Arn,
    terminationProtection: Boolean(termination?.DisableApiTermination?.Value),
    stopProtection: Boolean(stop?.DisableApiStop?.Value),
    shutdownBehavior: shutdown?.InstanceInitiatedShutdownBehavior?.Value === "terminate" ? "terminate" : "stop",
    userData: userData?.UserData?.Value ? Buffer.from(userData.UserData.Value, "base64").toString("utf8") : "",
    metadata: {
      endpoint: i.MetadataOptions?.HttpEndpoint ?? "enabled",
      tokens: i.MetadataOptions?.HttpTokens ?? "required",
      hopLimit: i.MetadataOptions?.HttpPutResponseHopLimit ?? 2,
      tags: i.MetadataOptions?.InstanceMetadataTags ?? "disabled",
    },
    blockDevices: (i.BlockDeviceMappings ?? []).map((b) => {
      const v = b.Ebs?.VolumeId ? vol.get(b.Ebs.VolumeId) : undefined;
      return {
        device: b.DeviceName ?? "",
        volumeId: b.Ebs?.VolumeId ?? "",
        status: b.Ebs?.Status ?? "",
        attachTime: iso(b.Ebs?.AttachTime),
        deleteOnTermination: Boolean(b.Ebs?.DeleteOnTermination),
        size: v?.Size,
        volumeType: v?.VolumeType,
        iops: v?.Iops,
        encrypted: v?.Encrypted,
        kmsKeyId: v?.KmsKeyId,
      };
    }),
    networkInterfaces: (i.NetworkInterfaces ?? []).map((n) => ({
      id: n.NetworkInterfaceId ?? "",
      description: n.Description ?? "",
      privateIp: n.PrivateIpAddress,
      publicIp: n.Association?.PublicIp,
      subnetId: n.SubnetId,
      vpcId: n.VpcId,
      mac: n.MacAddress,
      securityGroups: (n.Groups ?? []).map((g) => ({ id: g.GroupId!, name: g.GroupName ?? "" })),
      deleteOnTermination: Boolean(n.Attachment?.DeleteOnTermination),
    })),
  };
}

/** Creates the wizard's security group (if asked) and launches the instances. Returns their IDs. */
export async function launchInstances(t: Target, f: LaunchForm): Promise<{ ids: string[]; groupId?: string }> {
  const client = await ec2(t);
  let groupIds = f.securityGroupIds;
  let groupId: string | undefined;
  if (f.firewall === "create") {
    groupId = await createSecurityGroup(t, { name: f.newGroup.name, description: f.newGroup.description, vpcId: f.vpcId, inbound: wizardRules(f.newGroup), outbound: null, tags: [] });
    groupIds = [groupId];
  }
  const tags = [...(f.name ? [{ key: "Name", value: f.name }] : []), ...f.tags];
  const tagSpecs: TagSpecification[] = tags.length
    ? (["instance", "volume", "network-interface"] as const).map((ResourceType) => ({ ResourceType, Tags: sdkTags(tags) }))
    : [];
  const subnet = f.subnetId || undefined;
  const r = await client.send(
    new RunInstancesCommand({
      ImageId: f.imageId,
      InstanceType: f.instanceType as never,
      MinCount: f.count,
      MaxCount: f.count,
      KeyName: f.keyName || undefined,
      NetworkInterfaces: [{ DeviceIndex: 0, SubnetId: subnet, Groups: groupIds, AssociatePublicIpAddress: f.autoAssignPublicIp }],
      BlockDeviceMappings: f.rootDevice ? [{ DeviceName: f.rootDevice, Ebs: { VolumeSize: f.volumeSize, VolumeType: f.volumeType as never, DeleteOnTermination: true } }] : undefined,
      IamInstanceProfile: f.iamProfile ? { Name: f.iamProfile } : undefined,
      InstanceInitiatedShutdownBehavior: f.shutdownBehavior,
      DisableApiTermination: f.terminationProtection,
      DisableApiStop: f.stopProtection,
      Monitoring: { Enabled: f.monitoring },
      MetadataOptions: {
        HttpEndpoint: f.metadataAccessible ? "enabled" : "disabled",
        HttpTokens: f.metadataVersion,
        HttpPutResponseHopLimit: f.hopLimit,
        InstanceMetadataTags: f.tagsInMetadata ? "enabled" : "disabled",
      },
      UserData: f.userData ? Buffer.from(f.userData, "utf8").toString("base64") : undefined,
      TagSpecifications: tagSpecs.length ? tagSpecs : undefined,
    }),
  );
  return { ids: (r.Instances ?? []).map((i) => i.InstanceId!), groupId };
}

export type StateAction = "start" | "stop" | "reboot" | "terminate";

export async function changeState(t: Target, ids: string[], action: StateAction, skipOsShutdown = false) {
  const client = await ec2(t);
  if (action === "start") await client.send(new StartInstancesCommand({ InstanceIds: ids }));
  else if (action === "stop") await client.send(new StopInstancesCommand({ InstanceIds: ids, SkipOsShutdown: skipOsShutdown || undefined }));
  else if (action === "reboot") await client.send(new RebootInstancesCommand({ InstanceIds: ids }));
  else await client.send(new TerminateInstancesCommand({ InstanceIds: ids, SkipOsShutdown: skipOsShutdown || undefined }));
}

export type InstanceChange =
  | { instanceType: string }
  | { terminationProtection: boolean }
  | { stopProtection: boolean }
  | { shutdownBehavior: "stop" | "terminate" }
  | { userData: string }
  | { securityGroupIds: string[] };

export async function modifyInstance(t: Target, id: string, c: InstanceChange) {
  const client = await ec2(t);
  const send = (input: Omit<ConstructorParameters<typeof ModifyInstanceAttributeCommand>[0], "InstanceId">) =>
    client.send(new ModifyInstanceAttributeCommand({ InstanceId: id, ...input }));
  if ("instanceType" in c) await send({ InstanceType: { Value: c.instanceType } });
  else if ("terminationProtection" in c) await send({ DisableApiTermination: { Value: c.terminationProtection } });
  else if ("stopProtection" in c) await send({ DisableApiStop: { Value: c.stopProtection } });
  else if ("shutdownBehavior" in c) await send({ InstanceInitiatedShutdownBehavior: { Value: c.shutdownBehavior } });
  else if ("userData" in c) await send({ UserData: { Value: new TextEncoder().encode(c.userData) } });
  else await send({ Groups: c.securityGroupIds });
}

/** Modify IAM role: attach, replace or (with an empty name) detach the instance profile. */
export async function setIamProfile(t: Target, id: string, profile: string) {
  const client = await ec2(t);
  const { IamInstanceProfileAssociations = [] } = await client.send(
    new DescribeIamInstanceProfileAssociationsCommand({ Filters: [{ Name: "instance-id", Values: [id] }] }),
  );
  const current = IamInstanceProfileAssociations.find((a) => a.State === "associated" || a.State === "associating");
  if (!profile) {
    if (current) await client.send(new DisassociateIamInstanceProfileCommand({ AssociationId: current.AssociationId }));
  } else if (current) {
    await client.send(new ReplaceIamInstanceProfileAssociationCommand({ AssociationId: current.AssociationId, IamInstanceProfile: { Name: profile } }));
  } else {
    await client.send(new AssociateIamInstanceProfileCommand({ InstanceId: id, IamInstanceProfile: { Name: profile } }));
  }
}

export async function setMonitoring(t: Target, ids: string[], enabled: boolean) {
  const client = await ec2(t);
  await client.send(enabled ? new MonitorInstancesCommand({ InstanceIds: ids }) : new UnmonitorInstancesCommand({ InstanceIds: ids }));
}

export async function setMetadataOptions(t: Target, id: string, m: { accessible: boolean; version: "optional" | "required"; hopLimit: number; tags: boolean }) {
  await (await ec2(t)).send(
    new ModifyInstanceMetadataOptionsCommand({
      InstanceId: id,
      HttpEndpoint: m.accessible ? "enabled" : "disabled",
      HttpTokens: m.version,
      HttpPutResponseHopLimit: m.hopLimit,
      InstanceMetadataTags: m.tags ? "enabled" : "disabled",
    }),
  );
}

export async function systemLog(t: Target, id: string) {
  const r = await (await ec2(t)).send(new GetConsoleOutputCommand({ InstanceId: id, Latest: true }));
  return { output: r.Output ? Buffer.from(r.Output, "base64").toString("utf8") : "", timestamp: iso(r.Timestamp) };
}

export async function createImage(
  t: Target,
  id: string,
  input: { name: string; description: string; reboot: boolean; volumes: { device: string; size: number; deleteOnTermination: boolean }[]; tags: TagPair[] },
) {
  // Only volumes the user changed go in the request, with only what changed: the emulator (like
  // EC2) refuses a VolumeSize for a device whose size isn't being changed.
  const current = await getInstance(t, id);
  const mappings = input.volumes.flatMap((v) => {
    const was = current.blockDevices.find((b) => b.device === v.device);
    const ebs: { VolumeSize?: number; DeleteOnTermination?: boolean } = {};
    if (!was || was.size !== v.size) ebs.VolumeSize = v.size;
    if (!was || was.deleteOnTermination !== v.deleteOnTermination) ebs.DeleteOnTermination = v.deleteOnTermination;
    return Object.keys(ebs).length ? [{ DeviceName: v.device, Ebs: ebs }] : [];
  });
  const r = await (await ec2(t)).send(
    new CreateImageCommand({
      InstanceId: id,
      Name: input.name,
      Description: input.description || undefined,
      NoReboot: !input.reboot,
      BlockDeviceMappings: mappings.length ? mappings : undefined,
      TagSpecifications: input.tags.length ? (["image", "snapshot"] as const).map((ResourceType) => ({ ResourceType, Tags: sdkTags(input.tags) })) : undefined,
    }),
  );
  return { imageId: r.ImageId! };
}

/** Replaces a resource's tags: removes keys no longer present, then writes the rest. */
export async function setTags(t: Target, resourceId: string, tags: TagPair[]) {
  const client = await ec2(t);
  const { Tags: current = [] } = await client.send(
    new DescribeTagsCommand({ Filters: [{ Name: "resource-id", Values: [resourceId] }] }),
  );
  const removed = current.filter((c) => !tags.some((x) => x.key === c.Key));
  if (removed.length) await client.send(new DeleteTagsCommand({ Resources: [resourceId], Tags: removed.map((c) => ({ Key: c.Key })) }));
  if (tags.length) await client.send(new CreateTagsCommand({ Resources: [resourceId], Tags: sdkTags(tags) }));
}

// A fixed list, always in this order: chart colors follow position, so a series keeps its color.
const INSTANCE_METRICS = [
  { group: "cpu", metric: "CPUUtilization", stat: "Average" },
  { group: "status", metric: "StatusCheckFailed", stat: "Maximum" },
  { group: "status", metric: "StatusCheckFailed_Instance", stat: "Maximum" },
  { group: "status", metric: "StatusCheckFailed_System", stat: "Maximum" },
  { group: "networkIn", metric: "NetworkIn", stat: "Sum" },
  { group: "networkOut", metric: "NetworkOut", stat: "Sum" },
  { group: "packetsIn", metric: "NetworkPacketsIn", stat: "Sum" },
  { group: "packetsOut", metric: "NetworkPacketsOut", stat: "Sum" },
  { group: "diskReads", metric: "DiskReadBytes", stat: "Sum" },
  { group: "diskWrites", metric: "DiskWriteBytes", stat: "Sum" },
  { group: "diskReadOps", metric: "DiskReadOps", stat: "Sum" },
  { group: "diskWriteOps", metric: "DiskWriteOps", stat: "Sum" },
  { group: "metadataNoToken", metric: "MetadataNoToken", stat: "Sum" },
];

/** The metrics behind the instance's Monitoring tab charts, for the last `hours` hours. */
export async function instanceMetrics(t: Target, id: string, hours: number, detailed: boolean): Promise<Record<string, MetricSeries[]>> {
  const cw = await getClient("cloudwatch", t.port, t.region);
  const period = hours <= 3 ? (detailed ? 60 : 300) : hours <= 24 ? 300 : 3600;
  const queries: MetricDataQuery[] = INSTANCE_METRICS.map((m, i) => ({
    Id: `m${i}`,
    MetricStat: { Metric: { Namespace: "AWS/EC2", MetricName: m.metric, Dimensions: [{ Name: "InstanceId", Value: id }] }, Period: period, Stat: m.stat },
  }));
  const end = new Date();
  const start = new Date(end.getTime() - hours * 3600_000);
  const { MetricDataResults } = await cw.send(new GetMetricDataCommand({ StartTime: start, EndTime: end, MetricDataQueries: queries }));
  const out: Record<string, MetricSeries[]> = {};
  INSTANCE_METRICS.forEach((m, i) => {
    const r = MetricDataResults?.find((x) => x.Id === `m${i}`);
    const points = (r?.Timestamps ?? []).map((ts, j) => ({ x: ts.toISOString(), y: r!.Values![j] })).sort((a, b) => a.x.localeCompare(b.x));
    (out[m.group] ??= []).push({ id: `m${i}`, label: m.metric, points });
  });
  return out;
}

// ---------- AMIs ----------

function image(i: SdkImage): Image {
  return {
    id: i.ImageId!,
    name: i.Name ?? "",
    description: i.Description ?? "",
    ownerId: i.OwnerId ?? "",
    ownerAlias: i.ImageOwnerAlias,
    location: i.ImageLocation,
    state: i.State ?? "",
    createdAt: i.CreationDate,
    architecture: i.Architecture ?? "",
    platformDetails: i.PlatformDetails ?? "Linux/UNIX",
    rootDeviceType: i.RootDeviceType ?? "",
    rootDeviceName: i.RootDeviceName,
    virtualization: i.VirtualizationType ?? "",
    bootMode: i.BootMode,
    public: Boolean(i.Public),
    blockDevices: (i.BlockDeviceMappings ?? []).map((b) => ({
      device: b.DeviceName ?? "",
      snapshotId: b.Ebs?.SnapshotId,
      size: b.Ebs?.VolumeSize,
      volumeType: b.Ebs?.VolumeType,
      deleteOnTermination: b.Ebs?.DeleteOnTermination,
      encrypted: b.Ebs?.Encrypted,
    })),
    tags: tagsOf(i.Tags),
  };
}

/** "self": AMIs owned by me. "public": public images (here, the Amazon images the emulator ships). */
export async function listImages(t: Target, owner: "self" | "public"): Promise<Image[]> {
  const client = await ec2(t);
  const r = await client.send(
    owner === "self" ? new DescribeImagesCommand({ Owners: ["self"] }) : new DescribeImagesCommand({ ExecutableUsers: ["all"], Filters: [{ Name: "is-public", Values: ["true"] }] }),
  );
  return (r.Images ?? []).map(image).sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

export async function getImage(t: Target, id: string): Promise<Image> {
  const r = await (await ec2(t)).send(new DescribeImagesCommand({ ImageIds: [id] }));
  const i = r.Images?.[0];
  if (!i) throw new HttpError(404, "InvalidAMIID.NotFound", `The image id '[${id}]' does not exist`);
  return image(i);
}

export async function deregisterImage(t: Target, id: string, deleteSnapshots: boolean) {
  await (await ec2(t)).send(new DeregisterImageCommand({ ImageId: id, DeleteAssociatedSnapshots: deleteSnapshots || undefined }));
}

// ---------- Key pairs ----------

export async function listKeyPairs(t: Target): Promise<KeyPair[]> {
  const { KeyPairs = [] } = await (await ec2(t)).send(new DescribeKeyPairsCommand({}));
  return KeyPairs.map((k) => ({
    id: k.KeyPairId ?? "",
    name: k.KeyName ?? "",
    type: k.KeyType ?? "rsa",
    fingerprint: k.KeyFingerprint ?? "",
    createdAt: iso(k.CreateTime),
    tags: tagsOf(k.Tags),
  })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Returns the private key: the only time it's available. */
export async function createKeyPair(t: Target, input: { name: string; type: "rsa" | "ed25519"; format: "pem" | "ppk"; tags: TagPair[] }) {
  const r = await (await ec2(t)).send(
    new CreateKeyPairCommand({
      KeyName: input.name,
      KeyType: input.type,
      KeyFormat: input.format,
      TagSpecifications: input.tags.length ? [{ ResourceType: "key-pair", Tags: sdkTags(input.tags) }] : undefined,
    }),
  );
  return { name: r.KeyName!, id: r.KeyPairId!, material: r.KeyMaterial ?? "" };
}

export async function importKeyPair(t: Target, input: { name: string; publicKey: string; tags: TagPair[] }) {
  const r = await (await ec2(t)).send(
    new ImportKeyPairCommand({
      KeyName: input.name,
      PublicKeyMaterial: new TextEncoder().encode(input.publicKey.trim()),
      TagSpecifications: input.tags.length ? [{ ResourceType: "key-pair", Tags: sdkTags(input.tags) }] : undefined,
    }),
  );
  return { name: r.KeyName!, id: r.KeyPairId! };
}

export async function deleteKeyPairs(t: Target, ids: string[]) {
  const client = await ec2(t);
  for (const id of ids) await client.send(new DeleteKeyPairCommand({ KeyPairId: id }));
}

// ---------- Security groups ----------

function peerOfRule(r: SecurityGroupRule): Peer {
  if (r.CidrIpv4) return { kind: "cidr4", value: r.CidrIpv4 };
  if (r.CidrIpv6) return { kind: "cidr6", value: r.CidrIpv6 };
  if (r.ReferencedGroupInfo?.GroupId) return { kind: "sg", value: r.ReferencedGroupInfo.GroupId };
  return { kind: "prefix", value: r.PrefixListId ?? "" };
}

const ruleOf = (r: SecurityGroupRule): SgRule => ({
  id: r.SecurityGroupRuleId ?? "",
  protocol: r.IpProtocol ?? "-1",
  from: r.FromPort ?? -1,
  to: r.ToPort ?? -1,
  peer: peerOfRule(r),
  description: r.Description ?? "",
});

function permission(r: SgRule): IpPermission {
  const ports = r.protocol === "-1" ? {} : { FromPort: r.from, ToPort: r.to };
  const description = r.description || undefined;
  const p: IpPermission = { IpProtocol: r.protocol, ...ports };
  if (r.peer.kind === "cidr4") p.IpRanges = [{ CidrIp: r.peer.value, Description: description }];
  else if (r.peer.kind === "cidr6") p.Ipv6Ranges = [{ CidrIpv6: r.peer.value, Description: description }];
  else if (r.peer.kind === "sg") p.UserIdGroupPairs = [{ GroupId: r.peer.value, Description: description }];
  else p.PrefixListIds = [{ PrefixListId: r.peer.value, Description: description }];
  return p;
}

async function rulesByGroup(client: EC2Client, groupIds?: string[]) {
  const rules = await pages(async (NextToken) => {
    const r = await client.send(
      new DescribeSecurityGroupRulesCommand({ Filters: groupIds ? [{ Name: "group-id", Values: groupIds }] : undefined, NextToken }),
    );
    return { items: r.SecurityGroupRules, next: r.NextToken };
  });
  const out = new Map<string, { inbound: SgRule[]; outbound: SgRule[] }>();
  for (const r of rules) {
    const g = out.get(r.GroupId!) ?? { inbound: [], outbound: [] };
    (r.IsEgress ? g.outbound : g.inbound).push(ruleOf(r));
    out.set(r.GroupId!, g);
  }
  return out;
}

export async function listSecurityGroups(t: Target, ids?: string[]): Promise<SecurityGroup[]> {
  const client = await ec2(t);
  const groups = await pages(async (NextToken) => {
    const r = await client.send(new DescribeSecurityGroupsCommand({ GroupIds: ids, NextToken }));
    return { items: r.SecurityGroups, next: r.NextToken };
  });
  const rules = await rulesByGroup(client, ids);
  return groups
    .map((g) => ({
      id: g.GroupId!,
      name: g.GroupName ?? "",
      description: g.Description ?? "",
      vpcId: g.VpcId,
      ownerId: g.OwnerId ?? "",
      arn: g.SecurityGroupArn,
      inbound: rules.get(g.GroupId!)?.inbound ?? [],
      outbound: rules.get(g.GroupId!)?.outbound ?? [],
      tags: tagsOf(g.Tags),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function getSecurityGroup(t: Target, id: string): Promise<SecurityGroup> {
  const [g] = await listSecurityGroups(t, [id]);
  if (!g) throw new HttpError(404, "InvalidGroup.NotFound", `The security group '${id}' does not exist`);
  return g;
}

/** Creates a group with its rules. `outbound: null` keeps the default allow-all outbound rule. */
export async function createSecurityGroup(
  t: Target,
  input: { name: string; description: string; vpcId: string; inbound: SgRule[]; outbound: SgRule[] | null; tags: TagPair[] },
): Promise<string> {
  const client = await ec2(t);
  const r = await client.send(
    new CreateSecurityGroupCommand({
      GroupName: input.name,
      Description: input.description,
      VpcId: input.vpcId || undefined,
      TagSpecifications: input.tags.length ? [{ ResourceType: "security-group", Tags: sdkTags(input.tags) }] : undefined,
    }),
  );
  const id = r.GroupId!;
  if (input.inbound.length) await saveRules(t, id, "inbound", input.inbound);
  if (input.outbound) await saveRules(t, id, "outbound", input.outbound);
  return id;
}

const sameRule = (a: SgRule, b: SgRule) =>
  a.protocol === b.protocol && a.from === b.from && a.to === b.to && a.peer.kind === b.peer.kind && a.peer.value === b.peer.value && a.description === b.description;

/**
 * Edit inbound rules / Edit outbound rules: rules removed from the list are revoked, changed rules
 * are modified in place (keeping their IDs), and new rules are authorized.
 */
export async function saveRules(t: Target, groupId: string, direction: Direction, rules: SgRule[]) {
  const client = await ec2(t);
  const current = (await rulesByGroup(client, [groupId])).get(groupId)?.[direction] ?? [];
  const keep = new Set(rules.filter((r) => r.id).map((r) => r.id));
  const revoked = current.filter((c) => !keep.has(c.id)).map((c) => c.id);
  if (revoked.length) {
    const input = { GroupId: groupId, SecurityGroupRuleIds: revoked };
    if (direction === "inbound") await client.send(new RevokeSecurityGroupIngressCommand(input));
    else await client.send(new RevokeSecurityGroupEgressCommand(input));
  }
  const changed = rules.filter((r) => r.id && current.some((c) => c.id === r.id && !sameRule(c, r)));
  if (changed.length) {
    await client.send(
      new ModifySecurityGroupRulesCommand({
        GroupId: groupId,
        SecurityGroupRules: changed.map((r) => ({
          SecurityGroupRuleId: r.id,
          SecurityGroupRule: {
            IpProtocol: r.protocol,
            FromPort: r.protocol === "-1" ? -1 : r.from,
            ToPort: r.protocol === "-1" ? -1 : r.to,
            CidrIpv4: r.peer.kind === "cidr4" ? r.peer.value : undefined,
            CidrIpv6: r.peer.kind === "cidr6" ? r.peer.value : undefined,
            ReferencedGroupId: r.peer.kind === "sg" ? r.peer.value : undefined,
            PrefixListId: r.peer.kind === "prefix" ? r.peer.value : undefined,
            Description: r.description || undefined,
          },
        })),
      }),
    );
  }
  const added = rules.filter((r) => !r.id);
  if (added.length) {
    const input = { GroupId: groupId, IpPermissions: added.map(permission) };
    if (direction === "inbound") await client.send(new AuthorizeSecurityGroupIngressCommand(input));
    else await client.send(new AuthorizeSecurityGroupEgressCommand(input));
  }
}

/** Deletes each group in turn. Returns the groups that couldn't be deleted, with the reason. */
export async function deleteSecurityGroups(t: Target, ids: string[]) {
  const client = await ec2(t);
  const failed: { id: string; message: string }[] = [];
  for (const id of ids) {
    try {
      await client.send(new DeleteSecurityGroupCommand({ GroupId: id }));
    } catch (e) {
      failed.push({ id, message: (e as Error).message });
    }
  }
  return { failed };
}

// ---------- Network and catalog ----------

export async function listVpcs(t: Target): Promise<Vpc[]> {
  const { Vpcs = [] } = await (await ec2(t)).send(new DescribeVpcsCommand({}));
  return Vpcs.map((v) => ({ id: v.VpcId!, cidr: v.CidrBlock ?? "", isDefault: Boolean(v.IsDefault), name: nameOf(tagsOf(v.Tags)) }));
}

export async function listSubnets(t: Target): Promise<Subnet[]> {
  const { Subnets = [] } = await (await ec2(t)).send(new DescribeSubnetsCommand({}));
  return Subnets.map((s) => ({
    id: s.SubnetId!,
    vpcId: s.VpcId ?? "",
    az: s.AvailabilityZone ?? "",
    cidr: s.CidrBlock ?? "",
    isDefault: Boolean(s.DefaultForAz),
    mapPublicIp: Boolean(s.MapPublicIpOnLaunch),
    name: nameOf(tagsOf(s.Tags)),
  })).sort((a, b) => a.az.localeCompare(b.az));
}

// The catalog doesn't change while an emulator runs: fetched once per emulator and Region.
const typeCache = new Map<string, Promise<InstanceType[]>>();

export function listInstanceTypes(t: Target): Promise<InstanceType[]> {
  const key = `${t.port}:${t.region}`;
  let cached = typeCache.get(key);
  if (!cached) {
    cached = (async () => {
      const client = await ec2(t);
      const types = await pages(async (NextToken) => {
        const r = await client.send(new DescribeInstanceTypesCommand({ NextToken, MaxResults: 100 }));
        return { items: r.InstanceTypes, next: r.NextToken };
      });
      return types
        .map((x) => ({
          type: x.InstanceType!,
          vcpus: x.VCpuInfo?.DefaultVCpus ?? 0,
          memoryMiB: x.MemoryInfo?.SizeInMiB ?? 0,
          architectures: x.ProcessorInfo?.SupportedArchitectures ?? [],
          freeTier: Boolean(x.FreeTierEligible),
          currentGeneration: Boolean(x.CurrentGeneration),
          network: x.NetworkInfo?.NetworkPerformance,
        }))
        .sort((a, b) => a.type.localeCompare(b.type, undefined, { numeric: true }));
    })();
    cached.catch(() => typeCache.delete(key));
    typeCache.set(key, cached);
  }
  return cached;
}

/** Instances that aren't terminated, for the home page. */
export async function countInstances(t: Target): Promise<number> {
  return (await describe(await ec2(t))).filter((i) => i.State?.Name !== "terminated").length;
}

/** The EC2 Dashboard's Resources counts. A count that fails shows as null. */
export async function resourceCounts(t: Target) {
  const client = await ec2(t);
  const count = (p: Promise<number>) => p.catch(() => null);
  const instances = describe(client);
  const [running, all, keyPairs, groups, volumes, snapshots, images, launchTemplates, loadBalancers, targetGroups, autoScalingGroups] = await Promise.all([
    count(instances.then((x) => x.filter((i) => i.State?.Name === "running").length)),
    count(instances.then((x) => x.filter((i) => i.State?.Name !== "terminated").length)),
    count(client.send(new DescribeKeyPairsCommand({})).then((r) => r.KeyPairs?.length ?? 0)),
    count(client.send(new DescribeSecurityGroupsCommand({})).then((r) => r.SecurityGroups?.length ?? 0)),
    count(client.send(new DescribeVolumesCommand({})).then((r) => r.Volumes?.length ?? 0)),
    count(client.send(new DescribeSnapshotsCommand({ OwnerIds: ["self"] })).then((r) => r.Snapshots?.length ?? 0)),
    count(client.send(new DescribeImagesCommand({ Owners: ["self"] })).then((r) => r.Images?.length ?? 0)),
    count(countLaunchTemplates(t)),
    count(countLoadBalancers(t)),
    count(countTargetGroups(t)),
    count(countAutoScalingGroups(t)),
  ]);
  return { running, instances: all, keyPairs, securityGroups: groups, volumes, snapshots, images, launchTemplates, loadBalancers, targetGroups, autoScalingGroups };
}
