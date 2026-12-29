import "server-only";
import { ChangeResourceRecordSetsCommand, type Change } from "@aws-sdk/client-route-53";
import {
  CreateConfigurationSetCommand,
  CreateConfigurationSetEventDestinationCommand,
  CreateContactCommand,
  CreateContactListCommand,
  CreateEmailIdentityCommand,
  CreateEmailTemplateCommand,
  DeleteConfigurationSetCommand,
  DeleteConfigurationSetEventDestinationCommand,
  DeleteContactCommand,
  DeleteContactListCommand,
  DeleteEmailIdentityCommand,
  DeleteEmailTemplateCommand,
  DeleteSuppressedDestinationCommand,
  GetAccountCommand,
  GetConfigurationSetCommand,
  GetConfigurationSetEventDestinationsCommand,
  GetContactListCommand,
  GetEmailIdentityCommand,
  GetEmailTemplateCommand,
  ListConfigurationSetsCommand,
  ListContactListsCommand,
  ListContactsCommand,
  ListEmailIdentitiesCommand,
  ListEmailTemplatesCommand,
  ListSuppressedDestinationsCommand,
  ListTagsForResourceCommand,
  PutAccountDetailsCommand,
  PutAccountSendingAttributesCommand,
  PutEmailIdentityConfigurationSetAttributesCommand,
  PutEmailIdentityDkimAttributesCommand,
  PutEmailIdentityFeedbackAttributesCommand,
  PutSuppressedDestinationCommand,
  SendEmailCommand,
  TagResourceCommand,
  TestRenderEmailTemplateCommand,
  UntagResourceCommand,
  UpdateEmailTemplateCommand,
  type EventDestination,
  type EventType,
  type SESv2Client,
  type SuppressionListReason,
} from "@aws-sdk/client-sesv2";
import { matchHostedZoneForDomain } from "@/lib/acm";
import { cleanZoneId } from "@/lib/route53";
import {
  buildDkimRecords,
  type ConfigurationSetItem,
  type ContactItem,
  type ContactListItem,
  type ContactTopicDef,
  type EmailIdentityDetails,
  type EmailIdentitySummary,
  type EmailTemplateItem,
  type EventDestinationItem,
  type EventDestinationKind,
  type SesAccountSummary,
  type SuppressedDestinationItem,
  type SuppressionReason,
  type TagPair,
} from "@/lib/ses";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import { listHostedZones } from "@/server/services/route53";

type Target = { port: number; region: string };

const ses = (t: Target): Promise<SESv2Client> => getClient("sesv2", t.port, t.region);
const iso = (d?: Date) => (d ? d.toISOString() : undefined);

export function identityArn(region: string, identity: string): string {
  return `arn:aws:ses:${region}:000000000000:identity/${identity}`;
}

export function configSetArn(region: string, name: string): string {
  return `arn:aws:ses:${region}:000000000000:configuration-set/${name}`;
}

async function readTags(client: SESv2Client, arn: string): Promise<TagPair[]> {
  try {
    const res = await client.send(new ListTagsForResourceCommand({ ResourceArn: arn }));
    return (res.Tags ?? [])
      .filter((t) => Boolean(t.Key))
      .map((t) => ({ key: t.Key!, value: t.Value ?? "" }))
      .sort((a, b) => a.key.localeCompare(b.key));
  } catch {
    return [];
  }
}

async function syncTags(client: SESv2Client, arn: string, nextTags: TagPair[]): Promise<void> {
  const existing = await readTags(client, arn);
  const nextKeys = new Set(nextTags.map((t) => t.key));
  const toRemove = existing.filter((t) => !nextKeys.has(t.key)).map((t) => t.key);
  if (toRemove.length > 0) {
    await client.send(new UntagResourceCommand({ ResourceArn: arn, TagKeys: toRemove }));
  }
  if (nextTags.length > 0) {
    await client.send(
      new TagResourceCommand({
        ResourceArn: arn,
        Tags: nextTags.map((t) => ({ Key: t.key, Value: t.value })),
      }),
    );
  }
}

