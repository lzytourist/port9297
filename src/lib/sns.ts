// Amazon SNS: the topic and subscription forms, the policies they build, and the publish form.
// Shared by the pages and the API routes, so both check input the same way.

export const ACCOUNT = "000000000000";

export type TopicType = "standard" | "fifo";

export interface TopicSummary {
  name: string;
  arn: string;
  type: TopicType;
}

export interface TopicDetails extends TopicSummary {
  attributes: Record<string, string>;
  tags: { key: string; value: string }[];
}

export const topicArn = (name: string, region: string) => `arn:aws:sns:${region}:${ACCOUNT}:${name}`;
export const topicNameOf = (arn: string) => arn.split(":").pop() ?? arn;
export const topicTypeOf = (name: string): TopicType => (name.endsWith(".fifo") ? "fifo" : "standard");
export const topicHref = (name: string, tab?: string) => `/sns/topics/${encodeURIComponent(name)}${tab ? `?tab=${tab}` : ""}`;
export const subscriptionHref = (arn: string) => `/sns/subscriptions/${encodeURIComponent(arn)}`;

/** Names: up to 256 letters, numbers, hyphens and underscores; FIFO topics end in .fifo. */
export function topicNameError(name: string, type: TopicType): string | null {
  if (!name) return "Enter a topic name.";
  const base = type === "fifo" ? name.replace(/\.fifo$/, "") : name;
  if (type === "fifo" && !name.endsWith(".fifo")) return "A FIFO topic name must end with .fifo.";
  if (type === "standard" && name.endsWith(".fifo")) return "Only FIFO topic names can end with .fifo.";
  if (!base || !/^[A-Za-z0-9_-]+$/.test(base)) return "Use only letters, numbers, hyphens (-) and underscores (_).";
  if (name.length > 256) return "A topic name can have up to 256 characters.";
  return null;
}

// ---------- Topic form ----------

export type PublishWho = "owner" | "everyone" | "specified";
export type SubscribeWho = PublishWho | "endpoints";

export const LOGGING_PROTOCOLS = [
  { id: "Lambda", label: "AWS Lambda" },
  { id: "SQS", label: "Amazon SQS" },
  { id: "HTTP", label: "HTTP/S" },
  { id: "Application", label: "Platform application endpoint" },
  { id: "Firehose", label: "Amazon Data Firehose" },
] as const;
export type LoggingProtocol = (typeof LOGGING_PROTOCOLS)[number]["id"];

export const BACKOFF_FUNCTIONS = ["linear", "arithmetic", "geometric", "exponential"] as const;
export const CONTENT_TYPES = ["text/plain; charset=UTF-8", "application/json; charset=UTF-8", "application/xml; charset=UTF-8", "text/html; charset=UTF-8"] as const;

export interface DeliveryForm {
  retries: string;
  noDelayRetries: string;
  minDelay: string;
  minDelayRetries: string;
  maxDelay: string;
  maxDelayRetries: string;
  maxReceiveRate: string;
  backoff: (typeof BACKOFF_FUNCTIONS)[number];
  overrideSubscriptions: boolean;
  contentType: string;
}

export interface TopicForm {
  type: TopicType;
  name: string;
  displayName: string;
  contentBasedDeduplication: boolean;
  throughputScope: "Topic" | "MessageGroup";
  encryption: boolean;
  kmsKey: string;
  policyMode: "basic" | "advanced";
  publish: { who: PublishWho; principals: string };
  subscribe: { who: SubscribeWho; principals: string; endpoints: string };
  policyJson: string;
  delivery: DeliveryForm;
  logging: { protocols: LoggingProtocol[]; sampleRate: string; successRole: string; failureRole: string };
  tracing: boolean;
  archive: { enabled: boolean; days: string };
  tags: { key: string; value: string }[];
}

export const defaultDelivery = (): DeliveryForm => ({
  retries: "3",
  noDelayRetries: "0",
  minDelay: "20",
  minDelayRetries: "0",
  maxDelay: "20",
  maxDelayRetries: "0",
  maxReceiveRate: "",
  backoff: "linear",
  overrideSubscriptions: false,
  contentType: "text/plain; charset=UTF-8",
});

