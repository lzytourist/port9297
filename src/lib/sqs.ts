/**
 * SQS console logic shared by the pages and the server: the create/edit queue form and its
 * mapping to queue attributes, the "Basic" access policy, and message validation.
 */

export const ACCOUNT = "000000000000";

// ---------- Durations ----------

export type TimeUnit = "seconds" | "minutes" | "hours" | "days";

export interface Duration {
  value: string;
  unit: TimeUnit;
}

const UNIT_SECONDS: Record<TimeUnit, number> = { seconds: 1, minutes: 60, hours: 3600, days: 86400 };

export const toSeconds = (d: Duration) => Number(d.value) * UNIT_SECONDS[d.unit];

/** A number of seconds in the largest of `units` that divides it evenly. */
export function fromSeconds(seconds: number, units: TimeUnit[]): Duration {
  const sorted = [...units].sort((a, b) => UNIT_SECONDS[b] - UNIT_SECONDS[a]);
  if (seconds === 0) return { value: "0", unit: sorted[sorted.length - 1] };
  for (const unit of sorted) if (seconds % UNIT_SECONDS[unit] === 0) return { value: String(seconds / UNIT_SECONDS[unit]), unit };
  return { value: String(seconds), unit: "seconds" };
}

export function durationLabel(seconds: number | undefined): string {
  if (seconds === undefined || Number.isNaN(seconds)) return "-";
  const d = fromSeconds(seconds, ["seconds", "minutes", "hours", "days"]);
  const n = Number(d.value);
  return `${n} ${n === 1 ? d.unit.slice(0, -1) : d.unit}`;
}

/** Each configuration field: its units and limits in seconds, as the console offers them. */
export const LIMITS = {
  visibility: { min: 0, max: 43200, units: ["seconds", "minutes", "hours"] as TimeUnit[], label: "Visibility timeout", range: "between 0 seconds and 12 hours" },
  retention: { min: 60, max: 1209600, units: ["minutes", "hours", "days"] as TimeUnit[], label: "Message retention period", range: "between 1 minute and 14 days" },
  delay: { min: 0, max: 900, units: ["seconds", "minutes"] as TimeUnit[], label: "Delivery delay", range: "between 0 seconds and 15 minutes" },
  dataKeyReuse: { min: 60, max: 86400, units: ["minutes", "hours"] as TimeUnit[], label: "Data key reuse period", range: "between 1 minute and 24 hours" },
};

function durationError(d: Duration, limit: (typeof LIMITS)[keyof typeof LIMITS]): string | null {
  if (!/^\d+$/.test(d.value)) return `${limit.label} must be a whole number.`;
  const s = toSeconds(d);
  return s < limit.min || s > limit.max ? `${limit.label} must be ${limit.range}.` : null;
}

// ---------- Queues ----------

export type QueueType = "standard" | "fifo";

export interface QueueSummary {
  name: string;
  url: string;
  arn: string;
  type: QueueType;
  createdAt?: string;
  available: number;
  inFlight: number;
  delayed: number;
  encryption: string;
  contentBasedDeduplication: boolean;
}

export interface QueueDetails extends QueueSummary {
  attributes: Record<string, string>;
  tags: { key: string; value: string }[];
  deadLetterSources: { name: string; arn: string }[];
}

export const queueArn = (name: string, region: string) => `arn:aws:sqs:${region}:${ACCOUNT}:${name}`;
export const queueNameOf = (arnOrUrl: string) => arnOrUrl.split(/[:/]/).pop() ?? arnOrUrl;
export const queueHref = (name: string, tab?: string) => `/sqs/queues/${encodeURIComponent(name)}${tab ? `?tab=${tab}` : ""}`;

export function queueNameError(name: string, type: QueueType): string | null {
  if (!name) return "Enter a queue name.";
  const base = type === "fifo" ? name.replace(/\.fifo$/, "") : name;
  if (type === "fifo" && !name.endsWith(".fifo")) return "A FIFO queue name must end with the .fifo suffix.";
  if (name.length > 80) return "Queue names can be at most 80 characters long, including the .fifo suffix.";
  if (!/^[A-Za-z0-9_-]+$/.test(base)) return "Queue names can contain only letters, numbers, hyphens (-) and underscores (_).";
  return null;
}

