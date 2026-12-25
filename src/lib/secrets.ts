// AWS Secrets Manager: the secret value, rotation and create forms, shared by the pages and the API routes.

export interface SecretSummary {
  name: string;
  arn: string;
  description: string;
  lastRetrieved?: string;
  lastChanged?: string;
  createdAt?: string;
  deletedDate?: string;
  primaryRegion?: string;
  tags: { key: string; value: string }[];
}

export interface SecretVersion {
  id: string;
  stages: string[];
  createdAt?: string;
  lastAccessed?: string;
}

export interface SecretReplica {
  region: string;
  kmsKeyId?: string;
  status: string;
  message?: string;
  lastAccessed?: string;
}

export interface RotationRules {
  ScheduleExpression?: string;
  Duration?: string;
  AutomaticallyAfterDays?: number;
}

export interface SecretDetails extends SecretSummary {
  kmsKeyId?: string;
  rotationEnabled: boolean;
  rotationLambdaArn?: string;
  rotationRules?: RotationRules;
  lastRotated?: string;
  nextRotation?: string;
  owningService?: string;
  versions: SecretVersion[];
  replicas: SecretReplica[];
  policy?: string;
}

export interface SecretValue {
  versionId: string;
  stages: string[];
  string?: string;
  /** Base64, for secrets stored as binary (only the CLI and SDKs can store those). */
  binary?: string;
}

export const DEFAULT_KEY = "alias/aws/secretsmanager";
export const secretHref = (name: string, tab?: string) => `/secretsmanager/secret?name=${encodeURIComponent(name)}${tab ? `&tab=${tab}` : ""}`;

/** 1-512 letters, numbers and /_+=.@- (the console's rule). */
export function secretNameError(name: string): string | null {
  if (!name) return "Enter a secret name.";
  if (name.length > 512) return "A secret name can have up to 512 characters.";
  if (!/^[A-Za-z0-9/_+=.@-]+$/.test(name)) return "Use only letters, numbers and these characters: / _ + = . @ -";
  if (/-[A-Za-z0-9]{6}$/.test(name)) return "Don't end the name with a hyphen followed by six characters: Secrets Manager adds that to the ARN, so the name could be mistaken for an ARN.";
  return null;
}

// ---------- The secret value ----------

export interface ValueForm {
  mode: "kv" | "plaintext";
  pairs: { key: string; value: string }[];
  text: string;
}

export const defaultValueForm = (): ValueForm => ({ mode: "kv", pairs: [{ key: "", value: "" }], text: "" });

/** The value as stored: key/value pairs become a JSON object. */
export function valueString(v: ValueForm): string {
  if (v.mode === "plaintext") return v.text;
  return JSON.stringify(Object.fromEntries(v.pairs.filter((p) => p.key).map((p) => [p.key, p.value])));
}

/** How the console shows a stored value: a flat JSON object as key/value pairs, anything else as plaintext. */
export function valueFormFrom(s: string): ValueForm {
  try {
    const doc = JSON.parse(s);
    if (doc && typeof doc === "object" && !Array.isArray(doc) && Object.values(doc).every((x) => ["string", "number", "boolean"].includes(typeof x)) && Object.keys(doc).length) {
      return { mode: "kv", pairs: Object.entries(doc).map(([key, value]) => ({ key, value: String(value) })), text: s };
    }
  } catch {
    // Not JSON: plaintext.
  }
  return { mode: "plaintext", pairs: [{ key: "", value: "" }], text: s };
}

export function valueError(v: ValueForm): string | null {
  if (v.mode === "kv") {
    const keys = v.pairs.map((p) => p.key);
    if (!keys.some(Boolean)) return "Enter at least one key.";
    if (v.pairs.some((p) => !p.key && p.value)) return "Enter a key for each value.";
    if (new Set(keys.filter(Boolean)).size !== keys.filter(Boolean).length) return "Each key can be used only once.";
  } else if (!v.text) return "Enter the secret value.";
  if (new TextEncoder().encode(valueString(v)).length > 65536) return "A secret value can be up to 65,536 bytes.";
  return null;
}

// ---------- Database credentials ----------

