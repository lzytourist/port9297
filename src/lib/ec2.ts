/** EC2 (instances, AMIs, security groups, key pairs): shapes and checks shared by the pages and the server routes. */

import { s3TagsError, type TagPair } from "@/lib/s3";

export type { TagPair };
export const MAX_TAGS = 50;
export const tagsError = (tags: TagPair[]) => s3TagsError(tags, MAX_TAGS);

// ---------- Shapes ----------

export type InstanceState = "pending" | "running" | "stopping" | "stopped" | "shutting-down" | "terminated";

export interface SecurityGroupRef {
  id: string;
  name: string;
}

export interface InstanceSummary {
  id: string;
  name: string;
  state: InstanceState;
  type: string;
  az: string;
  publicIp?: string;
  publicDns?: string;
  privateIp?: string;
  privateDns?: string;
  keyName?: string;
  launchTime?: string;
  imageId: string;
  platformDetails: string;
  architecture: string;
  monitoring: string;
  securityGroups: SecurityGroupRef[];
  vpcId?: string;
  subnetId?: string;
  rootDeviceType: string;
  transitionReason?: string;
  tags: TagPair[];
  /** "ok", "initializing", "impaired"..., from DescribeInstanceStatus. */
  systemStatus?: string;
  instanceStatus?: string;
}

export interface BlockDevice {
  device: string;
  volumeId: string;
  status: string;
  attachTime?: string;
  deleteOnTermination: boolean;
  size?: number;
  volumeType?: string;
  iops?: number;
  encrypted?: boolean;
  kmsKeyId?: string;
}

export interface NetworkInterface {
  id: string;
  description: string;
  privateIp?: string;
  publicIp?: string;
  subnetId?: string;
  vpcId?: string;
  mac?: string;
  securityGroups: SecurityGroupRef[];
  deleteOnTermination: boolean;
}

export interface InstanceDetails extends InstanceSummary {
  arn: string;
  ownerId: string;
  imageName?: string;
  rootDeviceName?: string;
  hypervisor?: string;
  virtualization?: string;
  ebsOptimized: boolean;
  tenancy?: string;
  stateReason?: string;
  iamProfileArn?: string;
  terminationProtection: boolean;
  stopProtection: boolean;
  shutdownBehavior: "stop" | "terminate";
  /** The user data, decoded. */
  userData: string;
  metadata: { endpoint: string; tokens: string; hopLimit: number; tags: string };
  blockDevices: BlockDevice[];
  networkInterfaces: NetworkInterface[];
}

export interface KeyPair {
  id: string;
  name: string;
  type: string;
  fingerprint: string;
  createdAt?: string;
  tags: TagPair[];
}

export type Direction = "inbound" | "outbound";

/** A rule's source (inbound) or destination (outbound). */
export type Peer = { kind: "cidr4" | "cidr6" | "sg" | "prefix"; value: string };

export interface SgRule {
  /** The security group rule ID; empty for a rule not yet saved. */
  id: string;
  protocol: string;
  from: number;
  to: number;
  peer: Peer;
  description: string;
}

export interface SecurityGroup {
  id: string;
  name: string;
  description: string;
  vpcId?: string;
  ownerId: string;
  arn?: string;
  inbound: SgRule[];
  outbound: SgRule[];
  tags: TagPair[];
}

export interface Image {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  ownerAlias?: string;
  location?: string;
  state: string;
  createdAt?: string;
  architecture: string;
  platformDetails: string;
  rootDeviceType: string;
  rootDeviceName?: string;
  virtualization: string;
  bootMode?: string;
  public: boolean;
  blockDevices: { device: string; snapshotId?: string; size?: number; volumeType?: string; deleteOnTermination?: boolean; encrypted?: boolean }[];
  tags: TagPair[];
}

export interface InstanceType {
  type: string;
  vcpus: number;
  memoryMiB: number;
  architectures: string[];
  freeTier: boolean;
  currentGeneration: boolean;
  network?: string;
}

