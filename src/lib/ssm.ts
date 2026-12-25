// AWS Systems Manager Parameter Store: the parameter form, its policies and labels.
// Shared by the pages and the API routes.

export type ParameterType = "String" | "StringList" | "SecureString";
export type ParameterTier = "Standard" | "Advanced";

export interface ParameterSummary {
  name: string;
  arn: string;
  type: ParameterType;
  tier: ParameterTier;
  dataType: string;
  description: string;
  version: number;
  keyId?: string;
  lastModified?: string;
  lastModifiedUser?: string;
  policies: { type: string; text: string; status: string }[];
}

export interface ParameterDetails extends ParameterSummary {
  /** Masked (encrypted) for SecureString unless asked to decrypt. */
  value: string;
  decrypted: boolean;
  labels: string[];
  tags: { key: string; value: string }[];
}

export interface ParameterVersion {
  version: number;
  value: string;
  labels: string[];
  description: string;
  type: string;
  tier: string;
  dataType: string;
  keyId?: string;
  lastModified?: string;
  lastModifiedUser?: string;
  policies: string[];
}

export interface PublicParameter {
  name: string;
  type: string;
  value: string;
  version: number;
  lastModified?: string;
}

export const DEFAULT_SSM_KEY = "alias/aws/ssm";
export const parameterHref = (name: string, tab?: string) => `/ssm/parameter?name=${encodeURIComponent(name)}${tab ? `&tab=${tab}` : ""}`;

/** Letters, numbers and _ . - /; a name with a slash starts with one; no aws or ssm prefix; up to 15 levels. */
export function parameterNameError(name: string): string | null {
  if (!name) return "Enter a name.";
  if (name.length > 1011) return "A name can have up to 1,011 characters.";
  if (!/^[A-Za-z0-9_.\-/]+$/.test(name)) return "Use only letters, numbers and these characters: _ . - /";
  if (name.includes("/") && !name.startsWith("/")) return "A name in a hierarchy must start with a forward slash (/), such as /dev/app/url.";
  if (/^\/?(aws|ssm)/i.test(name)) return "A name can't start with aws or ssm (in any case).";
  if (name.endsWith("/") || name.includes("//")) return "Each level of the hierarchy needs a name.";
  if (name.split("/").filter(Boolean).length > 15) return "A hierarchy can have up to 15 levels.";
  return null;
}

// ---------- Parameter policies ----------

export type PolicyUnit = "Days" | "Hours";

export interface PoliciesForm {
  expiration: { enabled: boolean; date: string; time: string };
  expirationNotification: { enabled: boolean; before: string; unit: PolicyUnit };
  noChangeNotification: { enabled: boolean; after: string; unit: PolicyUnit };
}

export const defaultPolicies = (): PoliciesForm => ({
  expiration: { enabled: false, date: "", time: "00:00" },
  expirationNotification: { enabled: false, before: "15", unit: "Days" },
  noChangeNotification: { enabled: false, after: "20", unit: "Days" },
});

export const hasPolicies = (p: PoliciesForm) => p.expiration.enabled || p.expirationNotification.enabled || p.noChangeNotification.enabled;

export function policiesJson(p: PoliciesForm): string {
  const out: Record<string, unknown>[] = [];
  if (p.expiration.enabled) out.push({ Type: "Expiration", Version: "1.0", Attributes: { Timestamp: `${p.expiration.date}T${p.expiration.time || "00:00"}:00.000Z` } });
  if (p.expirationNotification.enabled) out.push({ Type: "ExpirationNotification", Version: "1.0", Attributes: { Before: p.expirationNotification.before, Unit: p.expirationNotification.unit } });
  if (p.noChangeNotification.enabled) out.push({ Type: "NoChangeNotification", Version: "1.0", Attributes: { After: p.noChangeNotification.after, Unit: p.noChangeNotification.unit } });
  return JSON.stringify(out);
}

export function policiesFrom(policies: { type: string; text: string }[]): PoliciesForm {
  const p = defaultPolicies();
  for (const x of policies) {
    let a: Record<string, string> = {};
    try {
      a = JSON.parse(x.text).Attributes ?? {};
    } catch {
      continue;
    }
    if (x.type === "Expiration" && a.Timestamp) {
      const m = a.Timestamp.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
      if (m) p.expiration = { enabled: true, date: m[1], time: m[2] };
    }
    if (x.type === "ExpirationNotification") p.expirationNotification = { enabled: true, before: String(a.Before ?? "15"), unit: a.Unit === "Hours" ? "Hours" : "Days" };
    if (x.type === "NoChangeNotification") p.noChangeNotification = { enabled: true, after: String(a.After ?? "20"), unit: a.Unit === "Hours" ? "Hours" : "Days" };
  }
  return p;
}

/** One line for a policy, such as "If unchanged for 20 days". */
export function policySummary(type: string, text: string): string {
  let a: Record<string, string> = {};
  try {
    a = JSON.parse(text).Attributes ?? {};
  } catch {
    return text;
  }
  const unit = (u?: string) => (u ?? "Days").toLowerCase();
  if (type === "Expiration") return `Delete at ${a.Timestamp}`;
  if (type === "ExpirationNotification") return `Notify ${a.Before} ${unit(a.Unit)} before expiration`;
  if (type === "NoChangeNotification") return `Notify if unchanged for ${a.After} ${unit(a.Unit)}`;
  return text;
}

