/** VPC (VPCs, subnets, route tables, gateways, Elastic IPs): shapes and checks shared by the pages and the server routes. */

import { tagsError, type TagPair } from "@/lib/ec2";

export { tagsError };
export type { TagPair };

// ---------- Shapes ----------

export interface Vpc {
  id: string;
  name: string;
  state: string;
  cidr: string;
  cidrs: string[];
  isDefault: boolean;
  tenancy: string;
  dhcpOptionsId?: string;
  ownerId: string;
  mainRouteTableId?: string;
  mainNetworkAclId?: string;
  tags: TagPair[];
}

export interface VpcDetails extends Vpc {
  dnsHostnames: boolean;
  dnsSupport: boolean;
}

export interface Subnet {
  id: string;
  name: string;
  state: string;
  vpcId: string;
  cidr: string;
  az: string;
  azId?: string;
  availableIps: number;
  isDefault: boolean;
  mapPublicIp: boolean;
  arn?: string;
  ownerId: string;
  /** The route table the subnet uses: its explicit association, or the VPC's main table. */
  routeTableId?: string;
  networkAclId?: string;
  tags: TagPair[];
}

export type TargetKind = "local" | "igw" | "nat" | "instance" | "eni" | "pcx" | "vpce" | "other";

export interface Route {
  destination: string;
  target: string;
  kind: TargetKind;
  state: string;
  origin: string;
}

export interface RouteTable {
  id: string;
  name: string;
  vpcId: string;
  main: boolean;
  ownerId: string;
  routes: Route[];
  /** Explicit subnet associations. */
  subnets: { subnetId: string; associationId: string }[];
  mainAssociationId?: string;
  tags: TagPair[];
}

export interface InternetGateway {
  id: string;
  name: string;
  state: "attached" | "detached" | string;
  vpcId?: string;
  ownerId: string;
  tags: TagPair[];
}

export interface NatGateway {
  id: string;
  name: string;
  connectivity: string;
  state: string;
  stateMessage?: string;
  publicIp?: string;
  privateIp?: string;
  allocationId?: string;
  networkInterfaceId?: string;
  vpcId: string;
  subnetId: string;
  createdAt?: string;
  tags: TagPair[];
}

export interface ElasticIp {
  allocationId: string;
  publicIp: string;
  name: string;
  associationId?: string;
  instanceId?: string;
  networkInterfaceId?: string;
  privateIp?: string;
  networkBorderGroup?: string;
  tags: TagPair[];
}

export const nameOf = (tags: TagPair[]) => tags.find((t) => t.key === "Name")?.value ?? "";

/** The resource ID prefixes "Manage tags" accepts. */
export const TAGGABLE = /^(i|ami|sg|key|vol|snap|vpc|subnet|rtb|igw|nat|eipalloc)-[0-9a-f]{1,32}$/;

// ---------- CIDR arithmetic (IPv4) ----------

export interface Cidr {
  base: number;
  prefix: number;
}

/** "10.0.0.0/16" → { base, prefix }, or null. The base must be the network address. */
export function parseCidr(v: string): Cidr | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(v.trim());
  if (!m) return null;
  const octets = m.slice(1, 5).map(Number);
  const prefix = Number(m[5]);
  if (octets.some((o) => o > 255) || prefix > 32) return null;
  const ip = ((octets[0] << 24) >>> 0) + (octets[1] << 16) + (octets[2] << 8) + octets[3];
  return { base: ip, prefix };
}

const size = (c: Cidr) => 2 ** (32 - c.prefix);
const networkOf = (c: Cidr) => c.base - (c.base % size(c));
export const isNetworkAddress = (c: Cidr) => networkOf(c) === c.base;

export function formatCidr(c: Cidr): string {
  const b = c.base;
  return `${b >>> 24}.${(b >>> 16) & 255}.${(b >>> 8) & 255}.${b & 255}/${c.prefix}`;
}

export const contains = (outer: Cidr, inner: Cidr) => inner.prefix >= outer.prefix && inner.base >= outer.base && inner.base + size(inner) <= outer.base + size(outer);
export const overlaps = (a: Cidr, b: Cidr) => a.base < b.base + size(b) && b.base < a.base + size(a);

/** Addresses a subnet can give out: AWS reserves five in every subnet. */
export const usableAddresses = (prefix: number) => Math.max(2 ** (32 - prefix) - 5, 0);

/** VPC IPv4 blocks are /16 to /28, in a private (RFC 1918) or public range. */
export function vpcCidrError(v: string): string | null {
  const c = parseCidr(v);
  if (!c) return "Enter an IPv4 CIDR block, such as 10.0.0.0/16.";
  if (c.prefix < 16 || c.prefix > 28) return "The CIDR block must be between /16 and /28.";
  if (!isNetworkAddress(c)) return `${v} isn't a network address. Use ${formatCidr({ base: networkOf(c), prefix: c.prefix })}.`;
  return null;
}