export const ENGINES = [
  { value: "mysql", label: "MySQL", port: "3306" },
  { value: "postgres", label: "PostgreSQL", port: "5432" },
  { value: "oracle", label: "Oracle", port: "1521" },
  { value: "sqlserver", label: "Microsoft SQL Server", port: "1433" },
  { value: "mariadb", label: "MariaDB", port: "3306" },
  { value: "db2", label: "IBM Db2", port: "50000" },
] as const;

export interface DatabaseForm {
  username: string;
  password: string;
  engine: (typeof ENGINES)[number]["value"];
  host: string;
  dbname: string;
  port: string;
}

export const defaultDatabaseForm = (): DatabaseForm => ({ username: "", password: "", engine: "mysql", host: "", dbname: "", port: "3306" });

/** The JSON structure Secrets Manager's rotation templates expect for "other database" credentials. */
export function databaseString(d: DatabaseForm): string {
  return JSON.stringify({ username: d.username, password: d.password, engine: d.engine, host: d.host, port: Number(d.port), ...(d.dbname ? { dbname: d.dbname } : {}) });
}

export function databaseError(d: DatabaseForm): string | null {
  if (!d.username) return "Enter a user name.";
  if (!d.password) return "Enter a password.";
  if (!d.host) return "Enter the server address.";
  if (!/^\d+$/.test(d.port) || Number(d.port) < 1 || Number(d.port) > 65535) return "Enter a port between 1 and 65535.";
  return null;
}

// ---------- Rotation ----------

export type RotationUnit = "hours" | "days" | "weeks" | "months";

export interface RotationForm {
  enabled: boolean;
  mode: "builder" | "expression";
  unit: RotationUnit;
  every: string;
  expression: string;
  window: string;
  rotateImmediately: boolean;
  functionArn: string;
}

export const defaultRotationForm = (): RotationForm => ({ enabled: false, mode: "builder", unit: "days", every: "30", expression: "", window: "", rotateImmediately: true, functionArn: "" });

/** The schedule the builder makes: rate() for hours and days, cron() on the 1st of the month for months. */
export function builtSchedule(r: Pick<RotationForm, "unit" | "every">): string {
  const n = Number(r.every);
  switch (r.unit) {
    case "hours":
      return `rate(${n} ${n === 1 ? "hour" : "hours"})`;
    case "days":
      return `rate(${n} ${n === 1 ? "day" : "days"})`;
    case "weeks":
      return `rate(${n * 7} days)`;
    case "months":
      return `cron(0 0 1 */${n} ? *)`;
  }
}

export const rotationSchedule = (r: RotationForm) => (r.mode === "builder" ? builtSchedule(r) : r.expression.trim());

export function rotationError(r: RotationForm): string | null {
  if (!r.enabled) return null;
  if (r.mode === "builder") {
    const n = Number(r.every);
    if (!/^\d+$/.test(r.every) || n < 1) return "Enter how often to rotate, as a whole number.";
    if (r.unit === "hours" && n < 4) return "Secrets can be rotated at most every four hours.";
    if (r.unit === "days" && n > 1000) return "Rotate at least every 1,000 days.";
  } else if (!/^(rate\(\d+ (hour|hours|day|days)\)|cron\(.+\))$/.test(r.expression.trim())) {
    return "Enter a rate() or cron() expression, such as rate(10 days) or cron(0 8 1 * ? *).";
  }
  if (r.window && !/^([1-9]|1\d|2[0-4])h$/.test(r.window.trim())) return "Enter a window duration in hours, such as 3h (up to 24h).";
  if (!/^arn:aws:lambda:[a-z0-9-]+:\d{12}:function:.+/.test(r.functionArn)) return "Choose a rotation function.";
  return null;
}

/** The rotation form for a secret's current configuration. */
export function rotationFormFrom(s: Pick<SecretDetails, "rotationEnabled" | "rotationRules" | "rotationLambdaArn">): RotationForm {
  const d = defaultRotationForm();
  const rules = s.rotationRules ?? {};
  // Turning rotation on for the first time rotates right away by default; changing an existing schedule doesn't.
  const base = { ...d, enabled: s.rotationEnabled, functionArn: s.rotationLambdaArn ?? "", window: rules.Duration ?? "", rotateImmediately: !s.rotationEnabled };
  if (rules.AutomaticallyAfterDays && !rules.ScheduleExpression) return { ...base, unit: "days", every: String(rules.AutomaticallyAfterDays) };
  const e = rules.ScheduleExpression ?? "";
  const rate = e.match(/^rate\((\d+) (hour|hours|day|days)\)$/);
  if (rate) {
    const n = Number(rate[1]);
    // The builder stores weeks as days, so a schedule reads back in days.
    return { ...base, unit: rate[2].startsWith("hour") ? "hours" : "days", every: String(n) };
  }
  const months = e.match(/^cron\(0 0 1 \*\/(\d+) \? \*\)$/);
  if (months) return { ...base, unit: "months", every: months[1] };
  return e ? { ...base, mode: "expression", expression: e } : base;
}

