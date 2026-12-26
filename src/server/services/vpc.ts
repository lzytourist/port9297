import "server-only";
import {
  AllocateAddressCommand,
  AssociateAddressCommand,
  AssociateRouteTableCommand,
  AttachInternetGatewayCommand,
  CreateInternetGatewayCommand,
  CreateNatGatewayCommand,
  CreateRouteCommand,
  CreateRouteTableCommand,
  CreateSubnetCommand,
  CreateVpcCommand,
  CreateVpcEndpointCommand,
  DeleteInternetGatewayCommand,
  DeleteNatGatewayCommand,
  DeleteNetworkAclCommand,
  DeleteRouteCommand,
  DeleteRouteTableCommand,
  DeleteSecurityGroupCommand,
  DeleteSubnetCommand,
  DeleteVpcCommand,
  DeleteVpcEndpointsCommand,
  DescribeAddressesCommand,
  DescribeAvailabilityZonesCommand,
  DescribeInstancesCommand,
  DescribeInternetGatewaysCommand,
  DescribeNatGatewaysCommand,
  DescribeNetworkInterfacesCommand,
  DescribeNetworkAclsCommand,
  DescribeRouteTablesCommand,
  DescribeSecurityGroupsCommand,
  DescribeSubnetsCommand,
  DescribeVpcAttributeCommand,
  DescribeVpcEndpointsCommand,
  DescribeVpcsCommand,
  DetachInternetGatewayCommand,
  DisassociateAddressCommand,
  DisassociateRouteTableCommand,
  ModifySubnetAttributeCommand,
  ModifyVpcAttributeCommand,
  ReleaseAddressCommand,
  ReplaceRouteCommand,
  ReplaceRouteTableAssociationCommand,
  waitUntilNatGatewayAvailable,
  type EC2Client,
  type Route as SdkRoute,
  type RouteTable as SdkRouteTable,
  type Tag,
  type TagSpecification,
} from "@aws-sdk/client-ec2";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import type { Target } from "@/server/services/s3";
import {
  nameOf,
  planVpc,
  targetKindOf,
  type ElasticIp,
  type InternetGateway,
  type NatGateway,
  type Route,
  type RouteTable,
  type Subnet,
  type TagPair,
  type Vpc,
  type VpcDetails,
  type VpcForm,
} from "@/lib/vpc";

const ec2 = (t: Target): Promise<EC2Client> => getClient("ec2", t.port, t.region);
const tagsOf = (tags?: Tag[]): TagPair[] => (tags ?? []).map((x) => ({ key: x.Key!, value: x.Value ?? "" }));
type ResourceType = NonNullable<TagSpecification["ResourceType"]>;
/** Tags for a new resource: its Name (if any) and the extra tags. */
function tagSpec(type: ResourceType, name: string, tags: TagPair[] = []): TagSpecification[] | undefined {
  const all = [...(name ? [{ key: "Name", value: name }] : []), ...tags.filter((x) => x.key !== "Name" || !name)];
  return all.length ? [{ ResourceType: type, Tags: all.map((x) => ({ Key: x.key, Value: x.value })) }] : undefined;
}
const byVpc = (vpcId?: string) => (vpcId ? [{ Name: "vpc-id", Values: [vpcId] }] : undefined);

export async function availabilityZones(t: Target): Promise<{ name: string; id: string }[]> {
  const { AvailabilityZones = [] } = await (await ec2(t)).send(new DescribeAvailabilityZonesCommand({}));
  return AvailabilityZones.filter((z) => z.State === "available" && (z.ZoneType ?? "availability-zone") === "availability-zone").map((z) => ({ name: z.ZoneName!, id: z.ZoneId ?? "" }));
}

// ---------- VPCs ----------

async function routeTables(client: EC2Client, vpcId?: string) {
  const { RouteTables = [] } = await client.send(new DescribeRouteTablesCommand({ Filters: byVpc(vpcId) }));
  return RouteTables;
}