export function encryptionLabel(attributes: Record<string, string>): string {
  if (attributes.KmsMasterKeyId) return "SSE-KMS";
  if (attributes.SqsManagedSseEnabled === "true") return "SSE-SQS";
  return "Disabled";
}

// ---------- The create / edit form ----------

export type Who = "owner" | "specified";

export interface QueueForm {
  type: QueueType;
  name: string;
  visibility: Duration;
  retention: Duration;
  delay: Duration;
  /** KiB, 1 to 1024. */
  maxSize: string;
  /** Seconds, 0 to 20. */
  waitTime: string;
  contentBasedDeduplication: boolean;
  highThroughput: boolean;
  deduplicationScope: "queue" | "messageGroup";
  throughputLimit: "perQueue" | "perMessageGroupId";
  sse: "disabled" | "sqs" | "kms";
  kmsKey: string;
  dataKeyReuse: Duration;
  policyMode: "basic" | "advanced";
  send: { who: Who; principals: string };
  receive: { who: Who; principals: string };
  policyJson: string;
  redriveAllow: { enabled: boolean; permission: "allowAll" | "byQueue" | "denyAll"; queues: string[] };
  dlq: { enabled: boolean; arn: string; maxReceives: string };
  tags: { key: string; value: string }[];
}

export function defaultQueueForm(): QueueForm {
  return {
    type: "standard",
    name: "",
    visibility: { value: "30", unit: "seconds" },
    retention: { value: "4", unit: "days" },
    delay: { value: "0", unit: "seconds" },
    maxSize: "1024",
    waitTime: "0",
    contentBasedDeduplication: false,
    highThroughput: false,
    deduplicationScope: "queue",
    throughputLimit: "perQueue",
    sse: "sqs",
    kmsKey: "alias/aws/sqs",
    dataKeyReuse: { value: "5", unit: "minutes" },
    policyMode: "basic",
    send: { who: "owner", principals: "" },
    receive: { who: "owner", principals: "" },
    policyJson: "",
    redriveAllow: { enabled: false, permission: "allowAll", queues: [] },
    dlq: { enabled: false, arn: "", maxReceives: "10" },
    tags: [],
  };
}

const splitPrincipals = (s: string) =>
  s
    .split(/[\s,]+/)
    .map((p) => p.trim())
    .filter(Boolean);

const principalError = (list: string[], what: string) => {
  if (!list.length) return `Enter at least one AWS account ID, user ARN or role ARN that can ${what}.`;
  const bad = list.find((p) => !/^\d{12}$/.test(p) && !/^arn:aws:iam::\d{12}:(root|user\/.+|role\/.+)$/.test(p));
  return bad ? `${bad} isn't an AWS account ID or an IAM user or role ARN.` : null;
};

const SEND_ACTIONS = ["SQS:SendMessage"];
const RECEIVE_ACTIONS = ["SQS:ChangeMessageVisibility", "SQS:DeleteMessage", "SQS:ReceiveMessage"];

/** The policy the "Basic" method builds: the owner can do anything; the chosen principals can send or receive. */
export function basicPolicy(f: QueueForm, arn: string): string {
  const statement = (sid: string, principals: string[], actions: string[]) => ({
    Sid: sid,
    Effect: "Allow",
    Principal: { AWS: principals.length === 1 ? principals[0] : principals },
    Action: actions,
    Resource: arn,
  });
  const statements = [statement("__owner_statement", [ACCOUNT], ["SQS:*"])];
  if (f.send.who === "specified") statements.push(statement("__sender_statement", splitPrincipals(f.send.principals), SEND_ACTIONS));
  if (f.receive.who === "specified") statements.push(statement("__receiver_statement", splitPrincipals(f.receive.principals), RECEIVE_ACTIONS));
  return JSON.stringify({ Version: "2012-10-17", Id: "__default_policy_ID", Statement: statements }, null, 2);
}

