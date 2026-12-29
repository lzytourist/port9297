import "server-only";
import {
  configSetFormError,
  contactListFormError,
  identityFormError,
  isValidEmailAddress,
  sendEmailFormError,
  SES_EVENT_TYPES,
  SUPPRESSION_REASONS,
  suppressionFormError,
  templateFormError,
  type ContactTopicDef,
  type SuppressionReason,
  type TagPair,
} from "@/lib/ses";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj } from "@/server/routes/sqs";
import { listFirehoseStreamsDetailed } from "@/server/services/firehose";
import { listRoles } from "@/server/services/iam";
import { listEventBuses, listTopics } from "@/server/services/lambda-extras";
import { listHostedZones } from "@/server/services/route53";
import {
  addEventDestination,
  createConfigurationSet,
  createContact,
  createContactList,
  createIdentity,
  createTemplate,
  deleteConfigurationSet,
  deleteContact,
  deleteContactList,
  deleteEventDestination,
  deleteIdentity,
  deleteSuppressedDestination,
  deleteTemplate,
  enableProductionAccess,
  getConfigurationSet,
  getContactList,
  getIdentity,
  getSesAccount,
  getTemplate,
  listConfigurationSets,
  listContactLists,
  listContacts,
  listIdentities,
  listSuppressedDestinations,
  listTemplates,
  publishDkimRecordsToRoute53,
  putSuppressedDestination,
  renderTemplate,
  sendTestEmail,
  setAccountSending,
  updateConfigurationSetTags,
  updateIdentity,
  updateTemplate,
} from "@/server/services/ses";

const bad = (m: string) => new HttpError(400, "ValidationException", m);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const rawStr = (v: unknown) => (typeof v === "string" ? v : "");
const need = (v: string, label: string) => {
  if (!v) throw bad(`Specify ${label}.`);
  return v;
};
const check = (problem: string | null) => {
  if (problem) throw bad(problem);
};
const strArray = (v: unknown): string[] =>
  (Array.isArray(v) ? v : []).map((x) => str(x)).filter(Boolean);
const tagsOf = (v: unknown): TagPair[] =>
  (Array.isArray(v) ? v : [])
    .map((x) => ({ key: str(obj(x).key), value: typeof obj(x).value === "string" ? (obj(x).value as string) : "" }))
    .filter((t) => Boolean(t.key));

const VALID_EVENT_TYPES = new Set<string>(SES_EVENT_TYPES);
const VALID_REASONS = new Set<string>(SUPPRESSION_REASONS);

// ---------- Account ----------

export const accountGET = route(async (request) => {
  const t = targetOf(request);
  const [account, identities, templates, configurationSets, suppressed, contactLists] = await Promise.all([
    getSesAccount(t),
    listIdentities(t).catch(() => []),
    listTemplates(t).catch(() => []),
    listConfigurationSets(t).catch(() => []),
    listSuppressedDestinations(t).catch(() => []),
    listContactLists(t).catch(() => []),
  ]);
  return Response.json({
    account,
    counts: {
      identities: identities.length,
      verifiedIdentities: identities.filter((i) => i.sendingEnabled).length,
      templates: templates.length,
      configurationSets: configurationSets.length,
      suppressed: suppressed.length,
      contactLists: contactLists.length,
    },
    identities: identities.slice(0, 10),
  });
});

export const accountPATCH = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const kind = str(b.kind);
  if (kind === "exit-sandbox") {
    const mailType = str(b.mailType) === "MARKETING" ? "MARKETING" : "TRANSACTIONAL";
    return Response.json(
      await enableProductionAccess(t, {
        mailType,
        websiteUrl: str(b.websiteUrl) || undefined,
        useCaseDescription: str(b.useCaseDescription) || undefined,
      }),
    );
  }
  if (kind === "sending") {
    return Response.json(await setAccountSending(t, b.enabled !== false));
  }
  throw bad("Unknown account update action.");
});

// ---------- Identities ----------