export async function listVpcs(t: Target): Promise<Vpc[]> {
  const client = await ec2(t);
  const [{ Vpcs = [] }, tables, { NetworkAcls = [] }] = await Promise.all([
    client.send(new DescribeVpcsCommand({})),
    routeTables(client),
    client.send(new DescribeNetworkAclsCommand({})),
  ]);
  return Vpcs.map((v) => {
    const tags = tagsOf(v.Tags);
    return {
      id: v.VpcId!,
      name: nameOf(tags),
      state: v.State ?? "",
      cidr: v.CidrBlock ?? "",
      cidrs: (v.CidrBlockAssociationSet ?? []).map((c) => c.CidrBlock!).filter(Boolean),
      isDefault: Boolean(v.IsDefault),
      tenancy: v.InstanceTenancy ?? "default",
      dhcpOptionsId: v.DhcpOptionsId,
      ownerId: v.OwnerId ?? "",
      mainRouteTableId: tables.find((r) => r.VpcId === v.VpcId && r.Associations?.some((a) => a.Main))?.RouteTableId,
      mainNetworkAclId: NetworkAcls.find((a) => a.VpcId === v.VpcId && a.IsDefault)?.NetworkAclId,
      tags,
    };
  }).sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.id.localeCompare(b.id));
}

export async function getVpc(t: Target, id: string): Promise<VpcDetails> {
  const vpc = (await listVpcs(t)).find((v) => v.id === id);
  if (!vpc) throw new HttpError(404, "InvalidVpcID.NotFound", `The vpc ID '${id}' does not exist`);
  const client = await ec2(t);
  const [h, s] = await Promise.all([
    client.send(new DescribeVpcAttributeCommand({ VpcId: id, Attribute: "enableDnsHostnames" })),
    client.send(new DescribeVpcAttributeCommand({ VpcId: id, Attribute: "enableDnsSupport" })),
  ]);
  return { ...vpc, dnsHostnames: Boolean(h.EnableDnsHostnames?.Value), dnsSupport: Boolean(s.EnableDnsSupport?.Value) };
}

export async function setVpcDns(t: Target, id: string, dnsSupport: boolean, dnsHostnames: boolean) {
  const client = await ec2(t);
  // DNS hostnames need DNS resolution: turn resolution on first, hostnames off first.
  if (dnsSupport) await client.send(new ModifyVpcAttributeCommand({ VpcId: id, EnableDnsSupport: { Value: true } }));
  await client.send(new ModifyVpcAttributeCommand({ VpcId: id, EnableDnsHostnames: { Value: dnsHostnames } }));
  if (!dnsSupport) await client.send(new ModifyVpcAttributeCommand({ VpcId: id, EnableDnsSupport: { Value: false } }));
}

export interface CreateStep {
  label: string;
  id?: string;
}

/**
 * Create VPC. "VPC only" creates the VPC; "VPC and more" also creates the subnets, internet
 * gateway, route tables, NAT gateways (with Elastic IPs) and the S3 gateway endpoint, in the
 * console's order. Returns the steps done; on failure, the error names the step it stopped at.
 */