/** A subnet block must be /16 to /28, inside the VPC's block, and not overlap another subnet. */
export function subnetCidrError(v: string, vpcCidrs: string[], taken: string[]): string | null {
  const c = parseCidr(v);
  if (!c) return "Enter an IPv4 CIDR block, such as 10.0.1.0/24.";
  if (c.prefix < 16 || c.prefix > 28) return "The subnet CIDR block must be between /16 and /28.";
  if (!isNetworkAddress(c)) return `${v} isn't a network address. Use ${formatCidr({ base: networkOf(c), prefix: c.prefix })}.`;
  const vpcs = vpcCidrs.map(parseCidr).filter((x): x is Cidr => Boolean(x));
  if (!vpcs.some((p) => contains(p, c))) return `${v} isn't within the VPC's CIDR block (${vpcCidrs.join(", ")}).`;
  const clash = taken.find((t) => {
    const o = parseCidr(t);
    return o && overlaps(o, c);
  });
  if (clash) return `${v} overlaps with ${clash}.`;
  return null;
}

/** The first free block of `prefix` bits in `parent`, avoiding `taken`; null if none fits. */
export function nextFreeBlock(parent: string, prefix: number, taken: string[]): string | null {
  const p = parseCidr(parent);
  if (!p || prefix < p.prefix) return null;
  const used = taken.map(parseCidr).filter((x): x is Cidr => Boolean(x));
  const step = 2 ** (32 - prefix);
  for (let base = p.base; base + step <= p.base + size(p); base += step) {
    const c = { base, prefix };
    if (!used.some((u) => overlaps(u, c))) return formatCidr(c);
  }
  return null;
}

// ---------- Create VPC ----------

export interface VpcForm {
  mode: "vpc-only" | "vpc-and-more";
  /** VPC only: the Name tag. VPC and more: the project name used to generate Name tags. */
  name: string;
  autoNames: boolean;
  cidr: string;
  tenancy: "default" | "dedicated";
  azCount: number;
  /** Chosen AZs ("Customize AZs"); empty: the first `azCount` of the Region. */
  azs: string[];
  publicSubnets: number;
  privateSubnets: number;
  /** Customized subnet blocks, in plan order; empty: computed. */
  subnetCidrs: string[];
  natGateways: "none" | "1az" | "per-az";
  s3Endpoint: boolean;
  dnsHostnames: boolean;
  dnsSupport: boolean;
  tags: TagPair[];
}

export const defaultVpcForm = (): VpcForm => ({
  mode: "vpc-and-more",
  name: "project",
  autoNames: true,
  cidr: "10.0.0.0/16",
  tenancy: "default",
  azCount: 2,
  azs: [],
  publicSubnets: 2,
  privateSubnets: 2,
  subnetCidrs: [],
  natGateways: "none",
  s3Endpoint: true,
  dnsHostnames: true,
  dnsSupport: true,
  tags: [],
});

export interface PlannedSubnet {
  kind: "public" | "private";
  /** 1-based, per kind and AZ: public1, public2... */
  index: number;
  az: string;
  cidr: string;
  name: string;
}

export interface VpcPlan {
  vpcName: string;
  azs: string[];
  subnets: PlannedSubnet[];
  igwName?: string;
  publicRouteTable?: string;
  /** One private route table per private subnet. */
  privateRouteTables: { name: string; subnetIndex: number }[];
  natGateways: { name: string; az: string; eipName: string }[];
  endpointName?: string;
}

/**
 * The resources "VPC and more" creates, named like the console: project-vpc,
 * project-subnet-public1-us-east-1a, project-rtb-public, project-rtb-private1-us-east-1a,
 * project-igw, project-nat-public1-us-east-1a, project-eip-us-east-1a, project-vpce-s3.
 * Subnet blocks: public subnets from the start of the VPC block, private subnets from its middle.
 */
