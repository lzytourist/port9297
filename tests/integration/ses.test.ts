import { rmdirSync } from "node:fs";
import { CreateTopicCommand, DeleteTopicCommand } from "@aws-sdk/client-sns";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getClient } from "@/server/aws/clients";
import { instanceDir } from "@/server/emulator/config";
import { startEmulator, stopEmulator } from "@/server/emulator/manager";
import { clearCalls, listCalls } from "@/server/recorder/recorder";
import * as r53 from "@/server/services/route53";
import * as ses from "@/server/services/ses";

let port = 0;

beforeAll(async () => {
  ({ port } = await startEmulator(0));
});

afterAll(async () => {
  if (!port) return;
  await stopEmulator(port).catch(() => {});
  try {
    rmdirSync(instanceDir(port));
  } catch {
    // leave if non-empty
  }
});

async function waitFor<T>(fn: () => Promise<T>, ready: (v: T) => boolean, timeoutMs = 15_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last = await fn();
  while (!ready(last) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 300));
    last = await fn();
  }
  return last;
}

describe("Amazon SES v2 against aws-emulator", () => {
  it("exits sandbox, publishes Easy DKIM records to Route 53, renders templates, routes config set events to SNS, sends simple & templated emails, and manages suppression & contact lists", async () => {
    const t = { port, region: "us-east-1" };
    clearCalls(port);

    // 1. Account sandbox -> production access + sending toggle
    const initial = await ses.getSesAccount(t);
    expect(initial.productionAccessEnabled).toBe(false);
    expect(initial.sendingEnabled).toBe(true);

    const prod = await ses.enableProductionAccess(t, {
      mailType: "TRANSACTIONAL",
      websiteUrl: "https://ses-demo.local",
      useCaseDescription: "Port9297 integration test",
    });
    expect(prod.productionAccessEnabled).toBe(true);

    const paused = await ses.setAccountSending(t, false);
    expect(paused.sendingEnabled).toBe(false);
    const resumed = await ses.setAccountSending(t, true);
    expect(resumed.sendingEnabled).toBe(true);

    // 2. Route 53 hosted zone + Domain identity with 1-click Easy DKIM publishing
    const zone = await r53.createHostedZone(t, { name: "ses-demo.local", privateZone: false, tags: [] });
    const domainRes = await ses.createIdentity(t, {
      identity: "mail.ses-demo.local",
      publishDkimToRoute53: true,
      tags: [{ key: "Env", value: "Test" }],
    });
    expect(domainRes.identity.identityType).toBe("DOMAIN");
    expect(domainRes.identity.dkimRecords.length).toBe(3);
    expect(domainRes.publishedDkimCount).toBe(3);
    expect(domainRes.identity.matchedZoneId).toBe(zone.id);
    expect(domainRes.identity.tags).toContainEqual({ key: "Env", value: "Test" });

    const zoneDetails = await r53.getHostedZone(t, zone.id);
    const dkimCnames = zoneDetails.records.filter(
      (r) => r.type === "CNAME" && r.name.includes("._domainkey.mail.ses-demo.local."),
    );
    expect(dkimCnames.length).toBe(3);

    // 3. Email address identity + updates
    const emailRes = await ses.createIdentity(t, { identity: "sender@ses-demo.local" });
    expect(emailRes.identity.identityType).toBe("EMAIL_ADDRESS");
    expect(await ses.countIdentities(t)).toBeGreaterThanOrEqual(2);

    const updatedId = await ses.updateIdentity(t, "sender@ses-demo.local", {
      kind: "feedback",
      enabled: false,
    });
    expect(updatedId.feedbackForwardingStatus).toBe(false);

    // 4. Email Template CRUD + live TestRenderEmailTemplate
    const tpl = await ses.createTemplate(t, {
      name: "it-welcome",
      subject: "Hello {{name}}!",
      html: "<h1>Welcome, {{name}}</h1>",
      text: "Welcome, {{name}}",
    });
    expect(tpl.name).toBe("it-welcome");
    expect(tpl.subject).toBe("Hello {{name}}!");

    const rendered = await ses.renderTemplate(t, "it-welcome", JSON.stringify({ name: "Ada Lovelace" }));
    expect(rendered.renderedTemplate).toContain("Ada Lovelace");

    const updatedTpl = await ses.updateTemplate(t, "it-welcome", {
      subject: "Updated {{name}}!",
      html: "<p>Hi {{name}}</p>",
      text: "Hi {{name}}",
    });
    expect(updatedTpl.subject).toBe("Updated {{name}}!");

    // 5. Configuration Set + SNS Event Destination + Tags
    const sns = await getClient("sns", port, t.region);
    const topicRes = await sns.send(new CreateTopicCommand({ Name: "it-ses-events" }));
    const topicArn = topicRes.TopicArn!;

    const cfgSet = await ses.createConfigurationSet(t, {
      name: "it-transactional",
      sendingEnabled: true,
      reputationMetricsEnabled: true,
      suppressionReasons: ["BOUNCE", "COMPLAINT"],
      tags: [{ key: "Service", value: "Mail" }],
    });
    expect(cfgSet.name).toBe("it-transactional");
    expect(cfgSet.tags).toContainEqual({ key: "Service", value: "Mail" });

    const withDest = await ses.addEventDestination(t, "it-transactional", {
      destinationName: "sns-alerts",
      enabled: true,
      matchingEventTypes: ["SEND", "BOUNCE", "COMPLAINT"],
      kind: "sns",
      snsTopicArn: topicArn,
    });
    expect(withDest.eventDestinations).toHaveLength(1);
    expect(withDest.eventDestinations[0]?.snsTopicArn).toBe(topicArn);

    // 6. Wait for background identity verification (~3s in aws-emulator), then send Simple & Template emails
    const verifiedDomain = await waitFor(
      () => ses.getIdentity(t, "mail.ses-demo.local"),
      (d) => d.verifiedForSendingStatus && d.dkimStatus === "SUCCESS",
    );
    expect(verifiedDomain.verifiedForSendingStatus).toBe(true);
    expect(verifiedDomain.dkimStatus).toBe("SUCCESS");

    const verifiedEmail = await waitFor(
      () => ses.getIdentity(t, "sender@ses-demo.local"),
      (d) => d.verifiedForSendingStatus && d.verificationStatus === "SUCCESS",
    );
    expect(verifiedEmail.verifiedForSendingStatus).toBe(true);

    const simpleSend = await ses.sendTestEmail(t, {
      from: "noreply@mail.ses-demo.local",
      to: ["rcpt@ses-demo.local"],
      configurationSetName: "it-transactional",
      mode: "simple",
      subject: "Simple test",
      text: "Hello plain text",
      html: "<p>Hello HTML</p>",
    });
    expect(simpleSend.messageId).toBeTruthy();

    const tplSend = await ses.sendTestEmail(t, {
      from: "sender@ses-demo.local",
      to: ["rcpt@ses-demo.local"],
      mode: "template",
      templateName: "it-welcome",
      templateData: JSON.stringify({ name: "Grace" }),
    });
    expect(tplSend.messageId).toBeTruthy();

    // 7. Suppression list (requires production access enabled above)
    await ses.putSuppressedDestination(t, "bounced@ses-demo.local", "BOUNCE");
    const suppressed = await ses.listSuppressedDestinations(t);
    expect(suppressed.some((s) => s.emailAddress === "bounced@ses-demo.local" && s.reason === "BOUNCE")).toBe(true);
    await ses.deleteSuppressedDestination(t, "bounced@ses-demo.local");
    expect((await ses.listSuppressedDestinations(t)).some((s) => s.emailAddress === "bounced@ses-demo.local")).toBe(
      false,
    );

    // 8. Contact lists & Contacts
    const list = await ses.createContactList(t, {
      name: "it-newsletter",
      description: "Release notes",
      topics: [{ topicName: "updates", displayName: "Updates", defaultSubscriptionStatus: "OPT_IN" }],
    });
    expect(list.name).toBe("it-newsletter");
    expect(list.topics).toHaveLength(1);

    await ses.createContact(t, "it-newsletter", {
      emailAddress: "sub@ses-demo.local",
      unsubscribeAll: false,
      topicPreferences: [{ topicName: "updates", subscriptionStatus: "OPT_IN" }],
    });
    const contacts = await ses.listContacts(t, "it-newsletter");
    expect(contacts.some((c) => c.emailAddress === "sub@ses-demo.local")).toBe(true);

    // 9. Teardown
    await ses.deleteContact(t, "it-newsletter", "sub@ses-demo.local");
    await ses.deleteContactList(t, "it-newsletter");
    await ses.deleteEventDestination(t, "it-transactional", "sns-alerts");
    await ses.deleteConfigurationSet(t, "it-transactional");
    await sns.send(new DeleteTopicCommand({ TopicArn: topicArn }));
    await ses.deleteTemplate(t, "it-welcome");
    await ses.deleteIdentity(t, "sender@ses-demo.local");
    await ses.deleteIdentity(t, "mail.ses-demo.local");
    await r53.deleteHostedZone(t, { id: zone.id, force: true });

    // Verify sesv2 CLI snippets were recorded
    const calls = listCalls({ port });
    expect(calls.some((c) => c.service === "sesv2" && c.snippets.cli.startsWith("aws sesv2 "))).toBe(true);
  }, 60_000);
});