export const defaultTopicForm = (): TopicForm => ({
  type: "standard",
  name: "",
  displayName: "",
  contentBasedDeduplication: false,
  throughputScope: "Topic",
  encryption: false,
  kmsKey: "alias/aws/sns",
  policyMode: "basic",
  publish: { who: "owner", principals: "" },
  subscribe: { who: "owner", principals: "", endpoints: "" },
  policyJson: "",
  delivery: defaultDelivery(),
  logging: { protocols: [], sampleRate: "", successRole: "", failureRole: "" },
  tracing: false,
  archive: { enabled: false, days: "30" },
  tags: [],
});

const OWNER_ACTIONS = [
  "SNS:GetTopicAttributes",
  "SNS:SetTopicAttributes",
  "SNS:AddPermission",
  "SNS:RemovePermission",
  "SNS:DeleteTopic",
  "SNS:Subscribe",
  "SNS:ListSubscriptionsByTopic",
  "SNS:Publish",
];

const list = (s: string) =>
  s
    .split(/[\s,]+/)
    .map((x) => x.trim())
    .filter(Boolean);

/** The access policy the Basic choices make: the owner statement, then one for publishers and one for subscribers. */
export function basicTopicPolicy(f: Pick<TopicForm, "publish" | "subscribe">, arn: string): string {
  const statements: Record<string, unknown>[] = [
    {
      Sid: "__default_statement_ID",
      Effect: "Allow",
      Principal: { AWS: "*" },
      Action: OWNER_ACTIONS,
      Resource: arn,
      Condition: { StringEquals: { "AWS:SourceOwner": ACCOUNT } },
    },
  ];
  const principal = (s: string) => {
    const p = list(s);
    return { AWS: p.length === 1 ? p[0] : p };
  };
  if (f.publish.who === "everyone") statements.push({ Sid: "__console_pub_0", Effect: "Allow", Principal: { AWS: "*" }, Action: "SNS:Publish", Resource: arn });
  if (f.publish.who === "specified") statements.push({ Sid: "__console_pub_0", Effect: "Allow", Principal: principal(f.publish.principals), Action: "SNS:Publish", Resource: arn });
  if (f.subscribe.who === "everyone") statements.push({ Sid: "__console_sub_0", Effect: "Allow", Principal: { AWS: "*" }, Action: "SNS:Subscribe", Resource: arn });
  if (f.subscribe.who === "specified") statements.push({ Sid: "__console_sub_0", Effect: "Allow", Principal: principal(f.subscribe.principals), Action: "SNS:Subscribe", Resource: arn });
  if (f.subscribe.who === "endpoints")
    statements.push({
      Sid: "__console_sub_0",
      Effect: "Allow",
      Principal: { AWS: "*" },
      Action: "SNS:Subscribe",
      Resource: arn,
      Condition: { StringLike: { "SNS:Endpoint": list(f.subscribe.endpoints) } },
    });
  return JSON.stringify({ Version: "2008-10-17", Id: "__default_policy_ID", Statement: statements }, null, 2);
}

interface Statement {
  Sid?: string;
  Principal?: { AWS?: string | string[] };
  Condition?: { StringLike?: { "SNS:Endpoint"?: string | string[] } };
}

/** The Basic choices that make this policy, or null if it's anything else (then the form shows Advanced). */
export function parseBasicTopicPolicy(policy: string, arn: string): Pick<TopicForm, "publish" | "subscribe"> | null {
  let doc: { Statement?: Statement[] };
  try {
    doc = JSON.parse(policy);
  } catch {
    return null;
  }
  const s = doc.Statement ?? [];
  const pub = s.find((x) => x.Sid === "__console_pub_0");
  const sub = s.find((x) => x.Sid === "__console_sub_0");
  const arr = (v?: string | string[]) => (Array.isArray(v) ? v : v ? [v] : []);
  const publish: TopicForm["publish"] = !pub
    ? { who: "owner", principals: "" }
    : arr(pub.Principal?.AWS).join() === "*"
      ? { who: "everyone", principals: "" }
      : { who: "specified", principals: arr(pub.Principal?.AWS).join(", ") };
  const endpoints = arr(sub?.Condition?.StringLike?.["SNS:Endpoint"]);
  const subscribe: TopicForm["subscribe"] = !sub
    ? { who: "owner", principals: "", endpoints: "" }
    : endpoints.length
      ? { who: "endpoints", principals: "", endpoints: endpoints.join(", ") }
      : arr(sub.Principal?.AWS).join() === "*"
        ? { who: "everyone", principals: "", endpoints: "" }
        : { who: "specified", principals: arr(sub.Principal?.AWS).join(", "), endpoints: "" };
  const rebuilt = basicTopicPolicy({ publish, subscribe }, arn);
  return JSON.stringify(JSON.parse(rebuilt)) === JSON.stringify(doc) ? { publish, subscribe } : null;
}