/** Reads a policy back into the Basic choices, or null when it isn't one the Basic method makes. */
export function parseBasicPolicy(policy: string): Pick<QueueForm, "send" | "receive"> | null {
  try {
    const p = JSON.parse(policy);
    const out: Pick<QueueForm, "send" | "receive"> = { send: { who: "owner", principals: "" }, receive: { who: "owner", principals: "" } };
    for (const s of p.Statement ?? []) {
      const principals = ([] as string[]).concat(s.Principal?.AWS ?? []).join(", ");
      if (s.Sid === "__owner_statement") continue;
      if (s.Sid === "__sender_statement") out.send = { who: "specified", principals };
      else if (s.Sid === "__receiver_statement") out.receive = { who: "specified", principals };
      else return null;
    }
    return out;
  } catch {
    return null;
  }
}

export function queueFormError(f: QueueForm, creating: boolean): string | null {
  if (creating) {
    const name = queueNameError(f.name, f.type);
    if (name) return name;
  }
  for (const key of ["visibility", "retention", "delay"] as const) {
    const e = durationError(f[key], LIMITS[key]);
    if (e) return e;
  }
  if (!/^\d+$/.test(f.maxSize) || Number(f.maxSize) < 1 || Number(f.maxSize) > 1024) return "Maximum message size must be between 1 KiB and 1024 KiB.";
  if (!/^\d+$/.test(f.waitTime) || Number(f.waitTime) > 20) return "Receive message wait time must be between 0 and 20 seconds.";
  if (f.sse === "kms") {
    if (!f.kmsKey.trim()) return "Choose or enter an AWS KMS key.";
    const e = durationError(f.dataKeyReuse, LIMITS.dataKeyReuse);
    if (e) return e;
  }
  if (f.policyMode === "basic") {
    if (f.send.who === "specified") {
      const e = principalError(splitPrincipals(f.send.principals), "send messages");
      if (e) return e;
    }
    if (f.receive.who === "specified") {
      const e = principalError(splitPrincipals(f.receive.principals), "receive messages");
      if (e) return e;
    }
  } else {
    try {
      const p = JSON.parse(f.policyJson);
      if (!p || typeof p !== "object" || !Array.isArray(p.Statement)) return "The access policy must be a JSON object with a Statement list.";
    } catch {
      return "The access policy isn't valid JSON.";
    }
  }
  if (f.redriveAllow.enabled && f.redriveAllow.permission === "byQueue") {
    const queues = f.redriveAllow.queues.filter(Boolean);
    if (!queues.length || queues.length > 10) return "Choose 1 to 10 source queues for the redrive allow policy.";
  }
  if (f.dlq.enabled) {
    if (!f.dlq.arn) return "Choose a dead-letter queue.";
    if (f.dlq.arn.endsWith(".fifo") !== (f.type === "fifo")) return "The dead-letter queue must be the same type as this queue (standard or FIFO).";
    if (!/^\d+$/.test(f.dlq.maxReceives) || Number(f.dlq.maxReceives) < 1 || Number(f.dlq.maxReceives) > 1000) return "Maximum receives must be between 1 and 1000.";
  }
  const keys = new Set<string>();
  for (const t of f.tags) {
    if (!t.key) return "Enter a key for each tag, or remove the empty tag.";
    if (keys.has(t.key)) return `The tag key ${t.key} is used more than once.`;
    keys.add(t.key);
  }
  if (f.tags.length > 50) return "A queue can have at most 50 tags.";
  return null;
}

/**
 * The queue attributes for the form. On create, FifoQueue is included; on edit, attributes that
 * the form turns off are sent empty, which removes them.
 */