// ---------- Account ----------

export async function getSesAccount(t: Target): Promise<SesAccountSummary> {
  const client = await ses(t);
  const res = await client.send(new GetAccountCommand({}));
  return {
    productionAccessEnabled: Boolean(res.ProductionAccessEnabled),
    sendingEnabled: res.SendingEnabled !== false,
    enforcementStatus: res.EnforcementStatus ?? "HEALTHY",
    max24HourSend: res.SendQuota?.Max24HourSend ?? 200,
    maxSendRate: res.SendQuota?.MaxSendRate ?? 1,
    sentLast24Hours: res.SendQuota?.SentLast24Hours ?? 0,
    suppressionReasons: res.SuppressionAttributes?.SuppressedReasons ?? [],
    details: res.Details
      ? {
          mailType: res.Details.MailType,
          websiteUrl: res.Details.WebsiteURL,
          useCaseDescription: res.Details.UseCaseDescription,
        }
      : undefined,
  };
}

export async function enableProductionAccess(
  t: Target,
  input?: {
    mailType?: "MARKETING" | "TRANSACTIONAL";
    websiteUrl?: string;
    useCaseDescription?: string;
  },
): Promise<SesAccountSummary> {
  const client = await ses(t);
  await client.send(
    new PutAccountDetailsCommand({
      MailType: input?.mailType ?? "TRANSACTIONAL",
      WebsiteURL: input?.websiteUrl?.trim() || "https://app.local",
      UseCaseDescription: input?.useCaseDescription?.trim() || "Local development and testing in Port9297",
      ProductionAccessEnabled: true,
    }),
  );
  // aws-emulator transitions ReviewDetails from PENDING -> GRANTED asynchronously (~250-500ms).
  let account = await getSesAccount(t);
  const deadline = Date.now() + 4_000;
  while (!account.productionAccessEnabled && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 200));
    account = await getSesAccount(t);
  }
  return account;
}

export async function setAccountSending(t: Target, enabled: boolean): Promise<SesAccountSummary> {
  const client = await ses(t);
  await client.send(new PutAccountSendingAttributesCommand({ SendingEnabled: enabled }));
  return getSesAccount(t);
}

// ---------- Identities ----------

export async function listIdentities(t: Target): Promise<EmailIdentitySummary[]> {
  const client = await ses(t);
  const items: EmailIdentitySummary[] = [];
  let nextToken: string | undefined;
  for (;;) {
    const res = await client.send(new ListEmailIdentitiesCommand(nextToken ? { NextToken: nextToken } : {}));
    for (const id of res.EmailIdentities ?? []) {
      if (!id.IdentityName) continue;
      items.push({
        identity: id.IdentityName,
        identityType: id.IdentityType ?? (id.IdentityName.includes("@") ? "EMAIL_ADDRESS" : "DOMAIN"),
        sendingEnabled: Boolean(id.SendingEnabled),
        verificationStatus: id.VerificationStatus ?? (id.SendingEnabled ? "SUCCESS" : "PENDING"),
      });
    }
    if (!res.NextToken) break;
    nextToken = res.NextToken;
  }
  return items.sort((a, b) => a.identity.localeCompare(b.identity));
}

export async function countIdentities(t: Target): Promise<number> {
  return (await listIdentities(t)).length;
}