export async function createVpc(t: Target, f: VpcForm): Promise<{ vpcId: string; steps: CreateStep[] }> {
  const client = await ec2(t);
  const steps: CreateStep[] = [];
  const step = async <T>(label: string, fn: () => Promise<T>, idOf: (v: T) => string | undefined): Promise<T> => {
    try {
      const v = await fn();
      steps.push({ label, id: idOf(v) });
      return v;
    } catch (e) {
      const err = e as Error & { name?: string };
      throw new HttpError(400, err.name ?? "Error", `${label} failed: ${err.message}. Completed before it: ${steps.map((s) => `${s.label}${s.id ? ` (${s.id})` : ""}`).join("; ") || "nothing"}.`);
    }
  };
  const plan = f.mode === "vpc-and-more" ? planVpc(f, (await availabilityZones(t)).map((z) => z.name)) : null;
  const vpcName = plan ? plan.vpcName : f.name;
  const vpc = await step(
    "Create VPC",
    () => client.send(new CreateVpcCommand({ CidrBlock: f.cidr, InstanceTenancy: f.tenancy, TagSpecifications: tagSpec("vpc", vpcName, f.tags) })),
    (r) => r.Vpc?.VpcId,
  );
  const vpcId = vpc.Vpc!.VpcId!;
  if (!plan) return { vpcId, steps };

  if (f.dnsHostnames || !f.dnsSupport) await step("Enable DNS hostnames", () => setVpcDns(t, vpcId, f.dnsSupport, f.dnsHostnames), () => undefined);
  const subnetIds: string[] = [];
  for (const s of plan.subnets) {
    const r = await step(
      `Create subnet ${s.cidr}`,
      () => client.send(new CreateSubnetCommand({ VpcId: vpcId, CidrBlock: s.cidr, AvailabilityZone: s.az, TagSpecifications: tagSpec("subnet", s.name, f.tags) })),
      (x) => x.Subnet?.SubnetId,
    );
    subnetIds.push(r.Subnet!.SubnetId!);
  }
  const publicIdx = plan.subnets.map((s, i) => (s.kind === "public" ? i : -1)).filter((i) => i >= 0);
  let publicRtb: string | undefined;
  if (plan.igwName !== undefined) {
    const igw = await step("Create internet gateway", () => client.send(new CreateInternetGatewayCommand({ TagSpecifications: tagSpec("internet-gateway", plan.igwName!, f.tags) })), (r) => r.InternetGateway?.InternetGatewayId);
    const igwId = igw.InternetGateway!.InternetGatewayId!;
    await step("Attach internet gateway to the VPC", () => client.send(new AttachInternetGatewayCommand({ InternetGatewayId: igwId, VpcId: vpcId })), () => igwId);
    const rtb = await step("Create route table", () => client.send(new CreateRouteTableCommand({ VpcId: vpcId, TagSpecifications: tagSpec("route-table", plan.publicRouteTable!, f.tags) })), (r) => r.RouteTable?.RouteTableId);
    publicRtb = rtb.RouteTable!.RouteTableId!;
    await step("Create route", () => client.send(new CreateRouteCommand({ RouteTableId: publicRtb, DestinationCidrBlock: "0.0.0.0/0", GatewayId: igwId })), () => publicRtb);
    for (const i of publicIdx) {
      await step("Associate route table", () => client.send(new AssociateRouteTableCommand({ RouteTableId: publicRtb, SubnetId: subnetIds[i] })), (r) => r.AssociationId);
    }
  }
  // NAT gateways, each with a new Elastic IP, in the public subnet of its AZ.
  const nats = new Map<string, string>();
  for (const n of plan.natGateways) {
    const eip = await step("Allocate elastic IP", () => client.send(new AllocateAddressCommand({ Domain: "vpc", TagSpecifications: tagSpec("elastic-ip", n.eipName, f.tags) })), (r) => r.AllocationId);
    const subnet = subnetIds[publicIdx.find((i) => plan.subnets[i].az === n.az) ?? publicIdx[0]];
    const nat = await step(
      "Create NAT gateway",
      () => client.send(new CreateNatGatewayCommand({ SubnetId: subnet, AllocationId: eip.AllocationId, ConnectivityType: "public", TagSpecifications: tagSpec("natgateway", n.name, f.tags) })),
      (r) => r.NatGateway?.NatGatewayId,
    );
    nats.set(n.az, nat.NatGateway!.NatGatewayId!);
  }
  if (nats.size) {
    await step(
      "Wait for NAT gateways to activate",
      () => waitUntilNatGatewayAvailable({ client, maxWaitTime: 120, minDelay: 1, maxDelay: 3 }, { NatGatewayIds: [...nats.values()] }),
      () => undefined,
    );
  }
  const privateRtbs: string[] = [];
  for (const r of plan.privateRouteTables) {
    const s = plan.subnets[r.subnetIndex];
    const rtb = await step("Create route table", () => client.send(new CreateRouteTableCommand({ VpcId: vpcId, TagSpecifications: tagSpec("route-table", r.name, f.tags) })), (x) => x.RouteTable?.RouteTableId);
    const rtbId = rtb.RouteTable!.RouteTableId!;
    privateRtbs.push(rtbId);
    const nat = nats.get(s.az) ?? [...nats.values()][0];
    if (nat) await step("Create route", () => client.send(new CreateRouteCommand({ RouteTableId: rtbId, DestinationCidrBlock: "0.0.0.0/0", NatGatewayId: nat })), () => rtbId);
    await step("Associate route table", () => client.send(new AssociateRouteTableCommand({ RouteTableId: rtbId, SubnetId: subnetIds[r.subnetIndex] })), (x) => x.AssociationId);
  }
  if (plan.endpointName !== undefined) {
    const tables = privateRtbs.length ? privateRtbs : publicRtb ? [publicRtb] : [];
    await step(
      "Create S3 endpoint",
      () =>
        client.send(
          new CreateVpcEndpointCommand({
            VpcId: vpcId,
            ServiceName: `com.amazonaws.${t.region}.s3`,
            VpcEndpointType: "Gateway",
            RouteTableIds: tables,
            TagSpecifications: tagSpec("vpc-endpoint", plan.endpointName!, f.tags),
          }),
        ),
      (r) => r.VpcEndpoint?.VpcEndpointId,
    );
  }
  return { vpcId, steps };
}