export function queueAttributes(f: QueueForm, arn: string, creating: boolean): Record<string, string> {
  const a: Record<string, string> = {
    VisibilityTimeout: String(toSeconds(f.visibility)),
    MessageRetentionPeriod: String(toSeconds(f.retention)),
    DelaySeconds: String(toSeconds(f.delay)),
    MaximumMessageSize: String(Number(f.maxSize) * 1024),
    ReceiveMessageWaitTimeSeconds: f.waitTime,
    Policy: f.policyMode === "basic" ? JSON.stringify(JSON.parse(basicPolicy(f, arn))) : JSON.stringify(JSON.parse(f.policyJson)),
  };
  if (f.type === "fifo") {
    if (creating) a.FifoQueue = "true";
    a.ContentBasedDeduplication = String(f.contentBasedDeduplication);
    a.DeduplicationScope = f.highThroughput ? "messageGroup" : f.deduplicationScope;
    a.FifoThroughputLimit = f.highThroughput ? "perMessageGroupId" : f.throughputLimit;
  }
  if (f.sse === "kms") {
    a.KmsMasterKeyId = f.kmsKey.trim();
    a.KmsDataKeyReusePeriodSeconds = String(toSeconds(f.dataKeyReuse));
  } else {
    a.SqsManagedSseEnabled = String(f.sse === "sqs");
    if (!creating) a.KmsMasterKeyId = "";
  }
  if (f.dlq.enabled) a.RedrivePolicy = JSON.stringify({ deadLetterTargetArn: f.dlq.arn, maxReceiveCount: Number(f.dlq.maxReceives) });
  else if (!creating) a.RedrivePolicy = "";
  if (f.redriveAllow.enabled) {
    a.RedriveAllowPolicy = JSON.stringify(
      f.redriveAllow.permission === "byQueue"
        ? { redrivePermission: "byQueue", sourceQueueArns: f.redriveAllow.queues.filter(Boolean) }
        : { redrivePermission: f.redriveAllow.permission },
    );
  } else if (!creating) a.RedriveAllowPolicy = "";
  return a;
}

/** The form for an existing queue, from its attributes and tags. */
export function queueFormFrom(name: string, attributes: Record<string, string>, tags: { key: string; value: string }[]): QueueForm {
  const f = defaultQueueForm();
  const num = (k: string, fallback: number) => (attributes[k] !== undefined ? Number(attributes[k]) : fallback);
  f.type = attributes.FifoQueue === "true" ? "fifo" : "standard";
  f.name = name;
  f.visibility = fromSeconds(num("VisibilityTimeout", 30), LIMITS.visibility.units);
  f.retention = fromSeconds(num("MessageRetentionPeriod", 345600), LIMITS.retention.units);
  f.delay = fromSeconds(num("DelaySeconds", 0), LIMITS.delay.units);
  f.maxSize = String(Math.round(num("MaximumMessageSize", 1048576) / 1024));
  f.waitTime = String(num("ReceiveMessageWaitTimeSeconds", 0));
  f.contentBasedDeduplication = attributes.ContentBasedDeduplication === "true";
  f.deduplicationScope = attributes.DeduplicationScope === "messageGroup" ? "messageGroup" : "queue";
  f.throughputLimit = attributes.FifoThroughputLimit === "perMessageGroupId" ? "perMessageGroupId" : "perQueue";
  f.highThroughput = f.deduplicationScope === "messageGroup" && f.throughputLimit === "perMessageGroupId";
  if (attributes.KmsMasterKeyId) {
    f.sse = "kms";
    f.kmsKey = attributes.KmsMasterKeyId;
    f.dataKeyReuse = fromSeconds(num("KmsDataKeyReusePeriodSeconds", 300), LIMITS.dataKeyReuse.units);
  } else f.sse = attributes.SqsManagedSseEnabled === "false" ? "disabled" : "sqs";
  if (attributes.Policy) {
    const basic = parseBasicPolicy(attributes.Policy);
    if (basic) Object.assign(f, basic);
    else f.policyMode = "advanced";
    f.policyJson = JSON.stringify(JSON.parse(attributes.Policy), null, 2);
  }
  if (attributes.RedrivePolicy) {
    try {
      const r = JSON.parse(attributes.RedrivePolicy);
      f.dlq = { enabled: true, arn: r.deadLetterTargetArn ?? "", maxReceives: String(r.maxReceiveCount ?? 10) };
    } catch {
      // Leave the dead-letter queue off when the policy can't be read.
    }
  }
  if (attributes.RedriveAllowPolicy) {
    try {
      const r = JSON.parse(attributes.RedriveAllowPolicy);
      f.redriveAllow = { enabled: true, permission: r.redrivePermission ?? "allowAll", queues: r.sourceQueueArns ?? [] };
    } catch {
      // Leave it off when the policy can't be read.
    }
  }
  f.tags = tags;
  return f;
}