export async function getIdentity(t: Target, identity: string): Promise<EmailIdentityDetails> {
  const client = await ses(t);
  let res;
  try {
    res = await client.send(new GetEmailIdentityCommand({ EmailIdentity: identity }));
  } catch (err) {
    if ((err as { name?: string }).name === "NotFoundException") {
      throw new HttpError(404, "NotFoundException", `Email identity '${identity}' not found.`);
    }
    throw err;
  }
  const arn = identityArn(t.region, identity);
  const identityType = res.IdentityType ?? (identity.includes("@") ? "EMAIL_ADDRESS" : "DOMAIN");
  const dkimTokens = res.DkimAttributes?.Tokens ?? [];
  const dkimRecords = identityType === "DOMAIN" ? buildDkimRecords(identity, dkimTokens) : [];

  const [tags, zones] = await Promise.all([
    readTags(client, arn),
    identityType === "DOMAIN" ? listHostedZones(t).catch(() => []) : Promise.resolve([]),
  ]);
  const matchedZone = identityType === "DOMAIN" ? matchHostedZoneForDomain(identity, zones) : null;

  return {
    identity,
    arn,
    identityType,
    sendingEnabled: Boolean(res.VerifiedForSendingStatus),
    verifiedForSendingStatus: Boolean(res.VerifiedForSendingStatus),
    verificationStatus: res.VerificationStatus ?? (res.VerifiedForSendingStatus ? "SUCCESS" : "PENDING"),
    dkimSigningEnabled: Boolean(res.DkimAttributes?.SigningEnabled),
    dkimStatus: res.DkimAttributes?.Status ?? "NOT_STARTED",
    dkimTokens,
    dkimRecords,
    matchedZoneId: matchedZone?.id,
    matchedZoneName: matchedZone?.name,
    feedbackForwardingStatus: res.FeedbackForwardingStatus !== false,
    configurationSetName: res.ConfigurationSetName || undefined,
    tags,
  };
}

export async function publishDkimRecordsToRoute53(
  t: Target,
  identity: string,
  explicitZoneId?: string,
): Promise<{ createdCount: number; zoneId: string; zoneName: string }> {
  const [details, zones, r53Client] = await Promise.all([
    getIdentity(t, identity),
    listHostedZones(t),
    getClient("route53", t.port, t.region),
  ]);
  if (details.dkimRecords.length === 0) {
    throw new HttpError(400, "ValidationException", `Identity '${identity}' has no Easy DKIM records to publish.`);
  }
  const zone = explicitZoneId
    ? zones.find((z) => z.id === cleanZoneId(explicitZoneId))
    : matchHostedZoneForDomain(identity, zones);
  if (!zone) {
    throw new HttpError(
      400,
      "ValidationException",
      `No Route 53 hosted zone matches '${identity}'. Create a hosted zone first.`,
    );
  }

  const changes: Change[] = details.dkimRecords.map((rec) => ({
    Action: "UPSERT",
    ResourceRecordSet: {
      Name: rec.name,
      Type: "CNAME",
      TTL: 300,
      ResourceRecords: [{ Value: rec.value }],
    },
  }));

  await r53Client.send(
    new ChangeResourceRecordSetsCommand({
      HostedZoneId: cleanZoneId(zone.id),
      ChangeBatch: {
        Comment: `SES Easy DKIM records for ${identity}`,
        Changes: changes,
      },
    }),
  );

  return { createdCount: changes.length, zoneId: zone.id, zoneName: zone.name };
}

export async function createIdentity(
  t: Target,
  input: {
    identity: string;
    configurationSetName?: string;
    publishDkimToRoute53?: boolean;
    tags?: TagPair[];
  },
): Promise<{ identity: EmailIdentityDetails; publishedDkimCount: number }> {
  const client = await ses(t);
  const name = input.identity.trim();
  await client.send(
    new CreateEmailIdentityCommand({
      EmailIdentity: name,
      ...(input.configurationSetName?.trim()
        ? { ConfigurationSetName: input.configurationSetName.trim() }
        : {}),
      ...(input.tags?.length
        ? { Tags: input.tags.map((tag) => ({ Key: tag.key, Value: tag.value })) }
        : {}),
    }),
  );

  let publishedDkimCount = 0;
  if (input.publishDkimToRoute53 && !name.includes("@")) {
    const res = await publishDkimRecordsToRoute53(t, name).catch(() => null);
    publishedDkimCount = res?.createdCount ?? 0;
  }

  const details = await getIdentity(t, name);
  return { identity: details, publishedDkimCount };
}