export const identitiesGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  if (url.searchParams.get("options") === "1") {
    const [configSets, zones] = await Promise.all([
      listConfigurationSets(t).catch(() => []),
      listHostedZones(t).catch(() => []),
    ]);
    return Response.json({
      configurationSets: configSets.map((c) => ({ name: c.name })),
      hostedZones: zones.map((z) => ({ id: z.id, name: z.name, privateZone: z.privateZone })),
    });
  }
  return Response.json(await listIdentities(t));
});

export const identitiesPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const identity = str(b.identity);
  const kindRaw = str(b.kind);
  const kind = kindRaw === "DOMAIN" || kindRaw === "EMAIL_ADDRESS" ? kindRaw : undefined;
  check(identityFormError({ identity, kind }));

  return Response.json(
    await createIdentity(t, {
      identity,
      configurationSetName: str(b.configurationSetName) || undefined,
      publishDkimToRoute53: b.publishDkimToRoute53 === true,
      tags: tagsOf(b.tags),
    }),
    { status: 201 },
  );
});

export const identityGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const identity = need(str(url.searchParams.get("identity")), "an email identity");
  return Response.json(await getIdentity(t, identity));
});

export const identityPATCH = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const identity = need(str(b.identity), "an email identity");
  const kind = str(b.kind);

  if (kind === "publish-dkim") {
    return Response.json(await publishDkimRecordsToRoute53(t, identity, str(b.zoneId) || undefined));
  }
  if (kind === "dkim-signing") {
    return Response.json(await updateIdentity(t, identity, { kind: "dkim-signing", enabled: b.enabled === true }));
  }
  if (kind === "feedback") {
    return Response.json(await updateIdentity(t, identity, { kind: "feedback", enabled: b.enabled === true }));
  }
  if (kind === "configuration-set") {
    const cs = str(b.configurationSetName) || null;
    return Response.json(await updateIdentity(t, identity, { kind: "configuration-set", configurationSetName: cs }));
  }
  if (kind === "tags") {
    return Response.json(await updateIdentity(t, identity, { kind: "tags", tags: tagsOf(b.tags) }));
  }
  throw bad("Unknown identity update action.");
});

export const identityDELETE = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const identity = need(str(url.searchParams.get("identity")), "an email identity");
  await deleteIdentity(t, identity);
  return Response.json({ deleted: true });
});

// ---------- Templates ----------

export const templatesGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const name = str(url.searchParams.get("name"));
  if (name) return Response.json(await getTemplate(t, name));
  return Response.json(await listTemplates(t));
});

export const templatesPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const kind = str(b.kind) || "create";

  if (kind === "render") {
    const name = need(str(b.name), "a template name");
    const templateData = rawStr(b.templateData).trim() || "{}";
    try {
      const parsed = JSON.parse(templateData);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw bad("Template data must be a JSON object.");
      }
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw bad("Template data must be valid JSON.");
    }
    return Response.json(await renderTemplate(t, name, templateData));
  }

  const name = str(b.name);
  const subject = rawStr(b.subject);
  const html = rawStr(b.html);
  const text = rawStr(b.text);
  check(templateFormError({ name, subject, html, text }));
  return Response.json(await createTemplate(t, { name, subject, html, text }), { status: 201 });
});

export const templatesPATCH = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const name = need(str(b.name), "a template name");
  const subject = rawStr(b.subject);
  const html = rawStr(b.html);
  const text = rawStr(b.text);
  check(templateFormError({ name, subject, html, text }));
  return Response.json(await updateTemplate(t, name, { subject, html, text }));
});

export const templatesDELETE = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const name = need(str(url.searchParams.get("name")), "a template name");
  await deleteTemplate(t, name);
  return Response.json({ deleted: true });
});

// ---------- Configuration Sets ----------