const int = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s) : NaN);
const isDefaultDelivery = (d: DeliveryForm) => JSON.stringify(d) === JSON.stringify(defaultDelivery());

export function deliveryError(d: DeliveryForm): string | null {
  const [retries, noDelay, minDelay, minRetries, maxDelay, maxRetries] = [d.retries, d.noDelayRetries, d.minDelay, d.minDelayRetries, d.maxDelay, d.maxDelayRetries].map(int);
  if ([retries, noDelay, minDelay, minRetries, maxDelay, maxRetries].some(Number.isNaN)) return "Delivery policy: enter whole numbers.";
  if (retries > 100) return "Delivery policy: the number of retries can be up to 100.";
  if (noDelay + minRetries + maxRetries > retries) return "Delivery policy: retries without delay, at the minimum delay and at the maximum delay can't add up to more than the number of retries.";
  if (minDelay < 1 || minDelay > maxDelay) return "Delivery policy: the minimum delay should be between 1 second and the maximum delay.";
  if (maxDelay > 3600) return "Delivery policy: the maximum delay can be up to 3,600 seconds.";
  if (d.maxReceiveRate && !(int(d.maxReceiveRate) >= 1)) return "Delivery policy: the maximum receive rate should be at least 1 per second.";
  return null;
}

export function deliveryPolicy(d: DeliveryForm): string {
  return JSON.stringify({
    http: {
      defaultHealthyRetryPolicy: {
        numRetries: int(d.retries),
        numNoDelayRetries: int(d.noDelayRetries),
        minDelayTarget: int(d.minDelay),
        numMinDelayRetries: int(d.minDelayRetries),
        maxDelayTarget: int(d.maxDelay),
        numMaxDelayRetries: int(d.maxDelayRetries),
        backoffFunction: d.backoff,
      },
      disableSubscriptionOverrides: d.overrideSubscriptions,
      ...(d.maxReceiveRate ? { defaultThrottlePolicy: { maxReceivesPerSecond: int(d.maxReceiveRate) } } : {}),
      defaultRequestPolicy: { headerContentType: d.contentType },
    },
  });
}

export function deliveryFrom(policy?: string): DeliveryForm {
  const d = defaultDelivery();
  if (!policy) return d;
  try {
    const h = JSON.parse(policy).http ?? {};
    const r = h.defaultHealthyRetryPolicy ?? {};
    const s = (v: unknown, fallback: string) => (typeof v === "number" ? String(v) : fallback);
    return {
      retries: s(r.numRetries, d.retries),
      noDelayRetries: s(r.numNoDelayRetries, d.noDelayRetries),
      minDelay: s(r.minDelayTarget, d.minDelay),
      minDelayRetries: s(r.numMinDelayRetries, d.minDelayRetries),
      maxDelay: s(r.maxDelayTarget, d.maxDelay),
      maxDelayRetries: s(r.numMaxDelayRetries, d.maxDelayRetries),
      maxReceiveRate: s(h.defaultThrottlePolicy?.maxReceivesPerSecond, ""),
      backoff: BACKOFF_FUNCTIONS.includes(r.backoffFunction) ? r.backoffFunction : d.backoff,
      overrideSubscriptions: h.disableSubscriptionOverrides === true,
      contentType: typeof h.defaultRequestPolicy?.headerContentType === "string" ? h.defaultRequestPolicy.headerContentType : d.contentType,
    };
  } catch {
    return d;
  }
}

const isRoleArn = (s: string) => /^arn:aws:iam::\d{12}:role\/.+/.test(s);