export async function updateIdentity(
  t: Target,
  identity: string,
  input:
    | { kind: "dkim-signing"; enabled: boolean }
    | { kind: "feedback"; enabled: boolean }
    | { kind: "configuration-set"; configurationSetName: string | null }
    | { kind: "tags"; tags: TagPair[] },
): Promise<EmailIdentityDetails> {
  const client = await ses(t);
  if (input.kind === "dkim-signing") {
    await client.send(
      new PutEmailIdentityDkimAttributesCommand({
        EmailIdentity: identity,
        SigningEnabled: input.enabled,
      }),
    );
  } else if (input.kind === "feedback") {
    await client.send(
      new PutEmailIdentityFeedbackAttributesCommand({
        EmailIdentity: identity,
        EmailForwardingEnabled: input.enabled,
      }),
    );
  } else if (input.kind === "configuration-set") {
    await client.send(
      new PutEmailIdentityConfigurationSetAttributesCommand({
        EmailIdentity: identity,
        ...(input.configurationSetName?.trim()
          ? { ConfigurationSetName: input.configurationSetName.trim() }
          : {}),
      }),
    );
  } else if (input.kind === "tags") {
    await syncTags(client, identityArn(t.region, identity), input.tags);
  }
  return getIdentity(t, identity);
}

export async function deleteIdentity(t: Target, identity: string): Promise<void> {
  const client = await ses(t);
  await client.send(new DeleteEmailIdentityCommand({ EmailIdentity: identity }));
}

// ---------- Email Templates ----------

export async function getTemplate(t: Target, name: string): Promise<EmailTemplateItem> {
  const client = await ses(t);
  try {
    const res = await client.send(new GetEmailTemplateCommand({ TemplateName: name }));
    return {
      name: res.TemplateName ?? name,
      subject: res.TemplateContent?.Subject ?? "",
      html: res.TemplateContent?.Html ?? "",
      text: res.TemplateContent?.Text ?? "",
    };
  } catch (err) {
    if ((err as { name?: string }).name === "NotFoundException") {
      throw new HttpError(404, "NotFoundException", `Email template '${name}' not found.`);
    }
    throw err;
  }
}

export async function listTemplates(t: Target): Promise<EmailTemplateItem[]> {
  const client = await ses(t);
  const meta: { name: string; createdAt?: string }[] = [];
  let nextToken: string | undefined;
  for (;;) {
    const res = await client.send(new ListEmailTemplatesCommand(nextToken ? { NextToken: nextToken } : {}));
    for (const item of res.TemplatesMetadata ?? []) {
      if (item.TemplateName) {
        meta.push({ name: item.TemplateName, createdAt: iso(item.CreatedTimestamp) });
      }
    }
    if (!res.NextToken) break;
    nextToken = res.NextToken;
  }
  const full = await Promise.all(
    meta.map(async (m) => {
      try {
        const res = await client.send(new GetEmailTemplateCommand({ TemplateName: m.name }));
        return {
          name: m.name,
          subject: res.TemplateContent?.Subject ?? "",
          html: res.TemplateContent?.Html ?? "",
          text: res.TemplateContent?.Text ?? "",
          createdAt: m.createdAt,
        };
      } catch {
        return { name: m.name, subject: "", html: "", text: "", createdAt: m.createdAt };
      }
    }),
  );
  return full.sort((a, b) => a.name.localeCompare(b.name));
}

export async function createTemplate(
  t: Target,
  input: { name: string; subject: string; html: string; text: string },
): Promise<EmailTemplateItem> {
  const client = await ses(t);
  await client.send(
    new CreateEmailTemplateCommand({
      TemplateName: input.name.trim(),
      TemplateContent: {
        Subject: input.subject,
        ...(input.html.trim() ? { Html: input.html } : {}),
        ...(input.text.trim() ? { Text: input.text } : {}),
      },
    }),
  );
  return getTemplate(t, input.name.trim());
}

