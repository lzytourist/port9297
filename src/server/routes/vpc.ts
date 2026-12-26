import "server-only";
import { defaultVpcForm, routesError, subnetCidrError, tagsError, vpcFormError, type TagPair, type VpcForm } from "@/lib/vpc";
import { HttpError } from "@/server/http";
import { obj } from "@/server/routes/sqs";

export { obj };
const bad = (message: string) => new HttpError(400, "ValidationException", message);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isInteger(v) ? v : fallback);

/** `?id=` with the given resource prefix (vpc, subnet, rtb, igw, nat, eipalloc). */
export function idParam(request: Request, prefix: string): string {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  return checkId(id, prefix);
}

export function checkId(id: unknown, prefix: string): string {
  if (typeof id !== "string" || !new RegExp(`^${prefix}-[0-9a-f]{1,32}$`).test(id)) throw bad(`Choose a ${prefix} resource.`);
  return id;
}

export const idsParam = (v: unknown, prefix: string) => {
  const ids = strs(v);
  if (!ids.length) throw bad("Choose at least one resource.");
  return ids.map((id) => checkId(id, prefix));
};

export function tagsParam(v: unknown): TagPair[] {
  const tags = Array.isArray(v) ? v.map((x) => ({ key: str(obj(x).key), value: str(obj(x).value) })) : [];
  const e = tagsError(tags);
  if (e) throw bad(e);
  return tags;
}

export function nameParam(v: unknown): string {
  const n = str(v);
  if (n.length > 256) throw bad("The name can have up to 256 characters.");
  return n;
}

export function vpcFormParam(v: unknown, regionAzs: string[]): VpcForm {
  const x = obj(v);
  const d = defaultVpcForm();
  const f: VpcForm = {
    mode: x.mode === "vpc-only" ? "vpc-only" : "vpc-and-more",
    name: str(x.name),
    autoNames: x.autoNames !== false,
    cidr: str(x.cidr),
    tenancy: x.tenancy === "dedicated" ? "dedicated" : "default",
    azCount: Math.min(Math.max(num(x.azCount, d.azCount), 1), 3),
    azs: strs(x.azs).filter((a) => regionAzs.includes(a)),
    publicSubnets: Math.min(Math.max(num(x.publicSubnets, d.publicSubnets), 0), 3),
    privateSubnets: Math.min(Math.max(num(x.privateSubnets, d.privateSubnets), 0), 6),
    subnetCidrs: strs(x.subnetCidrs),
    natGateways: x.natGateways === "1az" || x.natGateways === "per-az" ? x.natGateways : "none",
    s3Endpoint: x.s3Endpoint === true,
    dnsHostnames: x.dnsHostnames !== false,
    dnsSupport: x.dnsSupport !== false,
    tags: Array.isArray(x.tags) ? x.tags.map((t) => ({ key: str(obj(t).key), value: str(obj(t).value) })) : [],
  };
  const e = vpcFormError(f, regionAzs);
  if (e) throw bad(e);
  return f;
}

export function subnetsParam(v: unknown, vpcCidrs: string[], taken: string[]) {
  const list = (Array.isArray(v) ? v : []).map((x) => {
    const s = obj(x);
    return { name: nameParam(s.name), az: str(s.az), cidr: str(s.cidr), tags: tagsParam(s.tags) };
  });
  if (!list.length) throw bad("Add at least one subnet.");
  const used = [...taken];
  for (const s of list) {
    const e = subnetCidrError(s.cidr, vpcCidrs, used);
    if (e) throw bad(e);
    used.push(s.cidr);
  }
  return list;
}

export function routesParam(v: unknown) {
  const routes = (Array.isArray(v) ? v : []).map((x) => ({ destination: str(obj(x).destination).trim(), target: str(obj(x).target) }));
  const e = routesError(routes);
  if (e) throw bad(e);
  if (routes.some((r) => !/^(igw|nat|i|eni|pcx)-[0-9a-f]+$/.test(r.target))) throw bad("Choose a target for every route.");
  return routes;
}