/** What Delete VPC would do: resources that block it, and resources deleted with it. */
export async function vpcDependencies(t: Target, id: string) {
  const client = await ec2(t);
  const [instances, nats, subnets, igws, tables, groups, acls, endpoints] = await Promise.all([
    client.send(new DescribeInstancesCommand({ Filters: [...byVpc(id)!, { Name: "instance-state-name", Values: ["pending", "running", "stopping", "stopped", "shutting-down"] }] })),
    client.send(new DescribeNatGatewaysCommand({ Filter: byVpc(id) })),
    client.send(new DescribeSubnetsCommand({ Filters: byVpc(id) })),
    client.send(new DescribeInternetGatewaysCommand({ Filters: [{ Name: "attachment.vpc-id", Values: [id] }] })),
    routeTables(client, id),
    client.send(new DescribeSecurityGroupsCommand({ Filters: byVpc(id) })),
    client.send(new DescribeNetworkAclsCommand({ Filters: byVpc(id) })),
    client.send(new DescribeVpcEndpointsCommand({ Filters: byVpc(id) })),
  ]);
  const named = (id: string, tags?: Tag[]) => ({ id, name: nameOf(tagsOf(tags)) });
  return {
    blocking: [
      ...(instances.Reservations ?? []).flatMap((r) => r.Instances ?? []).map((i) => ({ type: "Instance", ...named(i.InstanceId!, i.Tags) })),
      ...(nats.NatGateways ?? []).filter((n) => n.State !== "deleted" && n.State !== "deleting").map((n) => ({ type: "NAT gateway", ...named(n.NatGatewayId!, n.Tags) })),
    ],
    deleted: [
      ...(subnets.Subnets ?? []).map((s) => ({ type: "Subnet", ...named(s.SubnetId!, s.Tags) })),
      ...(igws.InternetGateways ?? []).map((g) => ({ type: "Internet gateway", ...named(g.InternetGatewayId!, g.Tags) })),
      ...tables.filter((r) => !r.Associations?.some((a) => a.Main)).map((r) => ({ type: "Route table", ...named(r.RouteTableId!, r.Tags) })),
      ...(groups.SecurityGroups ?? []).filter((g) => g.GroupName !== "default").map((g) => ({ type: "Security group", ...named(g.GroupId!, g.Tags) })),
      ...(acls.NetworkAcls ?? []).filter((a) => !a.IsDefault).map((a) => ({ type: "Network ACL", ...named(a.NetworkAclId!, a.Tags) })),
      ...(endpoints.VpcEndpoints ?? []).filter((e) => e.VpcEndpointType === "Gateway").map((e) => ({ type: "Gateway endpoint", ...named(e.VpcEndpointId!, e.Tags) })),
    ],
  };
}

/** Delete VPC: deletes the resources listed by vpcDependencies, then the VPC. */
export async function deleteVpc(t: Target, id: string) {
  const deps = await vpcDependencies(t, id);
  if (deps.blocking.length) {
    throw new HttpError(400, "DependencyViolation", `Delete or terminate these first: ${deps.blocking.map((b) => `${b.type} ${b.id}`).join(", ")}.`);
  }
  const client = await ec2(t);
  const of = (type: string) => deps.deleted.filter((d) => d.type === type).map((d) => d.id);
  const endpoints = of("Gateway endpoint");
  if (endpoints.length) await client.send(new DeleteVpcEndpointsCommand({ VpcEndpointIds: endpoints }));
  for (const g of of("Internet gateway")) {
    await client.send(new DetachInternetGatewayCommand({ InternetGatewayId: g, VpcId: id }));
    await client.send(new DeleteInternetGatewayCommand({ InternetGatewayId: g }));
  }
  for (const s of of("Subnet")) await client.send(new DeleteSubnetCommand({ SubnetId: s }));
  for (const r of of("Route table")) await client.send(new DeleteRouteTableCommand({ RouteTableId: r }));
  for (const g of of("Security group")) await client.send(new DeleteSecurityGroupCommand({ GroupId: g }));
  for (const a of of("Network ACL")) await client.send(new DeleteNetworkAclCommand({ NetworkAclId: a }));
  await client.send(new DeleteVpcCommand({ VpcId: id }));
}