export interface Subnet {
  id: string;
  vpcId: string;
  az: string;
  cidr: string;
  isDefault: boolean;
  mapPublicIp: boolean;
  name: string;
}

export interface Vpc {
  id: string;
  cidr: string;
  isDefault: boolean;
  name: string;
}

// ---------- Labels ----------

export const nameOf = (tags: TagPair[]) => tags.find((t) => t.key === "Name")?.value ?? "";

export const STATE_LABELS: Record<InstanceState, { label: string; type: "success" | "stopped" | "pending" | "in-progress" | "error" }> = {
  pending: { label: "Pending", type: "pending" },
  running: { label: "Running", type: "success" },
  stopping: { label: "Stopping", type: "in-progress" },
  stopped: { label: "Stopped", type: "stopped" },
  "shutting-down": { label: "Shutting-down", type: "in-progress" },
  terminated: { label: "Terminated", type: "stopped" },
};

export const isTransitioning = (s: InstanceState) => s === "pending" || s === "stopping" || s === "shutting-down";

/** The Status check column: "2/2 checks passed" once both checks pass. */
export function statusCheckLabel(i: Pick<InstanceSummary, "state" | "systemStatus" | "instanceStatus">): { label: string; type: "success" | "pending" | "error" } | null {
  if (i.state !== "running") return null;
  const checks = [i.systemStatus, i.instanceStatus];
  if (checks.every((c) => c === "ok")) return { label: "2/2 checks passed", type: "success" };
  if (checks.some((c) => c === "impaired")) return { label: `${checks.filter((c) => c === "ok").length}/2 checks passed`, type: "error" };
  return { label: "Initializing", type: "pending" };
}

export const memoryLabel = (mib: number) => (mib < 1024 ? `${mib} MiB` : `${Math.round((mib / 1024) * 100) / 100} GiB`);
export const archLabel = (a: string) => (a === "arm64" ? "64-bit (Arm)" : a === "x86_64" ? "64-bit (x86)" : a === "i386" ? "32-bit (x86)" : a);

/** The image's family as the Quick Start shows it: "Amazon Linux 2023 AMI". */
export function imageTitle(i: Pick<Image, "name" | "description">): string {
  const n = i.name;
  const kernel = /kernel-(\d+\.\d+)/.exec(n)?.[1];
  const minimal = n.includes("minimal") ? " minimal" : "";
  if (n.startsWith("al2027-preview")) return `Amazon Linux 2027 preview${minimal} AMI${kernel ? ` (kernel-${kernel})` : ""}`;
  if (n.startsWith("al2023")) return `Amazon Linux 2023${minimal} AMI${kernel ? ` (kernel-${kernel})` : ""}`;
  if (n.startsWith("amzn2")) return `Amazon Linux 2${minimal} AMI${kernel ? ` (kernel-${kernel})` : ""}`;
  if (n.startsWith("amzn-ami")) return `Amazon Linux AMI 2018.03${minimal}`;
  return i.description || n;
}

/**
 * The AMI the launch wizard starts with: the newest Amazon Linux 2023 image (not minimal) for x86,
 * like the console's Quick Start default. Falls back to the first image.
 */
export function defaultImage<T extends Pick<Image, "name" | "architecture" | "createdAt">>(images: T[]): T | undefined {
  const al = images
    .filter((i) => i.name.startsWith("al2023-ami-2023") && i.architecture === "x86_64")
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
  return al[0] ?? images[0];
}

/** The SSH user name the Connect page shows. The emulator only has Amazon Linux AMIs, which use ec2-user. */
export const SSH_USER = "ec2-user";

// ---------- Security group rule types ----------

export interface RuleType {
  id: string;
  label: string;
  protocol: string;
  /** Fixed port range; absent when the user enters one. */
  ports?: [number, number];
}

