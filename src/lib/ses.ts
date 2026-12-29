/**
 * Shared types, constants, DKIM record helpers, starter templates, and form validators
 * for Amazon Simple Email Service (SES v2). Pure functions: safe in browser and server.
 */

export interface TagPair {
  key: string;
  value: string;
}

export const SES_EVENT_TYPES = [
  "SEND",
  "REJECT",
  "BOUNCE",
  "COMPLAINT",
  "DELIVERY",
  "OPEN",
  "CLICK",
  "RENDERING_FAILURE",
  "DELIVERY_DELAY",
  "SUBSCRIPTION",
] as const;

export type SesEventType = (typeof SES_EVENT_TYPES)[number];

export const SUPPRESSION_REASONS = ["BOUNCE", "COMPLAINT"] as const;
export type SuppressionReason = (typeof SUPPRESSION_REASONS)[number];

export interface StarterEmailTemplate {
  id: string;
  label: string;
  name: string;
  subject: string;
  html: string;
  text: string;
  sampleData: string;
}

export const STARTER_EMAIL_TEMPLATES: StarterEmailTemplate[] = [
  {
    id: "welcome",
    label: "Welcome onboarding email",
    name: "welcome-user",
    subject: "Welcome to {{appName}}, {{name}}!",
    html: `<!doctype html>
<html>
  <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #16191f;">
    <h2>Welcome, {{name}}!</h2>
    <p>Your account on <strong>{{appName}}</strong> is ready.</p>
    <p><a href="{{loginUrl}}">Sign in to get started</a></p>
  </body>
</html>`,
    text: "Welcome, {{name}}!\n\nYour account on {{appName}} is ready.\nSign in: {{loginUrl}}",
    sampleData: JSON.stringify(
      {
        appName: "Port9297 Demo",
        name: "Ada Lovelace",
        loginUrl: "https://app.local/login",
      },
      null,
      2,
    ),
  },
  {
    id: "receipt",
    label: "Order receipt email",
    name: "order-receipt",
    subject: "Receipt for order #{{orderId}} ({{total}})",
    html: `<!doctype html>
<html>
  <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #16191f;">
    <h2>Thank you for your order, {{customer}}</h2>
    <p>Order <strong>#{{orderId}}</strong> totaling <strong>{{total}}</strong> has been confirmed.</p>
    <p>Status: {{status}}</p>
  </body>
</html>`,
    text: "Thank you for your order, {{customer}}.\nOrder #{{orderId}} totaling {{total}} is {{status}}.",
    sampleData: JSON.stringify(
      {
        customer: "Grace Hopper",
        orderId: "ORD-1042",
        total: "$49.00",
        status: "Confirmed",
      },
      null,
      2,
    ),
  },
];

export interface SesAccountSummary {
  productionAccessEnabled: boolean;
  sendingEnabled: boolean;
  enforcementStatus: string;
  max24HourSend: number;
  maxSendRate: number;
  sentLast24Hours: number;
  suppressionReasons: string[];
  details?: {
    mailType?: string;
    websiteUrl?: string;
    useCaseDescription?: string;
  };
}

export interface DkimRecordItem {
  name: string;
  type: "CNAME";
  value: string;
}

export interface EmailIdentitySummary {
  identity: string;
  identityType: "DOMAIN" | "EMAIL_ADDRESS" | "MANAGED_DOMAIN" | string;
  sendingEnabled: boolean;
  verificationStatus: string;
}

export interface EmailIdentityDetails extends EmailIdentitySummary {
  arn: string;
  verifiedForSendingStatus: boolean;
  dkimSigningEnabled: boolean;
  dkimStatus: string;
  dkimTokens: string[];
  dkimRecords: DkimRecordItem[];
  matchedZoneId?: string;
  matchedZoneName?: string;
  feedbackForwardingStatus: boolean;
  configurationSetName?: string;
  tags: TagPair[];
}

export interface EmailTemplateItem {
  name: string;
  subject: string;
  html: string;
  text: string;
  createdAt?: string;
}

export type EventDestinationKind = "sns" | "eventbridge" | "firehose" | "cloudwatch" | "pinpoint" | "other";

export interface EventDestinationItem {
  name: string;
  enabled: boolean;
  matchingEventTypes: string[];
  kind: EventDestinationKind;
  snsTopicArn?: string;
  eventBusArn?: string;
  firehoseDeliveryStreamArn?: string;
  firehoseIamRoleArn?: string;
}

export interface ConfigurationSetItem {
  name: string;
  arn: string;
  sendingEnabled: boolean;
  reputationMetricsEnabled: boolean;
  suppressionReasons: string[];
  eventDestinations: EventDestinationItem[];
  tags: TagPair[];
}

export interface SuppressedDestinationItem {
  emailAddress: string;
  reason: string;
  lastUpdateTime?: string;
}

export interface ContactTopicDef {
  topicName: string;
  displayName: string;
  description?: string;
  defaultSubscriptionStatus: "OPT_IN" | "OPT_OUT";
}

export interface ContactListItem {
  name: string;
  description?: string;
  topics: ContactTopicDef[];
  createdAt?: string;
  lastUpdatedAt?: string;
}

export interface ContactItem {
  emailAddress: string;
  unsubscribeAll: boolean;
  topicPreferences: { topicName: string; subscriptionStatus: "OPT_IN" | "OPT_OUT" }[];
  lastUpdatedAt?: string;
}