export function topicFormError(f: TopicForm, creating: boolean): string | null {
  if (creating) {
    const n = topicNameError(f.name, f.type);
    if (n) return n;
  }
  if (f.displayName.length > 100) return "A display name can have up to 100 characters.";
  if (f.encryption && !f.kmsKey.trim()) return "Choose a KMS key.";
  if (f.policyMode === "advanced") {
    try {
      const doc = JSON.parse(f.policyJson);
      if (!doc || typeof doc !== "object" || Array.isArray(doc)) return "The access policy must be a JSON object.";
    } catch {
      return "The access policy isn't valid JSON.";
    }
  } else {
    if (f.publish.who === "specified" && !list(f.publish.principals).length) return "Enter who can publish messages to the topic.";
    if (f.subscribe.who === "specified" && !list(f.subscribe.principals).length) return "Enter who can subscribe to the topic.";
    if (f.subscribe.who === "endpoints" && !list(f.subscribe.endpoints).length) return "Enter the endpoints that can subscribe to the topic.";
  }
  const d = deliveryError(f.delivery);
  if (d) return d;
  if (f.logging.protocols.length) {
    const rate = int(f.logging.sampleRate);
    if (f.logging.sampleRate && !(rate >= 0 && rate <= 100)) return "Delivery status logging: the success sample rate should be between 0 and 100%.";
    if (!isRoleArn(f.logging.successRole) || !isRoleArn(f.logging.failureRole)) return "Delivery status logging: choose an IAM role for successful and for failed deliveries.";
  }
  if (f.type === "fifo" && f.archive.enabled && !(int(f.archive.days) >= 1 && int(f.archive.days) <= 365)) return "Archive policy: the retention period should be between 1 and 365 days.";
  if (f.tags.some((t) => !t.key.trim())) return "Enter a key for each tag.";
  if (new Set(f.tags.map((t) => t.key)).size !== f.tags.length) return "Each tag key can be used only once.";
  return null;
}

/**
 * The topic's attributes for this form. On create, attributes left at their defaults are left out.
 * On edit, every attribute the form controls is given, with "" where it's turned off; the
 * service sends only those that changed.
 */
export function topicAttributes(f: TopicForm, arn: string, creating: boolean): Record<string, string> {
  const a: Record<string, string> = {};
  const put = (k: string, v: string, isDefault: boolean) => {
    if (!creating || !isDefault) a[k] = v;
  };
  if (creating && f.type === "fifo") a.FifoTopic = "true";
  put("DisplayName", f.displayName, !f.displayName);
  if (f.type === "fifo") {
    a.ContentBasedDeduplication = String(f.contentBasedDeduplication);
    put("FifoThroughputScope", f.throughputScope, f.throughputScope === "Topic");
    put("ArchivePolicy", f.archive.enabled ? JSON.stringify({ MessageRetentionPeriod: String(int(f.archive.days)) }) : "{}", !f.archive.enabled);
  }
  put("KmsMasterKeyId", f.encryption ? f.kmsKey.trim() : "", !f.encryption);
  a.Policy = f.policyMode === "advanced" ? f.policyJson : basicTopicPolicy(f, arn);
  put("DeliveryPolicy", isDefaultDelivery(f.delivery) ? "" : deliveryPolicy(f.delivery), isDefaultDelivery(f.delivery));
  for (const { id } of LOGGING_PROTOCOLS) {
    const on = f.logging.protocols.includes(id);
    put(`${id}SuccessFeedbackRoleArn`, on ? f.logging.successRole : "", !on);
    put(`${id}FailureFeedbackRoleArn`, on ? f.logging.failureRole : "", !on);
    put(`${id}SuccessFeedbackSampleRate`, on && f.logging.sampleRate ? String(int(f.logging.sampleRate)) : "", !on || !f.logging.sampleRate);
  }
  put("TracingConfig", f.tracing ? "Active" : "PassThrough", !f.tracing);
  return a;
}