export const configSetsGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  if (url.searchParams.get("options") === "1") {
    const [topics, eventBuses, firehoseStreams, roles] = await Promise.all([
      listTopics(t).catch(() => []),
      listEventBuses(t).catch(() => []),
      listFirehoseStreamsDetailed(t).catch(() => []),
      listRoles(t).catch(() => []),
    ]);
    return Response.json({
      topics,
      eventBuses,
      firehoseStreams: firehoseStreams.map((f) => ({ name: f.name, arn: f.arn })),
      roles: roles.map((r) => ({ name: r.name, arn: r.arn })),
    });
  }
  const name = str(url.searchParams.get("name"));
  if (name) return Response.json(await getConfigurationSet(t, name));
  return Response.json(await listConfigurationSets(t));
});

export const configSetsPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const kind = str(b.kind) || "create";

  if (kind === "add-destination") {
    const name = need(str(b.name), "a configuration set name");
    const destinationName = need(str(b.destinationName), "an event destination name");
    const destKindRaw = str(b.destinationKind);
    if (destKindRaw !== "sns" && destKindRaw !== "eventbridge" && destKindRaw !== "firehose") {
      throw bad("Destination kind must be sns, eventbridge, or firehose.");
    }
    const matchingEventTypes = strArray(b.matchingEventTypes).filter((e) => VALID_EVENT_TYPES.has(e));
    if (matchingEventTypes.length === 0) throw bad("Select at least one SES event type.");
    const snsTopicArn = str(b.snsTopicArn);
    const eventBusArn = str(b.eventBusArn);
    const firehoseDeliveryStreamArn = str(b.firehoseDeliveryStreamArn);
    const firehoseIamRoleArn = str(b.firehoseIamRoleArn);

    if (destKindRaw === "sns" && !snsTopicArn) throw bad("Select an Amazon SNS topic.");
    if (destKindRaw === "eventbridge" && !eventBusArn) throw bad("Select an Amazon EventBridge event bus.");
    if (destKindRaw === "firehose" && (!firehoseDeliveryStreamArn || !firehoseIamRoleArn)) {
      throw bad("Select both a Data Firehose delivery stream and an IAM role.");
    }

    return Response.json(
      await addEventDestination(t, name, {
        destinationName,
        enabled: b.enabled !== false,
        matchingEventTypes,
        kind: destKindRaw,
        snsTopicArn,
        eventBusArn,
        firehoseDeliveryStreamArn,
        firehoseIamRoleArn,
      }),
      { status: 201 },
    );
  }

  const name = str(b.name);
  check(configSetFormError(name));
  const reasons = strArray(b.suppressionReasons).filter((r): r is SuppressionReason => VALID_REASONS.has(r));

  return Response.json(
    await createConfigurationSet(t, {
      name,
      sendingEnabled: b.sendingEnabled !== false,
      reputationMetricsEnabled: b.reputationMetricsEnabled === true,
      suppressionReasons: reasons,
      tags: tagsOf(b.tags),
    }),
    { status: 201 },
  );
});

export const configSetsPATCH = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const name = need(str(b.name), "a configuration set name");
  const kind = str(b.kind);
  if (kind === "tags") {
    return Response.json(await updateConfigurationSetTags(t, name, tagsOf(b.tags)));
  }
  throw bad("Unknown configuration set update action.");
});

export const configSetsDELETE = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const name = need(str(url.searchParams.get("name")), "a configuration set name");
  const destination = str(url.searchParams.get("destination"));
  if (destination) {
    return Response.json(await deleteEventDestination(t, name, destination));
  }
  await deleteConfigurationSet(t, name);
  return Response.json({ deleted: true });
});

// ---------- Send Email ----------