/** "Every 30 days", "rate(...)" or the cron expression, for the Rotation tab. */
export function scheduleLabel(rules?: RotationRules): string {
  if (!rules) return "-";
  const e = rules.ScheduleExpression;
  if (!e) return rules.AutomaticallyAfterDays ? `Every ${rules.AutomaticallyAfterDays} days` : "-";
  const f = rotationFormFrom({ rotationEnabled: true, rotationRules: rules });
  if (f.mode === "expression") return e;
  return `Every ${f.every} ${f.every === "1" ? f.unit.replace(/s$/, "") : f.unit}`;
}

// ---------- Store a new secret ----------

export interface ReplicaInput {
  region: string;
  kmsKeyId: string;
}

export interface CreateSecretForm {
  type: "other" | "database";
  value: ValueForm;
  database: DatabaseForm;
  kmsKeyId: string;
  name: string;
  description: string;
  tags: { key: string; value: string }[];
  policy: string;
  replicas: ReplicaInput[];
  rotation: RotationForm;
}

export const defaultCreateSecretForm = (): CreateSecretForm => ({
  type: "other",
  value: defaultValueForm(),
  database: defaultDatabaseForm(),
  kmsKeyId: DEFAULT_KEY,
  name: "",
  description: "",
  tags: [],
  policy: "",
  replicas: [],
  rotation: defaultRotationForm(),
});

export const secretStringOf = (f: CreateSecretForm) => (f.type === "database" ? databaseString(f.database) : valueString(f.value));

export function policyError(policy: string): string | null {
  if (!policy.trim()) return null;
  try {
    const doc = JSON.parse(policy);
    if (!doc || typeof doc !== "object" || Array.isArray(doc)) return "The resource policy must be a JSON object.";
  } catch {
    return "The resource policy isn't valid JSON.";
  }
  return null;
}

export function tagsError(tags: { key: string; value: string }[]): string | null {
  if (tags.length > 50) return "A secret can have up to 50 tags.";
  if (tags.some((t) => !t.key.trim())) return "Enter a key for each tag.";
  if (tags.some((t) => t.key.toLowerCase().startsWith("aws:"))) return "Tag keys can't start with aws:.";
  if (tags.some((t) => t.key.length > 128 || t.value.length > 256)) return "Tag keys can have up to 128 characters, and values up to 256.";
  if (new Set(tags.map((t) => t.key)).size !== tags.length) return "Each tag key can be used only once.";
  return null;
}

export function replicasError(replicas: ReplicaInput[], region: string): string | null {
  if (replicas.some((r) => !r.region)) return "Choose a Region for each replica.";
  if (replicas.some((r) => r.region === region)) return "A replica must be in another Region than the secret.";
  if (new Set(replicas.map((r) => r.region)).size !== replicas.length) return "Each Region can be chosen only once.";
  return null;
}

/** The problem on one wizard step (0: secret type, 1: configure secret, 2: rotation), or null. */
export function createStepError(f: CreateSecretForm, step: number, region: string): string | null {
  if (step === 0) return f.type === "database" ? databaseError(f.database) : valueError(f.value);
  if (step === 1) return secretNameError(f.name) ?? (f.description.length > 2048 ? "A description can have up to 2,048 characters." : null) ?? tagsError(f.tags) ?? policyError(f.policy) ?? replicasError(f.replicas, region);
  if (step === 2) return rotationError(f.rotation);
  return null;
}

export const createSecretError = (f: CreateSecretForm, region: string) => [0, 1, 2].map((s) => createStepError(f, s, region)).find(Boolean) ?? null;

export function waitingPeriodError(days: string): string | null {
  return /^\d+$/.test(days) && Number(days) >= 7 && Number(days) <= 30 ? null : "Enter a waiting period between 7 and 30 days.";
}