/** The Type list of the rule editor, in the console's order. */
export const RULE_TYPES: RuleType[] = [
  { id: "custom-tcp", label: "Custom TCP", protocol: "tcp" },
  { id: "custom-udp", label: "Custom UDP", protocol: "udp" },
  { id: "custom-icmp", label: "Custom ICMP - IPv4", protocol: "icmp" },
  { id: "all-tcp", label: "All TCP", protocol: "tcp", ports: [0, 65535] },
  { id: "all-udp", label: "All UDP", protocol: "udp", ports: [0, 65535] },
  { id: "all-icmp", label: "All ICMP - IPv4", protocol: "icmp", ports: [-1, -1] },
  { id: "all-icmpv6", label: "All ICMP - IPv6", protocol: "icmpv6", ports: [-1, -1] },
  { id: "all", label: "All traffic", protocol: "-1", ports: [-1, -1] },
  { id: "ssh", label: "SSH", protocol: "tcp", ports: [22, 22] },
  { id: "smtp", label: "SMTP", protocol: "tcp", ports: [25, 25] },
  { id: "dns-udp", label: "DNS (UDP)", protocol: "udp", ports: [53, 53] },
  { id: "dns-tcp", label: "DNS (TCP)", protocol: "tcp", ports: [53, 53] },
  { id: "http", label: "HTTP", protocol: "tcp", ports: [80, 80] },
  { id: "pop3", label: "POP3", protocol: "tcp", ports: [110, 110] },
  { id: "imap", label: "IMAP", protocol: "tcp", ports: [143, 143] },
  { id: "ldap", label: "LDAP", protocol: "tcp", ports: [389, 389] },
  { id: "https", label: "HTTPS", protocol: "tcp", ports: [443, 443] },
  { id: "smb", label: "SMB", protocol: "tcp", ports: [445, 445] },
  { id: "smtps", label: "SMTPS", protocol: "tcp", ports: [465, 465] },
  { id: "imaps", label: "IMAPS", protocol: "tcp", ports: [993, 993] },
  { id: "pop3s", label: "POP3S", protocol: "tcp", ports: [995, 995] },
  { id: "mssql", label: "MSSQL", protocol: "tcp", ports: [1433, 1433] },
  { id: "nfs", label: "NFS", protocol: "tcp", ports: [2049, 2049] },
  { id: "mysql", label: "MYSQL/Aurora", protocol: "tcp", ports: [3306, 3306] },
  { id: "rdp", label: "RDP", protocol: "tcp", ports: [3389, 3389] },
  { id: "redshift", label: "Redshift", protocol: "tcp", ports: [5439, 5439] },
  { id: "postgresql", label: "PostgreSQL", protocol: "tcp", ports: [5432, 5432] },
  { id: "oracle", label: "Oracle-RDS", protocol: "tcp", ports: [1521, 1521] },
];

/** The Type a saved rule shows as: a named type when its protocol and ports match one. */
export function ruleTypeOf(r: Pick<SgRule, "protocol" | "from" | "to">): RuleType {
  const named = RULE_TYPES.find((t) => t.ports && t.protocol === r.protocol && t.ports[0] === r.from && t.ports[1] === r.to && !t.id.startsWith("all-") && t.id !== "all");
  if (named) return named;
  const all = RULE_TYPES.find((t) => t.ports && t.protocol === r.protocol && t.ports[0] === r.from && t.ports[1] === r.to);
  if (all) return all;
  return RULE_TYPES.find((t) => !t.ports && t.protocol === r.protocol) ?? { id: "custom", label: "Custom protocol", protocol: r.protocol };
}

export const protocolLabel = (p: string) => (p === "-1" ? "All" : p === "icmpv6" ? "IPv6 ICMP" : p.toUpperCase());

export function portLabel(r: Pick<SgRule, "protocol" | "from" | "to">): string {
  if (r.protocol === "-1" || r.from === -1) return "All";
  if (r.protocol === "icmp") return String(r.from);
  return r.from === r.to ? String(r.from) : `${r.from} - ${r.to}`;
}

export const peerLabel = (p: Peer) => p.value;

/** An unsaved rule of the given type, open to the given peer. */
export function newRule(typeId = "custom-tcp", peer: Peer = { kind: "cidr4", value: "" }): SgRule {
  const t = RULE_TYPES.find((x) => x.id === typeId) ?? RULE_TYPES[0];
  return { id: "", protocol: t.protocol, from: t.ports?.[0] ?? 0, to: t.ports?.[1] ?? 0, peer, description: "" };
}