export function planVpc(f: VpcForm, regionAzs: string[]): VpcPlan {
  const p = f.autoNames ? f.name || "project" : "";
  const n = (suffix: string) => (p ? `${p}-${suffix}` : "");
  const azs = (f.azs.length ? f.azs : regionAzs).slice(0, f.azCount);
  const vpc = parseCidr(f.cidr);
  const subnetPrefix = vpc ? Math.min(vpc.prefix + 4, 28) : 20;
  const half = vpc ? { base: vpc.base + size(vpc) / 2, prefix: vpc.prefix + 1 } : null;
  const subnets: PlannedSubnet[] = [];
  const taken: string[] = [];
  const add = (kind: "public" | "private", count: number) => {
    for (let i = 0; i < count; i++) {
      const az = azs[i % azs.length] ?? "";
      const index = i + 1;
      const order = subnets.length;
      const parent = kind === "public" || !half ? f.cidr : formatCidr(half);
      const cidr = f.subnetCidrs[order] || nextFreeBlock(parent, subnetPrefix, taken) || nextFreeBlock(f.cidr, subnetPrefix, taken) || "";
      taken.push(cidr);
      subnets.push({ kind, index, az, cidr, name: n(`subnet-${kind}${index}-${az}`) });
    }
  };
  add("public", f.publicSubnets);
  add("private", f.privateSubnets);
  const nats = f.publicSubnets === 0 || f.natGateways === "none" ? [] : f.natGateways === "1az" ? azs.slice(0, 1) : azs.slice(0, Math.min(azs.length, f.publicSubnets));
  return {
    vpcName: f.autoNames ? n("vpc") : "",
    azs,
    subnets,
    igwName: f.publicSubnets > 0 ? n("igw") : undefined,
    publicRouteTable: f.publicSubnets > 0 ? n("rtb-public") : undefined,
    privateRouteTables: subnets.flatMap((s, i) => (s.kind === "private" ? [{ name: n(`rtb-private${s.index}-${s.az}`), subnetIndex: i }] : [])),
    natGateways: nats.map((az, i) => ({ name: n(`nat-public${i + 1}-${az}`), az, eipName: n(`eip-${az}`) })),
    endpointName: f.s3Endpoint && (f.privateSubnets > 0 || f.publicSubnets > 0) ? n("vpce-s3") : undefined,
  };
}

export const AZ_COUNTS = [1, 2, 3];
export const PUBLIC_COUNTS = (azs: number) => [0, azs];
export const PRIVATE_COUNTS = (azs: number) => [0, azs, azs * 2];

export function vpcFormError(f: VpcForm, regionAzs: string[]): string | null {
  if (f.mode === "vpc-only" && f.name.length > 256) return "The name can have up to 256 characters.";
  if (f.mode === "vpc-and-more" && f.autoNames && !f.name.trim()) return "Enter a name to generate Name tags from, or clear Auto-generate.";
  const cidr = vpcCidrError(f.cidr);
  if (cidr) return cidr;
  const tags = tagsError(f.tags);
  if (tags) return tags;
  if (f.mode === "vpc-only") return null;
  if (f.azs.length && f.azs.length < f.azCount) return `Choose ${f.azCount} Availability Zones.`;
  if (new Set(f.azs).size !== f.azs.length) return "Choose a different Availability Zone for each.";
  const plan = planVpc(f, regionAzs);
  const taken: string[] = [];
  for (const s of plan.subnets) {
    const e = subnetCidrError(s.cidr, [f.cidr], taken);
    if (e) return `${s.kind === "public" ? "Public" : "Private"} subnet ${s.index} (${s.az}): ${e}`;
    taken.push(s.cidr);
  }
  if (f.natGateways !== "none" && f.publicSubnets === 0) return "NAT gateways need a public subnet.";
  return null;
}

// ---------- Routes ----------

export const TARGET_KINDS: { value: TargetKind; label: string; prefix: string }[] = [
  { value: "igw", label: "Internet Gateway", prefix: "igw-" },
  { value: "nat", label: "NAT Gateway", prefix: "nat-" },
  { value: "instance", label: "Instance", prefix: "i-" },
  { value: "eni", label: "Network Interface", prefix: "eni-" },
  { value: "pcx", label: "Peering Connection", prefix: "pcx-" },
];

export function targetKindOf(target: string): TargetKind {
  if (target === "local") return "local";
  if (target.startsWith("igw-")) return "igw";
  if (target.startsWith("nat-")) return "nat";
  if (target.startsWith("i-")) return "instance";
  if (target.startsWith("eni-")) return "eni";
  if (target.startsWith("pcx-")) return "pcx";
  if (target.startsWith("vpce-")) return "vpce";
  return "other";
}

/** Destinations are IPv4 CIDR blocks here (prefix lists and IPv6 aren't offered). */
export function routesError(routes: { destination: string; target: string }[]): string | null {
  for (const r of routes) {
    if (!parseCidr(r.destination)) return `Enter a destination CIDR block for every route, such as 0.0.0.0/0. "${r.destination}" isn't one.`;
    if (!r.target) return `Choose a target for ${r.destination}.`;
  }
  const dests = routes.map((r) => formatCidr(parseCidr(r.destination)!));
  const dup = dests.find((d, i) => dests.indexOf(d) !== i);
  if (dup) return `There's more than one route to ${dup}. Each destination can have one route.`;
  return null;
}