/**
 * Builds the 3 Easy DKIM CNAME records for a verified SES domain identity.
 */
export function buildDkimRecords(domain: string, tokens: string[]): DkimRecordItem[] {
  const cleanDomain = domain.trim().toLowerCase().replace(/\.$/, "");
  if (!cleanDomain) return [];
  return tokens
    .map((t) => t.trim())
    .filter(Boolean)
    .map((token) => ({
      name: `${token}._domainkey.${cleanDomain}.`,
      type: "CNAME" as const,
      value: `${token}.dkim.amazonses.com.`,
    }));
}

export function sesVerificationIndicator(status: string): {
  type: "success" | "pending" | "warning" | "error" | "stopped";
  label: string;
} {
  const s = (status || "").toUpperCase();
  if (s === "SUCCESS" || s === "VERIFIED") return { type: "success", label: "Verified" };
  if (s === "PENDING" || s === "NOT_STARTED") return { type: "pending", label: s === "NOT_STARTED" ? "Not started" : "Pending" };
  if (s === "TEMPORARY_FAILURE") return { type: "warning", label: "Temporary failure" };
  if (s === "FAILED") return { type: "error", label: "Failed" };
  return { type: "stopped", label: status || "Unknown" };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const NAME_RE = /^[a-zA-Z0-9_-]{1,64}$/;

export function isValidEmailAddress(email: string): boolean {
  const clean = email.trim();
  return clean.length > 3 && clean.length <= 320 && EMAIL_RE.test(clean);
}

export function isValidSesDomain(domain: string): boolean {
  const clean = domain.trim().replace(/\.$/, "");
  return clean.length > 0 && clean.length <= 253 && DOMAIN_RE.test(clean);
}

export function identityFormError(input: { identity: string; kind?: "DOMAIN" | "EMAIL_ADDRESS" }): string | null {
  const value = input.identity.trim();
  if (!value) {
    return input.kind === "EMAIL_ADDRESS"
      ? "Enter an email address (for example, noreply@example.com)."
      : "Enter a domain name or email address.";
  }
  if (input.kind === "EMAIL_ADDRESS") {
    return isValidEmailAddress(value) ? null : `"${value}" is not a valid email address.`;
  }
  if (input.kind === "DOMAIN") {
    return isValidSesDomain(value) ? null : `"${value}" is not a valid domain name (for example, example.com).`;
  }
  if (value.includes("@")) {
    return isValidEmailAddress(value) ? null : `"${value}" is not a valid email address.`;
  }
  return isValidSesDomain(value) ? null : `"${value}" must be a valid domain name or email address.`;
}

export function templateFormError(input: {
  name: string;
  subject: string;
  html: string;
  text: string;
}): string | null {
  const name = input.name.trim();
  if (!name) return "Enter a template name.";
  if (!NAME_RE.test(name)) {
    return "Template name must be 1–64 characters using letters, numbers, hyphens, or underscores.";
  }
  if (!input.subject.trim()) return "Enter a subject line for the template.";
  if (!input.html.trim() && !input.text.trim()) {
    return "Provide at least an HTML body or a plain-text body.";
  }
  return null;
}

export function configSetFormError(name: string): string | null {
  const clean = name.trim();
  if (!clean) return "Enter a configuration set name.";
  if (!NAME_RE.test(clean)) {
    return "Configuration set name must be 1–64 characters using letters, numbers, hyphens, or underscores.";
  }
  return null;
}

export function sendEmailFormError(input: {
  from: string;
  to: string[];
  mode: "simple" | "template";
  subject?: string;
  text?: string;
  html?: string;
  templateName?: string;
  templateData?: string;
}): string | null {
  const from = input.from.trim();
  if (!from) return "Specify a From email address.";
  if (!isValidEmailAddress(from)) return `From address "${from}" is not a valid email address.`;

  const recipients = input.to.map((r) => r.trim()).filter(Boolean);
  if (recipients.length === 0) return "Add at least one To recipient email address.";
  for (const r of recipients) {
    if (!isValidEmailAddress(r)) return `Recipient "${r}" is not a valid email address.`;
  }

  if (input.mode === "simple") {
    if (!input.subject?.trim()) return "Enter an email subject.";
    if (!input.text?.trim() && !input.html?.trim()) {
      return "Enter a plain-text or HTML message body.";
    }
    return null;
  }

  if (!input.templateName?.trim()) return "Choose an email template.";
  const raw = input.templateData?.trim() || "{}";
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return "Template data must be a JSON object (for example, {\"name\": \"Ada\"}).";
    }
  } catch {
    return "Template data must be valid JSON.";
  }
  return null;
}

export function suppressionFormError(input: { emailAddress: string; reason: string }): string | null {
  const email = input.emailAddress.trim();
  if (!email) return "Enter an email address to suppress.";
  if (!isValidEmailAddress(email)) return `"${email}" is not a valid email address.`;
  if (!SUPPRESSION_REASONS.includes(input.reason as SuppressionReason)) {
    return "Choose a suppression reason (BOUNCE or COMPLAINT).";
  }
  return null;
}

export function contactListFormError(input: { name: string }): string | null {
  const name = input.name.trim();
  if (!name) return "Enter a contact list name.";
  if (!NAME_RE.test(name)) {
    return "Contact list name must be 1–64 characters using letters, numbers, hyphens, or underscores.";
  }
  return null;
}