/** The default outbound rule of a new security group: all traffic to 0.0.0.0/0. */
export const DEFAULT_OUTBOUND: SgRule = { id: "", protocol: "-1", from: -1, to: -1, peer: { kind: "cidr4", value: "0.0.0.0/0" }, description: "" };

// ---------- Checks ----------

const ASCII = /^[\x20-\x7e]*$/;

export function nameTagError(name: string): string | null {
  if (name.length > 256) return "The name can have up to 256 characters.";
  return null;
}

export function keyPairNameError(name: string): string | null {
  if (!name) return "Enter a name for the key pair.";
  if (name.length > 255) return "The name can have up to 255 characters.";
  if (!ASCII.test(name)) return "The name can include only ASCII characters.";
  if (name !== name.trim()) return "The name can't have leading or trailing spaces.";
  return null;
}

/** OpenSSH, SSH2 (RFC 4716) or Base64 DER public keys. DSA keys aren't accepted. */
export function publicKeyError(key: string): string | null {
  const k = key.trim();
  if (!k) return "Enter the public key contents, or choose a file.";
  if (k.length > 16384) return "The public key is too long.";
  if (/^ssh-dss\b/.test(k)) return "DSA keys aren't supported. Use an RSA or ED25519 key.";
  if (/^-----BEGIN .*PRIVATE KEY-----/.test(k)) return "This is a private key. Enter the public key.";
  if (/^(ssh-rsa|ssh-ed25519) [A-Za-z0-9+/=]+/.test(k)) return null;
  if (/^---- BEGIN SSH2 PUBLIC KEY ----/.test(k)) return null;
  if (/^[A-Za-z0-9+/=\s]+$/.test(k)) return null;
  return "Enter an OpenSSH, SSH2 or Base64-encoded DER public key.";
}

const SG_CHARS = /^[a-zA-Z0-9 ._\-:/()#,@[\]+=&;{}!$*]*$/;

export function sgNameError(name: string): string | null {
  if (!name) return "Enter a name for the security group.";
  if (name.length > 255) return "The name can have up to 255 characters.";
  if (!SG_CHARS.test(name)) return "Valid characters: a-z, A-Z, 0-9, spaces, and ._-:/()#,@[]+=&;{}!$*";
  if (name.toLowerCase().startsWith("sg-")) return "The name can't start with sg-.";
  return null;
}

export function sgDescriptionError(d: string): string | null {
  if (!d) return "Enter a description for the security group.";
  if (d.length > 255) return "The description can have up to 255 characters.";
  if (!SG_CHARS.test(d)) return "Valid characters: a-z, A-Z, 0-9, spaces, and ._-:/()#,@[]+=&;{}!$*";
  return null;
}

const IPV4_CIDR = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}\/(3[0-2]|[12]?\d)$/;
const IPV6_CIDR = /^[0-9a-fA-F:]+\/(12[0-8]|1[01]\d|[1-9]?\d)$/;

export const isIpv4Cidr = (v: string) => IPV4_CIDR.test(v);
export const isIpv6Cidr = (v: string) => IPV6_CIDR.test(v) && v.includes(":");

/** The peer a typed value stands for: a CIDR block, a security group or a prefix list. */
export function peerOf(value: string): Peer | null {
  const v = value.trim();
  if (isIpv4Cidr(v)) return { kind: "cidr4", value: v };
  if (isIpv6Cidr(v)) return { kind: "cidr6", value: v };
  if (/^sg-[0-9a-f]+$/.test(v)) return { kind: "sg", value: v };
  if (/^pl-[0-9a-f]+$/.test(v)) return { kind: "prefix", value: v };
  return null;
}