/** The Edit topic form for a topic's current attributes and tags. */
export function topicFormFrom(name: string, a: Record<string, string>, tags: { key: string; value: string }[]): TopicForm {
  const d = defaultTopicForm();
  const arn = a.TopicArn ?? "";
  const basic = a.Policy ? parseBasicTopicPolicy(a.Policy, arn) : { publish: d.publish, subscribe: d.subscribe };
  let archiveDays = "";
  try {
    archiveDays = a.ArchivePolicy ? (JSON.parse(a.ArchivePolicy).MessageRetentionPeriod ?? "") : "";
  } catch {
    archiveDays = "";
  }
  const logged = LOGGING_PROTOCOLS.map((p) => p.id).filter((id) => a[`${id}SuccessFeedbackRoleArn`] || a[`${id}FailureFeedbackRoleArn`]);
  const first = logged[0];
  let policyJson = "";
  if (a.Policy) {
    try {
      policyJson = JSON.stringify(JSON.parse(a.Policy), null, 2);
    } catch {
      policyJson = a.Policy;
    }
  }
  return {
    ...d,
    type: a.FifoTopic === "true" ? "fifo" : topicTypeOf(name),
    name,
    displayName: a.DisplayName ?? "",
    contentBasedDeduplication: a.ContentBasedDeduplication === "true",
    throughputScope: a.FifoThroughputScope === "MessageGroup" ? "MessageGroup" : "Topic",
    encryption: !!a.KmsMasterKeyId,
    kmsKey: a.KmsMasterKeyId || d.kmsKey,
    policyMode: basic ? "basic" : "advanced",
    publish: basic?.publish ?? d.publish,
    subscribe: basic?.subscribe ?? d.subscribe,
    policyJson,
    delivery: deliveryFrom(a.DeliveryPolicy),
    logging: first
      ? { protocols: logged, sampleRate: a[`${first}SuccessFeedbackSampleRate`] ?? "", successRole: a[`${first}SuccessFeedbackRoleArn`] ?? "", failureRole: a[`${first}FailureFeedbackRoleArn`] ?? "" }
      : d.logging,
    tracing: a.TracingConfig === "Active",
    archive: archiveDays ? { enabled: true, days: archiveDays } : d.archive,
    tags,
  };
}

// ---------- Subscriptions ----------

export const PROTOCOLS = [
  { value: "firehose", label: "Amazon Data Firehose" },
  { value: "sqs", label: "Amazon SQS" },
  { value: "lambda", label: "AWS Lambda" },
  { value: "email", label: "Email" },
  { value: "email-json", label: "Email-JSON" },
  { value: "http", label: "HTTP" },
  { value: "https", label: "HTTPS" },
  { value: "application", label: "Platform application endpoint" },
  { value: "sms", label: "SMS" },
] as const;
export type Protocol = (typeof PROTOCOLS)[number]["value"];
export const protocolLabel = (p: string) => PROTOCOLS.find((x) => x.value === p)?.label ?? p;
/** Protocols that can deliver the raw message instead of the JSON envelope. */
export const RAW_PROTOCOLS: readonly string[] = ["sqs", "http", "https", "firehose"];
/** Protocols whose subscriptions wait for the endpoint to confirm them. */
export const CONFIRMED_BY_ENDPOINT: readonly string[] = ["http", "https", "email", "email-json"];

export interface SubscriptionSummary {
  arn: string;
  id: string;
  topicArn: string;
  protocol: string;
  endpoint: string;
  status: "Confirmed" | "Pending confirmation";
}

export interface SubscriptionDetails extends SubscriptionSummary {
  attributes: Record<string, string>;
}

export const subscriptionKey = (s: SubscriptionSummary) => `${s.arn}|${s.topicArn}|${s.protocol}|${s.endpoint}`;

export interface SubscriptionForm {
  topicArn: string;
  protocol: Protocol;
  endpoint: string;
  firehoseRole: string;
  rawDelivery: boolean;
  filter: { enabled: boolean; scope: "MessageAttributes" | "MessageBody"; json: string };
  dlq: { enabled: boolean; arn: string };
}

export const defaultSubscriptionForm = (topicArn = ""): SubscriptionForm => ({
  topicArn,
  protocol: "sqs",
  endpoint: "",
  firehoseRole: "",
  rawDelivery: false,
  filter: { enabled: false, scope: "MessageAttributes", json: "" },
  dlq: { enabled: false, arn: "" },
});

const TOPIC_ARN = /^arn:aws:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9_-]+(\.fifo)?$/;