// ---------- Messages ----------

export type AttributeType = "String" | "Number" | "Binary";

export interface MessageAttributeInput {
  name: string;
  type: AttributeType;
  value: string;
}

export interface SendInput {
  body: string;
  delaySeconds?: number;
  groupId?: string;
  deduplicationId?: string;
  attributes: MessageAttributeInput[];
}

export interface ReceivedMessage {
  id: string;
  receiptHandle: string;
  body: string;
  md5: string;
  sentAt?: string;
  firstReceivedAt?: string;
  receiveCount: number;
  size: number;
  senderId?: string;
  groupId?: string;
  deduplicationId?: string;
  sequenceNumber?: string;
  attributes: { name: string; type: string; value: string }[];
}

export const utf8Size = (s: string) => new TextEncoder().encode(s).length;

export function sendError(m: SendInput, queue: { type: QueueType; contentBasedDeduplication: boolean; maxSizeBytes: number }): string | null {
  if (!m.body) return "Enter a message body.";
  const attributesSize = m.attributes.reduce((n, a) => n + utf8Size(a.name) + utf8Size(a.type) + utf8Size(a.value), 0);
  if (utf8Size(m.body) + attributesSize > queue.maxSizeBytes) return `The message, with its attributes, can be at most ${Math.round(queue.maxSizeBytes / 1024)} KiB.`;
  if (queue.type === "fifo") {
    if (!m.groupId) return "Enter a message group ID.";
    if (!/^[\x21-\x7E]{1,128}$/.test(m.groupId)) return "Message group IDs are 1 to 128 printable characters, without spaces.";
    if (!m.deduplicationId && !queue.contentBasedDeduplication) return "Enter a message deduplication ID, or turn on content-based deduplication for the queue.";
    if (m.deduplicationId && !/^[\x21-\x7E]{1,128}$/.test(m.deduplicationId)) return "Message deduplication IDs are 1 to 128 printable characters, without spaces.";
  } else if (m.delaySeconds !== undefined && (m.delaySeconds < 0 || m.delaySeconds > 900)) return "Delivery delay must be between 0 seconds and 15 minutes.";
  if (m.attributes.length > 10) return "A message can have at most 10 attributes.";
  const names = new Set<string>();
  for (const a of m.attributes) {
    if (!/^[A-Za-z0-9_.-]{1,256}$/.test(a.name) || a.name.startsWith(".") || a.name.endsWith(".") || a.name.includes("..")) {
      return "Attribute names use letters, numbers, _ - and ., up to 256 characters, and can't start or end with a period.";
    }
    if (/^(aws\.|amazon\.)/i.test(a.name)) return "Attribute names can't start with AWS. or Amazon.";
    if (names.has(a.name)) return `The attribute ${a.name} is used more than once.`;
    names.add(a.name);
    if (!a.value) return `Enter a value for the attribute ${a.name}.`;
    if (a.type === "Number" && !/^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(a.value)) return `The attribute ${a.name} must be a number.`;
    if (a.type === "Binary" && !/^[A-Za-z0-9+/]+={0,2}$/.test(a.value)) return `The Binary attribute ${a.name} must be Base64-encoded.`;
  }
  return null;
}

// ---------- Redrive, subscriptions, triggers ----------

export interface MoveTask {
  taskHandle?: string;
  status: string;
  sourceArn: string;
  destinationArn?: string;
  maxPerSecond?: number;
  moved: number;
  toMove?: number;
  failureReason?: string;
  startedAt?: string;
}

export interface QueueSubscription {
  arn: string;
  topicArn: string;
  rawDelivery?: boolean;
}

export interface QueueTrigger {
  uuid: string;
  functionArn: string;
  state: string;
  batchSize?: number;
  lastModified?: string;
}