export async function updateTemplate(
  t: Target,
  name: string,
  input: { subject: string; html: string; text: string },
): Promise<EmailTemplateItem> {
  const client = await ses(t);
  await client.send(
    new UpdateEmailTemplateCommand({
      TemplateName: name,
      TemplateContent: {
        Subject: input.subject,
        ...(input.html.trim() ? { Html: input.html } : {}),
        ...(input.text.trim() ? { Text: input.text } : {}),
      },
    }),
  );
  return getTemplate(t, name);
}

export async function deleteTemplate(t: Target, name: string): Promise<void> {
  const client = await ses(t);
  await client.send(new DeleteEmailTemplateCommand({ TemplateName: name }));
}

export async function renderTemplate(
  t: Target,
  name: string,
  templateData: string,
): Promise<{ renderedTemplate: string }> {
  const client = await ses(t);
  const res = await client.send(
    new TestRenderEmailTemplateCommand({
      TemplateName: name,
      TemplateData: templateData.trim() || "{}",
    }),
  );
  return { renderedTemplate: res.RenderedTemplate ?? "" };
}

// ---------- Configuration Sets ----------

function toEventDestinationItem(dest: EventDestination): EventDestinationItem {
  let kind: EventDestinationKind = "other";
  if (dest.SnsDestination?.TopicArn) kind = "sns";
  else if (dest.EventBridgeDestination?.EventBusArn) kind = "eventbridge";
  else if (dest.KinesisFirehoseDestination?.DeliveryStreamArn) kind = "firehose";
  else if (dest.CloudWatchDestination) kind = "cloudwatch";
  else if (dest.PinpointDestination) kind = "pinpoint";

  return {
    name: dest.Name ?? "",
    enabled: Boolean(dest.Enabled),
    matchingEventTypes: dest.MatchingEventTypes ?? [],
    kind,
    snsTopicArn: dest.SnsDestination?.TopicArn,
    eventBusArn: dest.EventBridgeDestination?.EventBusArn,
    firehoseDeliveryStreamArn: dest.KinesisFirehoseDestination?.DeliveryStreamArn,
    firehoseIamRoleArn: dest.KinesisFirehoseDestination?.IamRoleArn,
  };
}

export async function getConfigurationSet(t: Target, name: string): Promise<ConfigurationSetItem> {
  const client = await ses(t);
  let res;
  try {
    res = await client.send(new GetConfigurationSetCommand({ ConfigurationSetName: name }));
  } catch (err) {
    if ((err as { name?: string }).name === "NotFoundException") {
      throw new HttpError(404, "NotFoundException", `Configuration set '${name}' not found.`);
    }
    throw err;
  }
  const arn = configSetArn(t.region, name);
  const [destRes, tags] = await Promise.all([
    client.send(new GetConfigurationSetEventDestinationsCommand({ ConfigurationSetName: name })).catch(() => null),
    readTags(client, arn),
  ]);
  return {
    name: res.ConfigurationSetName ?? name,
    arn,
    sendingEnabled: res.SendingOptions?.SendingEnabled !== false,
    reputationMetricsEnabled: Boolean(res.ReputationOptions?.ReputationMetricsEnabled),
    suppressionReasons: res.SuppressionOptions?.SuppressedReasons ?? [],
    eventDestinations: (destRes?.EventDestinations ?? [])
      .map(toEventDestinationItem)
      .sort((a, b) => a.name.localeCompare(b.name)),
    tags,
  };
}