export function endpointError(protocol: string, endpoint: string): string | null {
  const e = endpoint.trim();
  switch (protocol) {
    case "sqs":
      return /^arn:aws:sqs:[a-z0-9-]+:\d{12}:.+/.test(e) ? null : "Choose an Amazon SQS queue, or enter its ARN.";
    case "lambda":
      return /^arn:aws:lambda:[a-z0-9-]+:\d{12}:function:.+/.test(e) ? null : "Choose a Lambda function, or enter its ARN.";
    case "firehose":
      return /^arn:aws:firehose:[a-z0-9-]+:\d{12}:deliverystream\/.+/.test(e) ? null : "Enter the ARN of a Firehose stream.";
    case "email":
    case "email-json":
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? null : "Enter an email address.";
    case "http":
      return /^http:\/\/\S+$/.test(e) ? null : "Enter a URL that starts with http://.";
    case "https":
      return /^https:\/\/\S+$/.test(e) ? null : "Enter a URL that starts with https://.";
    case "sms":
      return /^\+?[1-9]\d{5,14}$/.test(e) ? null : "Enter a phone number in E.164 format, such as +12065550100.";
    case "application":
      return /^arn:aws:sns:[a-z0-9-]+:\d{12}:endpoint\/.+/.test(e) ? null : "Enter the ARN of a platform application endpoint.";
    default:
      return "Choose a protocol.";
  }
}

export function subscriptionFormError(f: SubscriptionForm, creating: boolean): string | null {
  if (creating) {
    if (!TOPIC_ARN.test(f.topicArn)) return "Choose a topic.";
    const fifo = f.topicArn.endsWith(".fifo");
    if (fifo && f.protocol !== "sqs") return "A FIFO topic can deliver only to Amazon SQS queues.";
    const e = endpointError(f.protocol, f.endpoint);
    if (e) return e;
    if (fifo && !f.endpoint.endsWith(".fifo")) return "A FIFO topic can deliver only to FIFO queues.";
    if (f.protocol === "firehose" && !isRoleArn(f.firehoseRole)) return "Enter the ARN of the role that lets Amazon SNS write to the Firehose stream.";
  }
  if (f.filter.enabled) {
    try {
      const doc = JSON.parse(f.filter.json);
      if (!doc || typeof doc !== "object" || Array.isArray(doc) || !Object.keys(doc).length) return "The filter policy must be a JSON object with at least one key.";
    } catch {
      return "The filter policy isn't valid JSON.";
    }
  }
  if (f.dlq.enabled) {
    if (!/^arn:aws:sqs:[a-z0-9-]+:\d{12}:.+/.test(f.dlq.arn)) return "Choose an Amazon SQS queue for the dead-letter queue.";
    if (f.topicArn.endsWith(".fifo") !== f.dlq.arn.endsWith(".fifo")) return f.topicArn.endsWith(".fifo") ? "A FIFO topic's dead-letter queue must be a FIFO queue." : "A standard topic's dead-letter queue must be a standard queue.";
  }
  return null;
}

/** The subscription's attributes for this form. On edit, every attribute the form controls is given ("" when off). */
export function subscriptionAttributes(f: SubscriptionForm, creating: boolean): Record<string, string> {
  const a: Record<string, string> = {};
  if (RAW_PROTOCOLS.includes(f.protocol) && (f.rawDelivery || !creating)) a.RawMessageDelivery = String(f.rawDelivery);
  if (f.filter.enabled) {
    a.FilterPolicyScope = f.filter.scope;
    a.FilterPolicy = f.filter.json;
  } else if (!creating) a.FilterPolicy = "";
  if (f.dlq.enabled) a.RedrivePolicy = JSON.stringify({ deadLetterTargetArn: f.dlq.arn });
  else if (!creating) a.RedrivePolicy = "";
  if (creating && f.protocol === "firehose") a.SubscriptionRoleArn = f.firehoseRole;
  return a;
}

export function subscriptionFormFrom(s: SubscriptionDetails): SubscriptionForm {
  const a = s.attributes;
  let dlq = "";
  try {
    dlq = a.RedrivePolicy ? (JSON.parse(a.RedrivePolicy).deadLetterTargetArn ?? "") : "";
  } catch {
    dlq = "";
  }
  let filter = "";
  try {
    filter = a.FilterPolicy ? JSON.stringify(JSON.parse(a.FilterPolicy), null, 2) : "";
  } catch {
    filter = a.FilterPolicy ?? "";
  }
  return {
    topicArn: s.topicArn,
    protocol: (PROTOCOLS.find((p) => p.value === s.protocol)?.value ?? "sqs") as Protocol,
    endpoint: s.endpoint,
    firehoseRole: a.SubscriptionRoleArn ?? "",
    rawDelivery: a.RawMessageDelivery === "true",
    filter: { enabled: !!filter, scope: a.FilterPolicyScope === "MessageBody" ? "MessageBody" : "MessageAttributes", json: filter },
    dlq: { enabled: !!dlq, arn: dlq },
  };
}

