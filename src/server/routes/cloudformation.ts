import "server-only";
import {
  CFN_CAPABILITIES,
  cfnTagsError,
  changeSetNameError,
  normalizeTemplateUrl,
  stackNameError,
  stackPolicyError,
  type CfnCapability,
  type StackFilter,
  type StackOnFailure,
  type StackParameterVal,
  type TagPair,
} from "@/lib/cloudformation";
import { HttpError } from "@/server/http";
import { obj } from "@/server/routes/sqs";
import type { CreateChangeSetInput, CreateStackInput, UpdateStackInput } from "@/server/services/cloudformation";

export { obj };

const bad = (message: string) => new HttpError(400, "ValidationError", message);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const check = <T,>(value: T, problem: string | null): T => {
  if (problem) throw bad(problem);
  return value;
};

const VALID_CAPS = new Set<string>(CFN_CAPABILITIES.map((c) => c.id));

export function stackIdQuery(request: Request, name = "id"): string {
  const id = new URL(request.url).searchParams.get(name)?.trim() ?? "";
  if (!id) throw bad("Specify a stack name or stack ID.");
  if (!id.startsWith("arn:aws:cloudformation:")) {
    check(id, stackNameError(id));
  }
  return id;
}

export function filterQuery(request: Request): StackFilter {
  const raw = new URL(request.url).searchParams.get("filter") ?? "active";
  if (raw === "deleted" || raw === "all") return raw;
  return "active";
}

function parseParameters(v: unknown): StackParameterVal[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((item) => {
      const r = obj(item);
      return {
        key: str(r.key).trim(),
        value: str(r.value),
        usePreviousValue: r.usePreviousValue === true,
      };
    })
    .filter((p) => Boolean(p.key));
}

function parseCapabilities(v: unknown): CfnCapability[] {
  return strs(v).filter((c): c is CfnCapability => VALID_CAPS.has(c));
}

function parseTags(v: unknown): TagPair[] {
  const tags = Array.isArray(v) ? v.map((x) => ({ key: str(obj(x).key), value: str(obj(x).value) })) : [];
  return check(tags, cfnTagsError(tags));
}

function parseTemplateSource(x: Record<string, unknown>, optional = false): { templateBody?: string; templateUrl?: string } {
  const templateUrl = normalizeTemplateUrl(str(x.templateUrl));
  const templateBody = str(x.templateBody);
  if (templateUrl) {
    try {
      const u = new URL(templateUrl);
      if (u.protocol !== "https:") throw new Error();
    } catch {
      throw bad("Template URL must be an https:// S3 URL or s3://bucket/key.");
    }
    return { templateUrl };
  }
  if (templateBody.trim()) {
    if (new TextEncoder().encode(templateBody).length > 51_200) {
      throw bad("Template body exceeds 51,200 bytes. Upload to S3 and provide the S3 URL instead.");
    }
    return { templateBody };
  }
  if (optional) return {};
  throw bad("Provide a template body or Amazon S3 template URL.");
}

export function inspectTemplateParam(v: unknown) {
  return parseTemplateSource(obj(v), false);
}

export function createStackParam(v: unknown): CreateStackInput {
  const x = obj(v);
  const stackName = check(str(x.stackName).trim(), stackNameError(str(x.stackName).trim()));
  const { templateBody, templateUrl } = parseTemplateSource(x, false);
  const onFailureRaw = str(x.onFailure);
  const onFailure: StackOnFailure =
    onFailureRaw === "DO_NOTHING" || onFailureRaw === "DELETE" ? onFailureRaw : "ROLLBACK";
  const policyBody = str(x.stackPolicyBody).trim();
  if (policyBody) check(policyBody, stackPolicyError(policyBody));
  const rawTimeout = typeof x.timeoutInMinutes === "number" && Number.isFinite(x.timeoutInMinutes) ? Math.round(x.timeoutInMinutes) : undefined;
  if (rawTimeout !== undefined && (rawTimeout < 1 || rawTimeout > 1440)) {
    throw bad("Timeout must be between 1 and 1440 minutes.");
  }

  return {
    stackName,
    templateBody,
    templateUrl,
    parameters: parseParameters(x.parameters),
    capabilities: parseCapabilities(x.capabilities),
    onFailure,
    terminationProtection: x.terminationProtection === true,
    timeoutInMinutes: rawTimeout,
    roleArn: str(x.roleArn).trim() || undefined,
    notificationArns: strs(x.notificationArns).filter(Boolean),
    stackPolicyBody: policyBody || undefined,
    tags: parseTags(x.tags),
  };
}

export function updateStackParam(v: unknown): UpdateStackInput {
  const x = obj(v);
  const id = str(x.id).trim();
  if (!id) throw bad("Specify a stack name or stack ID.");
  const usePreviousTemplate = x.usePreviousTemplate === true;
  const { templateBody, templateUrl } = usePreviousTemplate ? {} : parseTemplateSource(x, false);
  const policyBody = str(x.stackPolicyBody).trim();
  if (policyBody) check(policyBody, stackPolicyError(policyBody));

  return {
    id,
    usePreviousTemplate,
    templateBody,
    templateUrl,
    parameters: parseParameters(x.parameters),
    capabilities: parseCapabilities(x.capabilities),
    roleArn: str(x.roleArn).trim() || undefined,
    notificationArns: Array.isArray(x.notificationArns) ? strs(x.notificationArns).filter(Boolean) : undefined,
    stackPolicyBody: policyBody || undefined,
    tags: parseTags(x.tags),
  };
}

export function createChangeSetParam(v: unknown): CreateChangeSetInput {
  const x = obj(v);
  const changeSetType = x.changeSetType === "CREATE" ? "CREATE" : "UPDATE";
  const stackName = str(x.stackName).trim();
  if (!stackName) throw bad("Specify a stack name.");
  if (changeSetType === "CREATE") check(stackName, stackNameError(stackName));
  const changeSetName = check(str(x.changeSetName).trim(), changeSetNameError(str(x.changeSetName).trim()));
  const usePreviousTemplate = changeSetType === "UPDATE" && x.usePreviousTemplate === true;
  const { templateBody, templateUrl } = usePreviousTemplate ? {} : parseTemplateSource(x, false);

  return {
    stackName,
    changeSetName,
    changeSetType,
    description: str(x.description).trim() || undefined,
    usePreviousTemplate,
    templateBody,
    templateUrl,
    parameters: parseParameters(x.parameters),
    capabilities: parseCapabilities(x.capabilities),
    roleArn: str(x.roleArn).trim() || undefined,
    notificationArns: strs(x.notificationArns).filter(Boolean),
    tags: parseTags(x.tags),
  };
}

export function stackPolicyBodyParam(v: unknown): string {
  const policyBody = str(v).trim();
  if (!policyBody) throw bad("Enter a JSON stack policy.");
  return check(policyBody, stackPolicyError(policyBody));
}