export function policiesError(p: PoliciesForm, now: Date): string | null {
  if (p.expiration.enabled) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.expiration.date) || !/^\d{2}:\d{2}$/.test(p.expiration.time)) return "Expiration: enter a date and time.";
    if (new Date(`${p.expiration.date}T${p.expiration.time}:00Z`).getTime() <= now.getTime()) return "Expiration: choose a date and time in the future.";
  }
  if (p.expirationNotification.enabled) {
    if (!p.expiration.enabled) return "An expiration notification needs an expiration policy.";
    if (!/^\d+$/.test(p.expirationNotification.before) || Number(p.expirationNotification.before) < 1) return "Expiration notification: enter how long before the expiration, as a whole number.";
  }
  if (p.noChangeNotification.enabled && (!/^\d+$/.test(p.noChangeNotification.after) || Number(p.noChangeNotification.after) < 1))
    return "No change notification: enter how long after the last change, as a whole number.";
  return null;
}

// ---------- The create / edit form ----------

export const DATA_TYPES = [
  { value: "text", label: "text" },
  { value: "aws:ec2:image", label: "aws:ec2:image" },
] as const;

export interface ParameterForm {
  name: string;
  description: string;
  tier: ParameterTier;
  type: ParameterType;
  dataType: string;
  keySource: "current" | "other";
  keyId: string;
  value: string;
  tags: { key: string; value: string }[];
  policies: PoliciesForm;
}

export const defaultParameterForm = (): ParameterForm => ({
  name: "",
  description: "",
  tier: "Standard",
  type: "String",
  dataType: "text",
  keySource: "current",
  keyId: DEFAULT_SSM_KEY,
  value: "",
  tags: [],
  policies: defaultPolicies(),
});

export const valueLimit = (tier: ParameterTier) => (tier === "Advanced" ? 8192 : 4096);

export function parameterFormError(f: ParameterForm, creating: boolean, now: Date): string | null {
  if (creating) {
    const n = parameterNameError(f.name);
    if (n) return n;
  }
  if (f.description.length > 1024) return "A description can have up to 1,024 characters.";
  if (!f.value) return "Enter a value.";
  if (f.value.length > valueLimit(f.tier)) return f.tier === "Standard" ? "A standard parameter's value can have up to 4,096 characters. Choose the Advanced tier for up to 8,192." : "An advanced parameter's value can have up to 8,192 characters.";
  if (f.type === "StringList" && f.value.split(",").some((x) => !x.trim())) return "A StringList is a comma-separated list: remove the empty items.";
  if (f.type === "String" && f.dataType === "aws:ec2:image" && !/^ami-[0-9a-f]{8,17}$/.test(f.value)) return "An aws:ec2:image value must be an AMI ID, such as ami-12345678.";
  if (f.type === "SecureString" && !f.keyId.trim()) return "Enter a KMS key ID.";
  if (hasPolicies(f.policies) && f.tier !== "Advanced") return "Parameter policies need the Advanced tier.";
  const p = policiesError(f.policies, now);
  if (p) return p;
  if (f.tags.length > 50) return "A parameter can have up to 50 tags.";
  if (f.tags.some((t) => !t.key.trim())) return "Enter a key for each tag.";
  if (new Set(f.tags.map((t) => t.key)).size !== f.tags.length) return "Each tag key can be used only once.";
  return null;
}

/** The edit form for a parameter's current settings (its value, decrypted). */
export function parameterFormFrom(p: ParameterDetails): ParameterForm {
  return {
    ...defaultParameterForm(),
    name: p.name,
    description: p.description,
    tier: p.tier,
    type: p.type,
    dataType: p.dataType || "text",
    keySource: p.keyId && p.keyId.startsWith("arn:") && !p.keyId.includes(":000000000000:") ? "other" : "current",
    keyId: p.keyId ?? DEFAULT_SSM_KEY,
    value: p.value,
    tags: p.tags,
    policies: policiesFrom(p.policies),
  };
}

// ---------- Labels ----------

export function labelError(label: string): string | null {
  if (!label) return "Enter a label.";
  if (label.length > 100) return "A label can have up to 100 characters.";
  if (!/^[A-Za-z0-9._-]+$/.test(label)) return "Use only letters, numbers, periods (.), hyphens (-) and underscores (_).";
  if (/^\d/.test(label)) return "A label can't start with a number.";
  if (/^(aws|ssm)/i.test(label)) return "A label can't start with aws or ssm.";
  return null;
}

export function labelsError(labels: string[]): string | null {
  if (labels.length > 10) return "A version can have up to 10 labels.";
  for (const l of labels) {
    const e = labelError(l);
    if (e) return e;
  }
  if (new Set(labels).size !== labels.length) return "Each label can be used only once.";
  return null;
}

// ---------- Settings ----------

export const DEFAULT_TIER_SETTING = "/ssm/parameter-store/default-parameter-tier";
export const THROUGHPUT_SETTING = "/ssm/parameter-store/high-throughput-enabled";
export const DEFAULT_TIERS = [
  { value: "Standard", label: "Standard", description: "Up to 10,000 parameters, values up to 4 KB, no parameter policies. No additional charge." },
  { value: "Advanced", label: "Advanced", description: "Up to 100,000 parameters, values up to 8 KB, parameter policies and sharing. Charges apply." },
  { value: "Intelligent-Tiering", label: "Intelligent-Tiering", description: "Standard when the request fits it; Advanced when it needs advanced features." },
] as const;

export interface ParameterStoreSettings {
  defaultTier: string;
  defaultTierStatus: string;
  highThroughput: boolean;
}