// ---------- Subnets ----------

export async function listSubnets(t: Target, vpcId?: string): Promise<Subnet[]> {
  const client = await ec2(t);
  const [{ Subnets = [] }, tables, { NetworkAcls = [] }] = await Promise.all([
    client.send(new DescribeSubnetsCommand({ Filters: byVpc(vpcId) })),
    routeTables(client, vpcId),
    client.send(new DescribeNetworkAclsCommand({ Filters: byVpc(vpcId) })),
  ]);
  return Subnets.map((s) => {
    const tags = tagsOf(s.Tags);
    const explicit = tables.find((r) => r.Associations?.some((a) => a.SubnetId === s.SubnetId));
    const main = tables.find((r) => r.VpcId === s.VpcId && r.Associations?.some((a) => a.Main));
    return {
      id: s.SubnetId!,
      name: nameOf(tags),
      state: s.State ?? "",
      vpcId: s.VpcId ?? "",
      cidr: s.CidrBlock ?? "",
      az: s.AvailabilityZone ?? "",
      azId: s.AvailabilityZoneId,
      availableIps: s.AvailableIpAddressCount ?? 0,
      isDefault: Boolean(s.DefaultForAz),
      mapPublicIp: Boolean(s.MapPublicIpOnLaunch),
      arn: s.SubnetArn,
      ownerId: s.OwnerId ?? "",
      routeTableId: (explicit ?? main)?.RouteTableId,
      networkAclId: NetworkAcls.find((a) => a.Associations?.some((x) => x.SubnetId === s.SubnetId))?.NetworkAclId,
      tags,
    };
  }).sort((a, b) => a.vpcId.localeCompare(b.vpcId) || a.az.localeCompare(b.az) || a.cidr.localeCompare(b.cidr, undefined, { numeric: true }));
}

export async function createSubnets(t: Target, vpcId: string, subnets: { name: string; az: string; cidr: string; tags: TagPair[] }[]) {
  const client = await ec2(t);
  const ids: string[] = [];
  for (const s of subnets) {
    const r = await client.send(new CreateSubnetCommand({ VpcId: vpcId, CidrBlock: s.cidr, AvailabilityZone: s.az || undefined, TagSpecifications: tagSpec("subnet", s.name, s.tags) }));
    ids.push(r.Subnet!.SubnetId!);
  }
  return { ids };
}

export async function setSubnetPublicIp(t: Target, id: string, enabled: boolean) {
  await (await ec2(t)).send(new ModifySubnetAttributeCommand({ SubnetId: id, MapPublicIpOnLaunch: { Value: enabled } }));
}

/** Edit route table association: point the subnet at another route table (or back at the main one). */
export async function setSubnetRouteTable(t: Target, subnetId: string, routeTableId: string) {
  const client = await ec2(t);
  const tables = await routeTables(client);
  const current = tables.flatMap((r) => r.Associations ?? []).find((a) => a.SubnetId === subnetId);
  const target = tables.find((r) => r.RouteTableId === routeTableId);
  if (!target) throw new HttpError(404, "InvalidRouteTableID.NotFound", `The routeTable ID '${routeTableId}' does not exist`);
  const isMain = target.Associations?.some((a) => a.Main);
  if (current) {
    if (current.RouteTableId === routeTableId) return;
    if (isMain) await client.send(new DisassociateRouteTableCommand({ AssociationId: current.RouteTableAssociationId }));
    else await client.send(new ReplaceRouteTableAssociationCommand({ AssociationId: current.RouteTableAssociationId, RouteTableId: routeTableId }));
  } else if (!isMain) {
    await client.send(new AssociateRouteTableCommand({ RouteTableId: routeTableId, SubnetId: subnetId }));
  }
}

export async function deleteSubnets(t: Target, ids: string[]) {
  const client = await ec2(t);
  const failed: { id: string; message: string }[] = [];
  for (const id of ids) {
    try {
      await client.send(new DeleteSubnetCommand({ SubnetId: id }));
    } catch (e) {
      failed.push({ id, message: (e as Error).message });
    }
  }
  return { failed };
}

