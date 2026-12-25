import "server-only";
import { defaultParameterForm, defaultPolicies, labelsError, parameterFormError, type ParameterForm, type PolicyUnit } from "@/lib/ssm";
import { HttpError } from "@/server/http";
import { obj } from "@/server/routes/sqs";

export { obj };
const bad = (message: string) => new HttpError(400, "ValidationException", message);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const bool = (v: unknown) => v === true;
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);

/** The parameter's name, from `?name=`. */
export function nameParam(request: Request): string {
  const name = new URL(request.url).searchParams.get("name") ?? "";
  if (!name || name.length > 1011 || !/^[A-Za-z0-9_.\-/]+$/.test(name)) throw bad("Choose a parameter.");
  return name;
}

export function formParam(v: unknown, creating: boolean): ParameterForm {
  const x = obj(v);
  const d = defaultParameterForm();
  const p = obj(x.policies);
  const dp = defaultPolicies();
  const e = obj(p.expiration);
  const en = obj(p.expirationNotification);
  const nc = obj(p.noChangeNotification);
  const unit = (u: unknown) => oneOf<PolicyUnit>(u, ["Days", "Hours"], "Days");
  const f: ParameterForm = {
    name: str(x.name),
    description: str(x.description),
    tier: oneOf(x.tier, ["Standard", "Advanced"] as const, "Standard"),
    type: oneOf(x.type, ["String", "StringList", "SecureString"] as const, "String"),
    dataType: oneOf(x.dataType, ["text", "aws:ec2:image"] as const, "text"),
    keySource: oneOf(x.keySource, ["current", "other"] as const, "current"),
    keyId: str(x.keyId) || d.keyId,
    value: str(x.value),
    tags: Array.isArray(x.tags) ? x.tags.map((t) => ({ key: str(obj(t).key), value: str(obj(t).value) })) : [],
    policies: {
      expiration: { enabled: bool(e.enabled), date: str(e.date), time: str(e.time) || dp.expiration.time },
      expirationNotification: { enabled: bool(en.enabled), before: str(en.before) || dp.expirationNotification.before, unit: unit(en.unit) },
      noChangeNotification: { enabled: bool(nc.enabled), after: str(nc.after) || dp.noChangeNotification.after, unit: unit(nc.unit) },
    },
  };
  const problem = parameterFormError(f, creating, new Date());
  if (problem) throw bad(problem);
  return f;
}

export function labelsParam(v: unknown): string[] {
  const labels = Array.isArray(v) ? v.map(str) : [];
  const problem = labelsError(labels);
  if (problem) throw bad(problem);
  return labels;
}