export function ruleError(r: SgRule, direction: Direction): string | null {
  const where = direction === "inbound" ? "source" : "destination";
  if (!r.peer.value) return `Enter a ${where} for every rule: a CIDR block, a security group or a prefix list.`;
  if (!peerOf(r.peer.value)) return `${r.peer.value} isn't a valid ${where}. Enter a CIDR block (such as 10.0.0.0/16), a security group ID or a prefix list ID.`;
  if (r.protocol === "tcp" || r.protocol === "udp") {
    if (!Number.isInteger(r.from) || !Number.isInteger(r.to) || r.from < 0 || r.to > 65535 || r.from > r.to) return "Enter a port, or a range such as 8000-8080, between 0 and 65535.";
  }
  if (r.protocol === "icmp" && (r.from < -1 || r.from > 255)) return "Enter an ICMP type between 0 and 255.";
  if (r.description.length > 255) return "A rule description can have up to 255 characters.";
  if (!SG_CHARS.test(r.description)) return "Rule descriptions can include a-z, A-Z, 0-9, spaces, and ._-:/()#,@[]+=&;{}!$*";
  return null;
}

/** "22", "8000-8080" or "8000 - 8080" as a port range. */
export function parsePorts(v: string): [number, number] | null {
  const m = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(v);
  if (!m) return null;
  const from = Number(m[1]);
  return [from, m[2] ? Number(m[2]) : from];
}

export const rulesError = (rules: SgRule[], direction: Direction) => {
  for (const r of rules) {
    const e = ruleError(r, direction);
    if (e) return e;
  }
  const keys = rules.map((r) => `${r.protocol}|${r.from}|${r.to}|${r.peer.value}`);
  if (new Set(keys).size !== keys.length) return "Two rules are the same. Remove the duplicate.";
  return null;
};