// ---------- Route tables ----------

function route(r: SdkRoute): Route {
  const target = r.GatewayId ?? r.NatGatewayId ?? r.InstanceId ?? r.NetworkInterfaceId ?? r.VpcPeeringConnectionId ?? r.TransitGatewayId ?? r.LocalGatewayId ?? r.CarrierGatewayId ?? r.EgressOnlyInternetGatewayId ?? "";
  return {
    destination: r.DestinationCidrBlock ?? r.DestinationIpv6CidrBlock ?? r.DestinationPrefixListId ?? "",
    target,
    kind: targetKindOf(target),
    state: r.State ?? "active",
    origin: r.Origin ?? "",
  };
}

function table(r: SdkRouteTable): RouteTable {
  const tags = tagsOf(r.Tags);
  return {
    id: r.RouteTableId!,
    name: nameOf(tags),
    vpcId: r.VpcId ?? "",
    main: Boolean(r.Associations?.some((a) => a.Main)),
    ownerId: r.OwnerId ?? "",
    routes: (r.Routes ?? []).map(route),
    subnets: (r.Associations ?? []).filter((a) => a.SubnetId).map((a) => ({ subnetId: a.SubnetId!, associationId: a.RouteTableAssociationId! })),
    mainAssociationId: r.Associations?.find((a) => a.Main)?.RouteTableAssociationId,
    tags,
  };
}

export async function listRouteTables(t: Target, vpcId?: string): Promise<RouteTable[]> {
  return (await routeTables(await ec2(t), vpcId)).map(table).sort((a, b) => a.vpcId.localeCompare(b.vpcId) || Number(b.main) - Number(a.main) || a.id.localeCompare(b.id));
}

export async function getRouteTable(t: Target, id: string): Promise<RouteTable> {
  const { RouteTables = [] } = await (await ec2(t)).send(new DescribeRouteTablesCommand({ RouteTableIds: [id] }));
  if (!RouteTables[0]) throw new HttpError(404, "InvalidRouteTableID.NotFound", `The routeTable ID '${id}' does not exist`);
  return table(RouteTables[0]);
}

export async function createRouteTable(t: Target, vpcId: string, name: string, tags: TagPair[]) {
  const r = await (await ec2(t)).send(new CreateRouteTableCommand({ VpcId: vpcId, TagSpecifications: tagSpec("route-table", name, tags) }));
  return { id: r.RouteTable!.RouteTableId! };
}

const targetInput = (target: string) => {
  const kind = targetKindOf(target);
  if (kind === "nat") return { NatGatewayId: target };
  if (kind === "instance") return { InstanceId: target };
  if (kind === "eni") return { NetworkInterfaceId: target };
  if (kind === "pcx") return { VpcPeeringConnectionId: target };
  return { GatewayId: target };
};

/**
 * Edit routes: the full list after editing. The local route and routes the table didn't create
 * (gateway endpoints) aren't editable and are left alone.
 */
export async function saveRoutes(t: Target, id: string, routes: { destination: string; target: string }[]) {
  const client = await ec2(t);
  const current = (await getRouteTable(t, id)).routes.filter((r) => r.kind !== "local" && r.kind !== "vpce" && r.origin !== "CreateRouteTable" && r.destination.includes("/"));
  const wanted = new Map(routes.map((r) => [r.destination, r.target]));
  for (const r of current) {
    if (!wanted.has(r.destination)) await client.send(new DeleteRouteCommand({ RouteTableId: id, DestinationCidrBlock: r.destination }));
  }
  for (const [destination, target] of wanted) {
    const was = current.find((r) => r.destination === destination);
    if (!was) await client.send(new CreateRouteCommand({ RouteTableId: id, DestinationCidrBlock: destination, ...targetInput(target) }));
    else if (was.target !== target) await client.send(new ReplaceRouteCommand({ RouteTableId: id, DestinationCidrBlock: destination, ...targetInput(target) }));
  }
}