export const sendPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const mode = str(b.mode) === "template" ? "template" : "simple";
  const from = str(b.from);
  const to = strArray(b.to);
  const cc = strArray(b.cc);
  const bcc = strArray(b.bcc);
  const replyTo = strArray(b.replyTo);
  const subject = rawStr(b.subject);
  const text = rawStr(b.text);
  const html = rawStr(b.html);
  const templateName = str(b.templateName);
  const templateData = rawStr(b.templateData);
  const configurationSetName = str(b.configurationSetName) || undefined;

  check(
    sendEmailFormError({
      from,
      to,
      mode,
      subject,
      text,
      html,
      templateName,
      templateData,
    }),
  );

  return Response.json(
    await sendTestEmail(t, {
      from,
      to,
      cc,
      bcc,
      replyTo,
      configurationSetName,
      mode,
      subject,
      text,
      html,
      templateName,
      templateData,
    }),
  );
});

// ---------- Suppression List ----------

export const suppressionGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const reasonRaw = str(url.searchParams.get("reason"));
  const reason = VALID_REASONS.has(reasonRaw) ? (reasonRaw as SuppressionReason) : undefined;
  const [account, items] = await Promise.all([
    getSesAccount(t),
    listSuppressedDestinations(t, reason).catch(() => []),
  ]);
  return Response.json({ account, items });
});

export const suppressionPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const emailAddress = str(b.emailAddress);
  const reason = str(b.reason);
  check(suppressionFormError({ emailAddress, reason }));
  await putSuppressedDestination(t, emailAddress, reason as SuppressionReason);
  return Response.json({ added: true }, { status: 201 });
});

export const suppressionDELETE = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const email = need(str(url.searchParams.get("email")), "an email address");
  await deleteSuppressedDestination(t, email);
  return Response.json({ deleted: true });
});

// ---------- Contact Lists ----------

export const contactListsGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const list = str(url.searchParams.get("list"));
  if (list) {
    const [meta, contacts] = await Promise.all([getContactList(t, list), listContacts(t, list)]);
    return Response.json({ list: meta, contacts });
  }
  return Response.json(await listContactLists(t));
});

export const contactListsPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const kind = str(b.kind) || "create-list";

  if (kind === "create-contact") {
    const listName = need(str(b.listName), "a contact list name");
    const emailAddress = need(str(b.emailAddress), "a contact email address");
    if (!isValidEmailAddress(emailAddress)) throw bad(`"${emailAddress}" is not a valid email address.`);
    const prefs = (Array.isArray(b.topicPreferences) ? b.topicPreferences : [])
      .map((p) => {
        const po = obj(p);
        const topicName = str(po.topicName);
        const subscriptionStatus = str(po.subscriptionStatus) === "OPT_OUT" ? ("OPT_OUT" as const) : ("OPT_IN" as const);
        return topicName ? { topicName, subscriptionStatus } : null;
      })
      .filter((x): x is { topicName: string; subscriptionStatus: "OPT_IN" | "OPT_OUT" } => x !== null);
    await createContact(t, listName, {
      emailAddress,
      unsubscribeAll: b.unsubscribeAll === true,
      topicPreferences: prefs,
    });
    return Response.json({ created: true }, { status: 201 });
  }

  const name = str(b.name);
  check(contactListFormError({ name }));
  const topics: ContactTopicDef[] = (Array.isArray(b.topics) ? b.topics : [])
    .map((x): ContactTopicDef | null => {
      const xo = obj(x);
      const topicName = str(xo.topicName);
      if (!topicName) return null;
      return {
        topicName,
        displayName: str(xo.displayName) || topicName,
        description: str(xo.description) || undefined,
        defaultSubscriptionStatus: str(xo.defaultSubscriptionStatus) === "OPT_OUT" ? ("OPT_OUT" as const) : ("OPT_IN" as const),
      };
    })
    .filter((x): x is ContactTopicDef => x !== null);

  return Response.json(
    await createContactList(t, {
      name,
      description: str(b.description) || undefined,
      topics,
    }),
    { status: 201 },
  );
});

export const contactListsDELETE = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const name = need(str(url.searchParams.get("name")), "a contact list name");
  const email = str(url.searchParams.get("email"));
  if (email) {
    await deleteContact(t, name, email);
    return Response.json({ deleted: true });
  }
  await deleteContactList(t, name);
  return Response.json({ deleted: true });
});