/** AMI names: 3-128 characters of letters, numbers, ( ) [ ] space . / - ' @ _ */
export function imageNameError(name: string): string | null {
  if (!name) return "Enter a name for the image.";
  if (name.length < 3 || name.length > 128) return "The image name must be 3-128 characters long.";
  if (!/^[a-zA-Z0-9()[\] ./\-'@_]+$/.test(name)) return "Valid characters: letters, numbers, ( ) [ ] space . / - ' @ _";
  return null;
}

export const imageDescriptionError = (d: string) => (d.length > 255 ? "The description can have up to 255 characters." : null);

/** User data is limited to 16 KB before Base64 encoding. */
export const userDataError = (u: string) => (new TextEncoder().encode(u).length > 16384 ? "User data is limited to 16 KB." : null);

export const VOLUME_TYPES = [
  { value: "gp3", label: "General purpose SSD (gp3)", min: 1, max: 16384 },
  { value: "gp2", label: "General purpose SSD (gp2)", min: 1, max: 16384 },
  { value: "io1", label: "Provisioned IOPS SSD (io1)", min: 4, max: 16384 },
  { value: "io2", label: "Provisioned IOPS SSD (io2)", min: 4, max: 65536 },
  { value: "st1", label: "Throughput optimized HDD (st1)", min: 125, max: 16384 },
  { value: "sc1", label: "Cold HDD (sc1)", min: 125, max: 16384 },
  { value: "standard", label: "Magnetic (standard)", min: 1, max: 1024 },
];

export function volumeSizeError(size: number, type: string, snapshotSize = 0): string | null {
  const t = VOLUME_TYPES.find((v) => v.value === type) ?? VOLUME_TYPES[0];
  if (!Number.isInteger(size)) return "Enter the size in whole GiB.";
  const min = Math.max(t.min, snapshotSize);
  if (size < min || size > t.max) return `Enter a size between ${min} and ${t.max} GiB for ${t.value}.`;
  return null;
}

// ---------- Launch an instance ----------

export type SshSource = "anywhere" | "custom" | "myip";
/** The address the emulator sees requests from: what "My IP" means here. */
export const MY_IP = "127.0.0.1/32";

export interface LaunchForm {
  name: string;
  tags: TagPair[];
  imageId: string;
  instanceType: string;
  /** Empty: Proceed without a key pair. */
  keyName: string;
  vpcId: string;
  /** Empty: No preference. */
  subnetId: string;
  autoAssignPublicIp: boolean;
  firewall: "create" | "existing";
  newGroup: { name: string; description: string; allowSsh: boolean; sshSource: SshSource; sshCidr: string; allowHttps: boolean; allowHttp: boolean };
  securityGroupIds: string[];
  /** The AMI's root device name, such as /dev/xvda. */
  rootDevice: string;
  volumeSize: number;
  volumeType: string;
  /** The AMI's root volume size: the smallest size allowed. */
  snapshotSize: number;
  iamProfile: string;
  shutdownBehavior: "stop" | "terminate";
  terminationProtection: boolean;
  stopProtection: boolean;
  monitoring: boolean;
  metadataAccessible: boolean;
  metadataVersion: "optional" | "required";
  hopLimit: number;
  tagsInMetadata: boolean;
  userData: string;
  count: number;
}

export function defaultLaunchForm(groupNumber: number, now = new Date()): LaunchForm {
  const sg = `launch-wizard-${groupNumber}`;
  return {
    name: "",
    tags: [],
    imageId: "",
    instanceType: "",
    keyName: "",
    vpcId: "",
    subnetId: "",
    autoAssignPublicIp: true,
    firewall: "create",
    newGroup: { name: sg, description: `${sg} created ${now.toISOString()}`, allowSsh: true, sshSource: "anywhere", sshCidr: "", allowHttps: false, allowHttp: false },
    securityGroupIds: [],
    rootDevice: "",
    volumeSize: 8,
    volumeType: "gp3",
    snapshotSize: 8,
    iamProfile: "",
    shutdownBehavior: "stop",
    terminationProtection: false,
    stopProtection: false,
    monitoring: false,
    metadataAccessible: true,
    metadataVersion: "required",
    hopLimit: 2,
    tagsInMetadata: false,
    userData: "",
    count: 1,
  };
}

/** The inbound rules the wizard's new security group gets from its checkboxes. */
export function wizardRules(g: LaunchForm["newGroup"]): SgRule[] {
  const rules: SgRule[] = [];
  if (g.allowSsh) {
    const cidr = g.sshSource === "anywhere" ? "0.0.0.0/0" : g.sshSource === "myip" ? MY_IP : g.sshCidr.trim();
    rules.push(newRule("ssh", { kind: "cidr4", value: cidr }));
  }
  if (g.allowHttps) rules.push(newRule("https", { kind: "cidr4", value: "0.0.0.0/0" }));
  if (g.allowHttp) rules.push(newRule("http", { kind: "cidr4", value: "0.0.0.0/0" }));
  return rules;
}

/** The first problem with a launch request, or null. */
export function launchError(f: LaunchForm): string | null {
  const name = nameTagError(f.name);
  if (name) return name;
  const tags = tagsError(f.tags);
  if (tags) return tags;
  if (f.name && f.tags.some((t) => t.key === "Name")) return "The Name tag is set by the Name field. Remove it from the additional tags.";
  if (!f.imageId) return "Choose an AMI.";
  if (!f.instanceType) return "Choose an instance type.";
  if (f.firewall === "create") {
    const n = sgNameError(f.newGroup.name) ?? sgDescriptionError(f.newGroup.description);
    if (n) return n;
    if (f.newGroup.allowSsh && f.newGroup.sshSource === "custom" && !isIpv4Cidr(f.newGroup.sshCidr.trim())) return "Enter the CIDR block to allow SSH traffic from, such as 203.0.113.0/24.";
  } else if (!f.securityGroupIds.length) return "Choose at least one security group.";
  const size = volumeSizeError(f.volumeSize, f.volumeType, f.snapshotSize);
  if (size) return size;
  if (!Number.isInteger(f.hopLimit) || f.hopLimit < 1 || f.hopLimit > 64) return "The metadata response hop limit must be between 1 and 64.";
  const ud = userDataError(f.userData);
  if (ud) return ud;
  if (!Number.isInteger(f.count) || f.count < 1) return "Enter the number of instances: 1 or more.";
  return null;
}
