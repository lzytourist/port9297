import { describe, expect, it } from "vitest";
import {
  buildDkimRecords,
  configSetFormError,
  contactListFormError,
  identityFormError,
  isValidEmailAddress,
  isValidSesDomain,
  sendEmailFormError,
  SES_EVENT_TYPES,
  sesVerificationIndicator,
  STARTER_EMAIL_TEMPLATES,
  SUPPRESSION_REASONS,
  suppressionFormError,
  templateFormError,
} from "@/lib/ses";

describe("SES DKIM records & verification indicators", () => {
  it("builds 3 Easy DKIM CNAME records with trailing dots", () => {
    const records = buildDkimRecords("Mail.Example.COM.", ["tok1", "tok2", "tok3"]);
    expect(records).toEqual([
      { name: "tok1._domainkey.mail.example.com.", type: "CNAME", value: "tok1.dkim.amazonses.com." },
      { name: "tok2._domainkey.mail.example.com.", type: "CNAME", value: "tok2.dkim.amazonses.com." },
      { name: "tok3._domainkey.mail.example.com.", type: "CNAME", value: "tok3.dkim.amazonses.com." },
    ]);
    expect(buildDkimRecords("", ["tok1"])).toEqual([]);
  });

  it("maps SES verification statuses to Cloudscape indicators", () => {
    expect(sesVerificationIndicator("SUCCESS")).toEqual({ type: "success", label: "Verified" });
    expect(sesVerificationIndicator("PENDING").type).toBe("pending");
    expect(sesVerificationIndicator("NOT_STARTED").label).toBe("Not started");
    expect(sesVerificationIndicator("TEMPORARY_FAILURE").type).toBe("warning");
    expect(sesVerificationIndicator("FAILED").type).toBe("error");
    expect(sesVerificationIndicator("UNKNOWN").type).toBe("stopped");
  });
});

describe("SES validators & starter templates", () => {
  it("validates domains, email addresses, and identities", () => {
    expect(isValidEmailAddress("noreply@example.com")).toBe(true);
    expect(isValidEmailAddress("bad-email")).toBe(false);
    expect(isValidSesDomain("mail.example.com")).toBe(true);
    expect(isValidSesDomain("localhost")).toBe(false);

    expect(identityFormError({ identity: "mail.example.com", kind: "DOMAIN" })).toBeNull();
    expect(identityFormError({ identity: "user@example.com", kind: "DOMAIN" })).toMatch(/not a valid domain/);
    expect(identityFormError({ identity: "user@example.com", kind: "EMAIL_ADDRESS" })).toBeNull();
    expect(identityFormError({ identity: "example.com", kind: "EMAIL_ADDRESS" })).toMatch(/not a valid email/);
    expect(identityFormError({ identity: "" })).toMatch(/Enter/);
  });

  it("validates email templates, configuration sets, and contact lists", () => {
    expect(templateFormError({ name: "welcome_1", subject: "Hi", html: "<p>Hi</p>", text: "" })).toBeNull();
    expect(templateFormError({ name: "bad name!", subject: "Hi", html: "<p>Hi</p>", text: "" })).toMatch(/1–64/);
    expect(templateFormError({ name: "ok", subject: "", html: "<p>Hi</p>", text: "" })).toMatch(/subject/);
    expect(templateFormError({ name: "ok", subject: "Hi", html: "", text: "" })).toMatch(/HTML body or a plain-text/);

    expect(configSetFormError("transactional-prod")).toBeNull();
    expect(configSetFormError("bad name")).toMatch(/1–64/);

    expect(contactListFormError({ name: "newsletter-list" })).toBeNull();
    expect(contactListFormError({ name: "" })).toMatch(/Enter/);
  });

  it("validates send-email and suppression inputs", () => {
    expect(
      sendEmailFormError({
        from: "sender@example.com",
        to: ["rcpt@example.com"],
        mode: "simple",
        subject: "Hello",
        text: "World",
      }),
    ).toBeNull();
    expect(
      sendEmailFormError({
        from: "bad",
        to: ["rcpt@example.com"],
        mode: "simple",
        subject: "Hello",
        text: "World",
      }),
    ).toMatch(/not a valid email/);
    expect(
      sendEmailFormError({
        from: "sender@example.com",
        to: [],
        mode: "simple",
        subject: "Hello",
        text: "World",
      }),
    ).toMatch(/at least one/);
    expect(
      sendEmailFormError({
        from: "sender@example.com",
        to: ["rcpt@example.com"],
        mode: "template",
        templateName: "welcome",
        templateData: '{"name":"Ada"}',
      }),
    ).toBeNull();
    expect(
      sendEmailFormError({
        from: "sender@example.com",
        to: ["rcpt@example.com"],
        mode: "template",
        templateName: "welcome",
        templateData: "not-json",
      }),
    ).toMatch(/valid JSON/);

    expect(suppressionFormError({ emailAddress: "bounced@example.com", reason: "BOUNCE" })).toBeNull();
    expect(suppressionFormError({ emailAddress: "bounced@example.com", reason: "OTHER" })).toMatch(/BOUNCE/);
  });

  it("provides valid starter templates and constants", () => {
    expect(SES_EVENT_TYPES).toContain("BOUNCE");
    expect(SUPPRESSION_REASONS).toEqual(["BOUNCE", "COMPLAINT"]);
    expect(STARTER_EMAIL_TEMPLATES.length).toBeGreaterThanOrEqual(2);
    for (const t of STARTER_EMAIL_TEMPLATES) {
      expect(templateFormError(t)).toBeNull();
      expect(() => JSON.parse(t.sampleData)).not.toThrow();
    }
  });
});