/** Edit subnet associations: the subnets that should use this table explicitly. */
export async function saveAssociations(t: Target, id: string, subnetIds: string[]) {
  const client = await ec2(t);
  const tables = await routeTables(client);
  const mine = tables.find((r) => r.RouteTableId === id);
  if (!mine) throw new HttpError(404, "InvalidRouteTableID.NotFound", `The routeTable ID '${id}' does not exist`);
  for (const a of mine.Associations ?? []) {
    if (a.SubnetId && !subnetIds.includes(a.SubnetId)) await client.send(new DisassociateRouteTableCommand({ AssociationId: a.RouteTableAssociationId }));
  }
  for (const s of subnetIds) {
    const elsewhere = tables.flatMap((r) => (r.Associations ?? []).map((a) => ({ ...a, table: r.RouteTableId }))).find((a) => a.SubnetId === s);
    if (elsewhere?.table === id) continue;
    if (elsewhere) await client.send(new ReplaceRouteTableAssociationCommand({ AssociationId: elsewhere.RouteTableAssociationId, RouteTableId: id }));
    else await client.send(new AssociateRouteTableCommand({ RouteTableId: id, SubnetId: s }));
  }
}

/** Set main route table: moves the VPC's main association to this table. */
export async function setMainRouteTable(t: Target, id: string) {
  const client = await ec2(t);
  const rt = await getRouteTable(t, id);
  const main = (await routeTables(client, rt.vpcId)).find((r) => r.Associations?.some((a) => a.Main));
  const assoc = main?.Associations?.find((a) => a.Main)?.RouteTableAssociationId;
  if (!assoc || main?.RouteTableId === id) return;
  await client.send(new ReplaceRouteTableAssociationCommand({ AssociationId: assoc, RouteTableId: id }));
}

export async function deleteRouteTable(t: Target, id: string) {
  await (await ec2(t)).send(new DeleteRouteTableCommand({ RouteTableId: id }));
}

// ---------- Internet gateways ----------

export async function listInternetGateways(t: Target): Promise<InternetGateway[]> {
  const { InternetGateways = [] } = await (await ec2(t)).send(new DescribeInternetGatewaysCommand({}));
  return InternetGateways.map((g) => {
    const tags = tagsOf(g.Tags);
    const a = g.Attachments?.[0];
    return { id: g.InternetGatewayId!, name: nameOf(tags), state: a && a.State !== "detached" ? "attached" : "detached", vpcId: a?.State !== "detached" ? a?.VpcId : undefined, ownerId: g.OwnerId ?? "", tags };
  }).sort((a, b) => a.id.localeCompare(b.id));
}

export async function createInternetGateway(t: Target, name: string, tags: TagPair[]) {
  const r = await (await ec2(t)).send(new CreateInternetGatewayCommand({ TagSpecifications: tagSpec("internet-gateway", name, tags) }));
  return { id: r.InternetGateway!.InternetGatewayId! };
}

export async function attachInternetGateway(t: Target, id: string, vpcId: string) {
  await (await ec2(t)).send(new AttachInternetGatewayCommand({ InternetGatewayId: id, VpcId: vpcId }));
}

export async function detachInternetGateway(t: Target, id: string) {
  const g = (await listInternetGateways(t)).find((x) => x.id === id);
  if (!g?.vpcId) return;
  await (await ec2(t)).send(new DetachInternetGatewayCommand({ InternetGatewayId: id, VpcId: g.vpcId }));
}

export async function deleteInternetGateway(t: Target, id: string) {
  await (await ec2(t)).send(new DeleteInternetGatewayCommand({ InternetGatewayId: id }));
}

// ---------- NAT gateways ----------

