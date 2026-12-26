import "server-only";
import {
  defaultLaunchForm,
  imageDescriptionError,
  imageNameError,
  keyPairNameError,
  launchError,
  peerOf,
  publicKeyError,
  rulesError,
  sgDescriptionError,
  sgNameError,
  tagsError,
  userDataError,
  volumeSizeError,
  type Direction,
  type LaunchForm,
  type SgRule,
  type SshSource,
  type TagPair,
} from "@/lib/ec2";
import { HttpError } from "@/server/http";
import { obj } from "@/server/routes/sqs";

export { obj };
const bad = (message: string) => new HttpError(400, "ValidationException", message);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown, fallback = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const check = <T>(value: T, problem: string | null): T => {
  if (problem) throw bad(problem);
  return value;
};

function idParam(request: Request, prefix: string, what: string): string {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!new RegExp(`^${prefix}-[0-9a-f]{1,32}$`).test(id)) throw bad(`Choose ${what}.`);
  return id;
}

export const instanceIdParam = (r: Request) => idParam(r, "i", "an instance");
export const imageIdParam = (r: Request) => idParam(r, "ami", "an AMI");
export const groupIdParam = (r: Request) => idParam(r, "sg", "a security group");

export function idsParam(v: unknown, prefix: string): string[] {
  const ids = strs(v);
  if (!ids.length || ids.some((id) => !new RegExp(`^${prefix}-[0-9a-f]{1,32}$`).test(id))) throw bad("Choose at least one resource.");
  return ids;
}

export function tagsParam(v: unknown): TagPair[] {
  const tags = Array.isArray(v) ? v.map((x) => ({ key: str(obj(x).key), value: str(obj(x).value) })) : [];
  return check(tags, tagsError(tags));
}

export function directionParam(v: unknown): Direction {
  if (v !== "inbound" && v !== "outbound") throw bad("Choose inbound or outbound rules.");
  return v;
}

export function rulesParam(v: unknown, direction: Direction): SgRule[] {
  const rules: SgRule[] = (Array.isArray(v) ? v : []).map((x) => {
    const r = obj(x);
    const peer = peerOf(str(obj(r.peer).value)) ?? { kind: "cidr4" as const, value: str(obj(r.peer).value) };
    return { id: str(r.id), protocol: str(r.protocol) || "-1", from: num(r.from, -1), to: num(r.to, -1), peer, description: str(r.description) };
  });
  return check(rules, rulesError(rules, direction));
}

export const sgNameParam = (v: unknown) => check(str(v), sgNameError(str(v)));
export const sgDescriptionParam = (v: unknown) => check(str(v), sgDescriptionError(str(v)));
export const keyNameParam = (v: unknown) => check(str(v), keyPairNameError(str(v)));
export const publicKeyParam = (v: unknown) => check(str(v), publicKeyError(str(v)));
export const imageNameParam = (v: unknown) => check(str(v), imageNameError(str(v)));
export const imageDescriptionParam = (v: unknown) => check(str(v), imageDescriptionError(str(v)));
export const userDataParam = (v: unknown) => check(str(v), userDataError(str(v)));

export function instanceTypeParam(v: unknown): string {
  const t = str(v);
  if (!/^[a-z0-9-]+\.[a-z0-9-]+$/.test(t)) throw bad("Choose an instance type.");
  return t;
}

export function volumesParam(v: unknown) {
  return (Array.isArray(v) ? v : []).map((x) => {
    const r = obj(x);
    const size = num(r.size);
    check(size, volumeSizeError(size, "gp3", num(r.min)));
    return { device: str(r.device), size, deleteOnTermination: r.deleteOnTermination !== false };
  });
}

export function launchParam(v: unknown): LaunchForm {
  const x = obj(v);
  const d = defaultLaunchForm(1);
  const g = obj(x.newGroup);
  const sshSource: SshSource = g.sshSource === "custom" || g.sshSource === "myip" ? g.sshSource : "anywhere";
  const f: LaunchForm = {
    name: str(x.name),
    tags: Array.isArray(x.tags) ? x.tags.map((t) => ({ key: str(obj(t).key), value: str(obj(t).value) })) : [],
    imageId: str(x.imageId),
    instanceType: str(x.instanceType),
    keyName: str(x.keyName),
    vpcId: str(x.vpcId),
    subnetId: str(x.subnetId),
    autoAssignPublicIp: x.autoAssignPublicIp !== false,
    firewall: x.firewall === "existing" ? "existing" : "create",
    newGroup: {
      name: str(g.name),
      description: str(g.description),
      allowSsh: g.allowSsh === true,
      sshSource,
      sshCidr: str(g.sshCidr),
      allowHttps: g.allowHttps === true,
      allowHttp: g.allowHttp === true,
    },
    securityGroupIds: strs(x.securityGroupIds),
    rootDevice: str(x.rootDevice),
    volumeSize: num(x.volumeSize, d.volumeSize),
    volumeType: str(x.volumeType) || d.volumeType,
    snapshotSize: num(x.snapshotSize, 1),
    iamProfile: str(x.iamProfile),
    shutdownBehavior: x.shutdownBehavior === "terminate" ? "terminate" : "stop",
    terminationProtection: x.terminationProtection === true,
    stopProtection: x.stopProtection === true,
    monitoring: x.monitoring === true,
    metadataAccessible: x.metadataAccessible !== false,
    metadataVersion: x.metadataVersion === "optional" ? "optional" : "required",
    hopLimit: num(x.hopLimit, d.hopLimit),
    tagsInMetadata: x.tagsInMetadata === true,
    userData: str(x.userData),
    count: num(x.count, 1),
  };
  return check(f, launchError(f));
}