/** The topic ARN and token in the link a confirmation message carries (its SubscribeURL). */
export function parseConfirmationUrl(url: string): { topicArn: string; token: string } | null {
  try {
    const u = new URL(url.trim());
    const topicArn = u.searchParams.get("TopicArn") ?? "";
    const token = u.searchParams.get("Token") ?? "";
    return TOPIC_ARN.test(topicArn) && token ? { topicArn, token } : null;
  } catch {
    return null;
  }
}

// ---------- Publish message ----------

export type PublishAttributeType = "String" | "String.Array" | "Number" | "Binary";

export interface PublishInput {
  subject: string;
  groupId: string;
  deduplicationId: string;
  bodyMode: "identical" | "custom";
  body: string;
  attributes: { name: string; type: PublishAttributeType; value: string }[];
}

export const defaultPublishInput = (): PublishInput => ({ subject: "", groupId: "", deduplicationId: "", bodyMode: "identical", body: "", attributes: [] });

/** The starting JSON for "Custom payload for each delivery protocol". */
export const CUSTOM_PAYLOAD_TEMPLATE = JSON.stringify(
  {
    default: "Sample fallback message",
    email: "Sample message for email endpoints",
    sqs: "Sample message for Amazon SQS endpoints",
    lambda: "Sample message for AWS Lambda endpoints",
    http: "Sample message for HTTP endpoints",
    https: "Sample message for HTTPS endpoints",
    sms: "Sample message for SMS endpoints",
    firehose: "Sample message for Amazon Data Firehose endpoints",
  },
  null,
  2,
);

export const utf8Size = (s: string) => new TextEncoder().encode(s).length;
export const MAX_MESSAGE_BYTES = 256 * 1024;

export function publishError(m: PublishInput, topic: { type: TopicType; contentBasedDeduplication: boolean }): string | null {
  if (!m.body) return "Enter a message body.";
  if (m.bodyMode === "custom") {
    let doc: unknown;
    try {
      doc = JSON.parse(m.body);
    } catch {
      return "The custom payload isn't valid JSON.";
    }
    if (!doc || typeof doc !== "object" || Array.isArray(doc)) return "The custom payload must be a JSON object.";
    const o = doc as Record<string, unknown>;
    if (typeof o.default !== "string") return 'The custom payload needs a "default" key with a string message, used for protocols without their own key.';
    if (Object.values(o).some((v) => typeof v !== "string")) return "Each protocol's message in the custom payload must be a string.";
  }
  if (m.subject.length > 100) return "A subject can have up to 100 characters.";
  if (/[\r\n]/.test(m.subject)) return "A subject can't contain line breaks.";
  if (topic.type === "fifo") {
    if (!m.groupId.trim()) return "Enter a message group ID: FIFO topics need one for each message.";
    if (!m.deduplicationId.trim() && !topic.contentBasedDeduplication) return "Enter a message deduplication ID, or turn on content-based message deduplication for the topic.";
  }
  if (m.groupId.length > 128 || m.deduplicationId.length > 128) return "Message group and deduplication IDs can have up to 128 characters.";
  if (m.attributes.length > 10) return "A message can have up to 10 attributes.";
  const names = new Set<string>();
  for (const a of m.attributes) {
    if (!a.name.trim()) return "Enter a name for each message attribute.";
    if (names.has(a.name)) return `The attribute name ${a.name} is used more than once.`;
    names.add(a.name);
    if (!a.value) return `Enter a value for the attribute ${a.name}.`;
    if (a.type === "Number" && !Number.isFinite(Number(a.value))) return `The attribute ${a.name} must be a number.`;
    if (a.type === "String.Array") {
      try {
        if (!Array.isArray(JSON.parse(a.value))) throw new Error();
      } catch {
        return `The attribute ${a.name} must be a JSON array, such as ["soccer", "rugby"].`;
      }
    }
  }
  const size = utf8Size(m.body) + m.attributes.reduce((n, a) => n + utf8Size(a.name) + utf8Size(a.type) + utf8Size(a.value), 0);
  if (size > MAX_MESSAGE_BYTES) return "The message, with its attributes, can be up to 256 KiB.";
  return null;
}