export async function listNatGateways(t: Target): Promise<NatGateway[]> {
  const { NatGateways = [] } = await (await ec2(t)).send(new DescribeNatGatewaysCommand({}));
  return NatGateways.map((n) => {
    const tags = tagsOf(n.Tags);
    const a = n.NatGatewayAddresses?.find((x) => x.IsPrimary) ?? n.NatGatewayAddresses?.[0];
    return {
      id: n.NatGatewayId!,
      name: nameOf(tags),
      connectivity: n.ConnectivityType ?? "public",
      state: n.State ?? "",
      stateMessage: n.FailureMessage,
      publicIp: a?.PublicIp,
      privateIp: a?.PrivateIp,
      allocationId: a?.AllocationId,
      networkInterfaceId: a?.NetworkInterfaceId,
      vpcId: n.VpcId ?? "",
      subnetId: n.SubnetId ?? "",
      createdAt: n.CreateTime?.toISOString(),
      tags,
    };
  }).sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

export async function createNatGateway(t: Target, input: { name: string; subnetId: string; connectivity: "public" | "private"; allocationId: string; tags: TagPair[] }) {
  const r = await (await ec2(t)).send(
    new CreateNatGatewayCommand({
      SubnetId: input.subnetId,
      ConnectivityType: input.connectivity,
      AllocationId: input.connectivity === "public" ? input.allocationId : undefined,
      TagSpecifications: tagSpec("natgateway", input.name, input.tags),
    }),
  );
  return { id: r.NatGateway!.NatGatewayId! };
}

export async function deleteNatGateway(t: Target, id: string) {
  await (await ec2(t)).send(new DeleteNatGatewayCommand({ NatGatewayId: id }));
}

// ---------- Elastic IPs ----------

/** For Associate Elastic IP address: network interfaces and their private addresses. */
export async function listNetworkInterfaces(t: Target) {
  const { NetworkInterfaces = [] } = await (await ec2(t)).send(new DescribeNetworkInterfacesCommand({}));
  return NetworkInterfaces.map((n) => ({
    id: n.NetworkInterfaceId!,
    description: n.Description ?? "",
    instanceId: n.Attachment?.InstanceId,
    vpcId: n.VpcId ?? "",
    privateIps: (n.PrivateIpAddresses ?? []).map((a) => a.PrivateIpAddress!).filter(Boolean),
  }));
}

export async function listAddresses(t: Target): Promise<ElasticIp[]> {
  const { Addresses = [] } = await (await ec2(t)).send(new DescribeAddressesCommand({}));
  return Addresses.map((a) => {
    const tags = tagsOf(a.Tags);
    return {
      allocationId: a.AllocationId!,
      publicIp: a.PublicIp ?? "",
      name: nameOf(tags),
      associationId: a.AssociationId,
      instanceId: a.InstanceId || undefined,
      networkInterfaceId: a.NetworkInterfaceId,
      privateIp: a.PrivateIpAddress,
      networkBorderGroup: a.NetworkBorderGroup,
      tags,
    };
  });
}

export async function allocateAddress(t: Target, tags: TagPair[]) {
  const r = await (await ec2(t)).send(new AllocateAddressCommand({ Domain: "vpc", TagSpecifications: tagSpec("elastic-ip", "", tags) }));
  return { allocationId: r.AllocationId!, publicIp: r.PublicIp! };
}

export async function associateAddress(t: Target, allocationId: string, target: { instanceId?: string; networkInterfaceId?: string; privateIp?: string; allowReassociation: boolean }) {
  const r = await (await ec2(t)).send(
    new AssociateAddressCommand({
      AllocationId: allocationId,
      InstanceId: target.instanceId,
      NetworkInterfaceId: target.networkInterfaceId,
      PrivateIpAddress: target.privateIp || undefined,
      AllowReassociation: target.allowReassociation,
    }),
  );
  return { associationId: r.AssociationId };
}

export async function disassociateAddress(t: Target, allocationId: string) {
  const a = (await listAddresses(t)).find((x) => x.allocationId === allocationId);
  if (!a?.associationId) return;
  await (await ec2(t)).send(new DisassociateAddressCommand({ AssociationId: a.associationId }));
}

export async function releaseAddresses(t: Target, ids: string[]) {
  const client = await ec2(t);
  for (const id of ids) await client.send(new ReleaseAddressCommand({ AllocationId: id }));
}

/** The VPC dashboard's counts. A count that fails shows as null. */
export async function vpcCounts(t: Target) {
  const count = (p: Promise<{ length: number }>) => p.then((x) => x.length).catch(() => null);
  const client = await ec2(t);
  const [vpcs, subnets, tables, igws, nats, eips, groups] = await Promise.all([
    count(listVpcs(t)),
    count(client.send(new DescribeSubnetsCommand({})).then((r) => r.Subnets ?? [])),
    count(routeTables(client)),
    count(listInternetGateways(t)),
    count(listNatGateways(t).then((n) => n.filter((x) => x.state !== "deleted"))),
    count(listAddresses(t)),
    count(client.send(new DescribeSecurityGroupsCommand({})).then((r) => r.SecurityGroups ?? [])),
  ]);
  return { vpcs, subnets, routeTables: tables, internetGateways: igws, natGateways: nats, elasticIps: eips, securityGroups: groups };
}
