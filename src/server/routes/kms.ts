import "server-only";
import {
  accountsError,
  aliasError,
  createKeyError,
  descriptionError,
  importError,
  keySpecsFor,
  policyError,
  rotationPeriodError,
  tagsError,
  USAGES,
  waitingPeriodError,
  WRAPPING_ALGORITHMS,
  WRAPPING_SPECS,
  type CreateKeyForm,
  type ImportForm,
  type KeyUsage,
  type Tag,
} from "@/lib/kms";
import { REGIONS } from "@/lib/regions";
import { HttpError } from "@/server/http";
import { obj } from "@/server/routes/sqs";

export { obj };
const bad = (message: string) => new HttpError(400, "ValidationException", message);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const check = <T>(value: T, problem: string | null): T => {
  if (problem) throw bad(problem);
  return value;
};

/** The key, from `?id=`: a key ID (or multi-Region mrk- ID). */
export function keyIdParam(request: Request): string {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^(mrk-)?[a-zA-Z0-9-]{1,100}$/.test(id)) throw bad("Choose a key.");
  return id;
}

export const tagsParam = (v: unknown): Tag[] => {
  const tags = Array.isArray(v) ? v.map((x) => ({ key: str(obj(x).key), value: str(obj(x).value) })) : [];
  return check(tags, tagsError(tags));
};

export const aliasParam = (v: unknown) => check(str(v), aliasError(str(v)));
export const descriptionParam = (v: unknown) => check(str(v), descriptionError(str(v)));
export const policyParam = (v: unknown) => check(str(v), policyError(str(v)));
export const waitingPeriodParam = (v: string) => Number(check(v, waitingPeriodError(v)));
export const rotationPeriodParam = (v: unknown) => Number(check(String(v ?? ""), rotationPeriodError(String(v ?? ""))));

export function regionParam(v: unknown): string {
  const r = str(v);
  if (!REGIONS.some((x) => x.id === r)) throw bad("Choose a Region.");
  return r;
}

export function createParam(v: unknown): CreateKeyForm {
  const x = obj(v);
  const type = x.type === "asymmetric" ? "asymmetric" : "symmetric";
  const usage = (USAGES[type].includes(x.usage as KeyUsage) ? x.usage : USAGES[type][0]) as KeyUsage;
  const f: CreateKeyForm = {
    type,
    usage,
    spec: str(x.spec) || keySpecsFor(type, usage)[0],
    origin: x.origin === "EXTERNAL" ? "EXTERNAL" : "AWS_KMS",
    understandImport: x.understandImport === true,
    multiRegion: x.multiRegion === true,
    alias: str(x.alias),
    description: str(x.description),
    tags: Array.isArray(x.tags) ? x.tags.map((t) => ({ key: str(obj(t).key), value: str(obj(t).value) })) : [],
    admins: strs(x.admins),
    allowAdminsDelete: x.allowAdminsDelete !== false,
    users: strs(x.users),
    accounts: strs(x.accounts),
    policy: typeof x.policy === "string" ? x.policy : null,
  };
  return check(f, createKeyError(f));
}

export function importParam(v: unknown): ImportForm {
  const x = obj(v);
  const f: ImportForm = { material: str(x.material), token: str(x.token), expires: x.expires === true, validTo: str(x.validTo) };
  return check(f, importError(f, new Date()));
}

export function wrappingParams(request: Request) {
  const q = new URL(request.url).searchParams;
  const spec = q.get("spec") ?? "";
  const algorithm = q.get("algorithm") ?? "";
  if (!(WRAPPING_SPECS as readonly string[]).includes(spec)) throw bad("Choose a wrapping key spec.");
  if (!(WRAPPING_ALGORITHMS as readonly string[]).includes(algorithm)) throw bad("Choose a wrapping algorithm.");
  return { spec, algorithm };
}

export function replicaParam(v: unknown, region: string) {
  const x = obj(v);
  const regions = strs(x.regions);
  if (!regions.length) throw bad("Choose at least one Region.");
  regions.forEach(regionParam);
  if (regions.includes(region)) throw bad("Choose Regions other than the primary key's.");
  return { regions, alias: aliasParam(x.alias), description: descriptionParam(x.description), tags: tagsParam(x.tags), policy: policyParam(x.policy) };
}

export { accountsError };