export async function listConfigurationSets(t: Target): Promise<ConfigurationSetItem[]> {
  const client = await ses(t);
  const names: string[] = [];
  let nextToken: string | undefined;
  for (;;) {
    const res = await client.send(new ListConfigurationSetsCommand(nextToken ? { NextToken: nextToken } : {}));
    for (const n of res.ConfigurationSets ?? []) {
      if (n) names.push(n);
    }
    if (!res.NextToken) break;
    nextToken = res.NextToken;
  }
  const items = await Promise.all(
    names.map((name) => getConfigurationSet(t, name).catch(() => null)),
  );
  return items
    .filter((x): x is ConfigurationSetItem => x !== null)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function createConfigurationSet(
  t: Target,
  input: {
    name: string;
    sendingEnabled?: boolean;
    reputationMetricsEnabled?: boolean;
    suppressionReasons?: SuppressionReason[];
    tags?: TagPair[];
  },
): Promise<ConfigurationSetItem> {
  const client = await ses(t);
  const name = input.name.trim();
  await client.send(
    new CreateConfigurationSetCommand({
      ConfigurationSetName: name,
      SendingOptions: { SendingEnabled: input.sendingEnabled !== false },
      ReputationOptions: { ReputationMetricsEnabled: Boolean(input.reputationMetricsEnabled) },
      ...(input.suppressionReasons?.length
        ? { SuppressionOptions: { SuppressedReasons: input.suppressionReasons as SuppressionListReason[] } }
        : {}),
      ...(input.tags?.length
        ? { Tags: input.tags.map((tag) => ({ Key: tag.key, Value: tag.value })) }
        : {}),
    }),
  );
  return getConfigurationSet(t, name);
}

export async function deleteConfigurationSet(t: Target, name: string): Promise<void> {
  const client = await ses(t);
  await client.send(new DeleteConfigurationSetCommand({ ConfigurationSetName: name }));
}

export async function addEventDestination(
  t: Target,
  configurationSetName: string,
  input: {
    destinationName: string;
    enabled: boolean;
    matchingEventTypes: string[];
    kind: "sns" | "eventbridge" | "firehose";
    snsTopicArn?: string;
    eventBusArn?: string;
    firehoseDeliveryStreamArn?: string;
    firehoseIamRoleArn?: string;
  },
): Promise<ConfigurationSetItem> {
  const client = await ses(t);
  await client.send(
    new CreateConfigurationSetEventDestinationCommand({
      ConfigurationSetName: configurationSetName,
      EventDestinationName: input.destinationName.trim(),
      EventDestination: {
        Enabled: input.enabled,
        MatchingEventTypes: input.matchingEventTypes as EventType[],
        ...(input.kind === "sns"
          ? { SnsDestination: { TopicArn: input.snsTopicArn?.trim() ?? "" } }
          : input.kind === "eventbridge"
            ? { EventBridgeDestination: { EventBusArn: input.eventBusArn?.trim() ?? "" } }
            : {
                KinesisFirehoseDestination: {
                  DeliveryStreamArn: input.firehoseDeliveryStreamArn?.trim() ?? "",
                  IamRoleArn: input.firehoseIamRoleArn?.trim() ?? "",
                },
              }),
      },
    }),
  );
  return getConfigurationSet(t, configurationSetName);
}

export async function deleteEventDestination(
  t: Target,
  configurationSetName: string,
  destinationName: string,
): Promise<ConfigurationSetItem> {
  const client = await ses(t);
  await client.send(
    new DeleteConfigurationSetEventDestinationCommand({
      ConfigurationSetName: configurationSetName,
      EventDestinationName: destinationName,
    }),
  );
  return getConfigurationSet(t, configurationSetName);
}

export async function updateConfigurationSetTags(
  t: Target,
  name: string,
  tags: TagPair[],
): Promise<ConfigurationSetItem> {
  const client = await ses(t);
  await syncTags(client, configSetArn(t.region, name), tags);
  return getConfigurationSet(t, name);
}

// ---------- Send Email ----------

export async function sendTestEmail(
  t: Target,
  input: {
    from: string;
    to: string[];
    cc?: string[];
    bcc?: string[];
    replyTo?: string[];
    configurationSetName?: string;
    mode: "simple" | "template";
    subject?: string;
    text?: string;
    html?: string;
    templateName?: string;
    templateData?: string;
  },
): Promise<{ messageId: string }> {
  const client = await ses(t);
  const to = input.to.map((x) => x.trim()).filter(Boolean);
  const cc = (input.cc ?? []).map((x) => x.trim()).filter(Boolean);
  const bcc = (input.bcc ?? []).map((x) => x.trim()).filter(Boolean);
  const replyTo = (input.replyTo ?? []).map((x) => x.trim()).filter(Boolean);

  const res = await client.send(
    new SendEmailCommand({
      FromEmailAddress: input.from.trim(),
      Destination: {
        ToAddresses: to,
        ...(cc.length ? { CcAddresses: cc } : {}),
        ...(bcc.length ? { BccAddresses: bcc } : {}),
      },
      ...(replyTo.length ? { ReplyToAddresses: replyTo } : {}),
      ...(input.configurationSetName?.trim()
        ? { ConfigurationSetName: input.configurationSetName.trim() }
        : {}),
      Content:
        input.mode === "template"
          ? {
              Template: {
                TemplateName: input.templateName?.trim() ?? "",
                TemplateData: input.templateData?.trim() || "{}",
              },
            }
          : {
              Simple: {
                Subject: { Data: input.subject ?? "", Charset: "UTF-8" },
                Body: {
                  ...(input.text?.trim() ? { Text: { Data: input.text, Charset: "UTF-8" } } : {}),
                  ...(input.html?.trim() ? { Html: { Data: input.html, Charset: "UTF-8" } } : {}),
                },
              },
            },
    }),
  );

  return { messageId: res.MessageId ?? "" };
}

// ---------- Suppression List ----------

export async function listSuppressedDestinations(
  t: Target,
  reason?: SuppressionReason,
): Promise<SuppressedDestinationItem[]> {
  const client = await ses(t);
  const items: SuppressedDestinationItem[] = [];
  let nextToken: string | undefined;
  for (;;) {
    const res = await client.send(
      new ListSuppressedDestinationsCommand({
        ...(reason ? { Reasons: [reason] } : {}),
        ...(nextToken ? { NextToken: nextToken } : {}),
      }),
    );
    for (const s of res.SuppressedDestinationSummaries ?? []) {
      if (!s.EmailAddress) continue;
      items.push({
        emailAddress: s.EmailAddress,
        reason: s.Reason ?? "BOUNCE",
        lastUpdateTime: iso(s.LastUpdateTime),
      });
    }
    if (!res.NextToken) break;
    nextToken = res.NextToken;
  }
  return items.sort((a, b) => a.emailAddress.localeCompare(b.emailAddress));
}

export async function putSuppressedDestination(
  t: Target,
  emailAddress: string,
  reason: SuppressionReason,
): Promise<void> {
  const client = await ses(t);
  await client.send(
    new PutSuppressedDestinationCommand({
      EmailAddress: emailAddress.trim(),
      Reason: reason,
    }),
  );
}

export async function deleteSuppressedDestination(t: Target, emailAddress: string): Promise<void> {
  const client = await ses(t);
  await client.send(new DeleteSuppressedDestinationCommand({ EmailAddress: emailAddress.trim() }));
}

// ---------- Contact Lists & Contacts ----------

export async function getContactList(t: Target, name: string): Promise<ContactListItem> {
  const client = await ses(t);
  const res = await client.send(new GetContactListCommand({ ContactListName: name }));
  return {
    name: res.ContactListName ?? name,
    description: res.Description || undefined,
    topics: (res.Topics ?? [])
      .filter((topic) => Boolean(topic.TopicName))
      .map((topic) => ({
        topicName: topic.TopicName!,
        displayName: topic.DisplayName ?? topic.TopicName!,
        description: topic.Description || undefined,
        defaultSubscriptionStatus: topic.DefaultSubscriptionStatus === "OPT_OUT" ? "OPT_OUT" : "OPT_IN",
      })),
    createdAt: iso(res.CreatedTimestamp),
    lastUpdatedAt: iso(res.LastUpdatedTimestamp),
  };
}

export async function listContactLists(t: Target): Promise<ContactListItem[]> {
  const client = await ses(t);
  const names: { name: string; lastUpdatedAt?: string }[] = [];
  let nextToken: string | undefined;
  for (;;) {
    const res = await client.send(new ListContactListsCommand(nextToken ? { NextToken: nextToken } : {}));
    for (const item of res.ContactLists ?? []) {
      if (item.ContactListName) {
        names.push({ name: item.ContactListName, lastUpdatedAt: iso(item.LastUpdatedTimestamp) });
      }
    }
    if (!res.NextToken) break;
    nextToken = res.NextToken;
  }
  const lists = await Promise.all(
    names.map((n) =>
      getContactList(t, n.name).catch(() => ({
        name: n.name,
        topics: [] as ContactTopicDef[],
        lastUpdatedAt: n.lastUpdatedAt,
      })),
    ),
  );
  return lists.sort((a, b) => a.name.localeCompare(b.name));
}

export async function createContactList(
  t: Target,
  input: { name: string; description?: string; topics?: ContactTopicDef[] },
): Promise<ContactListItem> {
  const client = await ses(t);
  const name = input.name.trim();
  const topics = (input.topics ?? []).filter((tp) => tp.topicName.trim());
  await client.send(
    new CreateContactListCommand({
      ContactListName: name,
      ...(input.description?.trim() ? { Description: input.description.trim() } : {}),
      ...(topics.length
        ? {
            Topics: topics.map((tp) => ({
              TopicName: tp.topicName.trim(),
              DisplayName: tp.displayName.trim() || tp.topicName.trim(),
              ...(tp.description?.trim() ? { Description: tp.description.trim() } : {}),
              DefaultSubscriptionStatus: tp.defaultSubscriptionStatus,
            })),
          }
        : {}),
    }),
  );
  return getContactList(t, name);
}

export async function deleteContactList(t: Target, name: string): Promise<void> {
  const client = await ses(t);
  await client.send(new DeleteContactListCommand({ ContactListName: name }));
}

export async function listContacts(t: Target, listName: string): Promise<ContactItem[]> {
  const client = await ses(t);
  const items: ContactItem[] = [];
  let nextToken: string | undefined;
  for (;;) {
    const res = await client.send(
      new ListContactsCommand({
        ContactListName: listName,
        ...(nextToken ? { NextToken: nextToken } : {}),
      }),
    );
    for (const c of res.Contacts ?? []) {
      if (!c.EmailAddress) continue;
      items.push({
        emailAddress: c.EmailAddress,
        unsubscribeAll: Boolean(c.UnsubscribeAll),
        topicPreferences: (c.TopicPreferences ?? [])
          .filter((p) => Boolean(p.TopicName))
          .map((p) => ({
            topicName: p.TopicName!,
            subscriptionStatus: p.SubscriptionStatus === "OPT_OUT" ? "OPT_OUT" : "OPT_IN",
          })),
        lastUpdatedAt: iso(c.LastUpdatedTimestamp),
      });
    }
    if (!res.NextToken) break;
    nextToken = res.NextToken;
  }
  return items.sort((a, b) => a.emailAddress.localeCompare(b.emailAddress));
}

export async function createContact(
  t: Target,
  listName: string,
  input: {
    emailAddress: string;
    unsubscribeAll?: boolean;
    topicPreferences?: { topicName: string; subscriptionStatus: "OPT_IN" | "OPT_OUT" }[];
  },
): Promise<void> {
  const client = await ses(t);
  await client.send(
    new CreateContactCommand({
      ContactListName: listName,
      EmailAddress: input.emailAddress.trim(),
      UnsubscribeAll: Boolean(input.unsubscribeAll),
      ...(input.topicPreferences?.length
        ? {
            TopicPreferences: input.topicPreferences.map((p) => ({
              TopicName: p.topicName,
              SubscriptionStatus: p.subscriptionStatus,
            })),
          }
        : {}),
    }),
  );
}

export async function deleteContact(t: Target, listName: string, emailAddress: string): Promise<void> {
  const client = await ses(t);
  await client.send(
    new DeleteContactCommand({
      ContactListName: listName,
      EmailAddress: emailAddress.trim(),
    }),
  );
}
