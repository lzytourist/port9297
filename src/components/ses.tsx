"use client";

import { useState } from "react";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Textarea from "@cloudscape-design/components/textarea";
import { mutate } from "swr";
import { useApi } from "@/components/InstanceProvider";
import { S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { s3TagsError } from "@/lib/s3";
import {
  sendEmailFormError,
  sesVerificationIndicator,
  type ConfigurationSetItem,
  type EmailIdentitySummary,
  type EmailTemplateItem,
  type TagPair,
} from "@/lib/ses";

export function sesCrumbs(...extra: { text: string; href: string }[]) {
  return [{ text: "Amazon SES", href: "/ses" }, ...extra];
}

export function identityHref(identity: string): string {
  return `/ses/identities/identity?identity=${encodeURIComponent(identity)}`;
}

export function configSetHref(name: string): string {
  return `/ses/configuration-sets/set?name=${encodeURIComponent(name)}`;
}

export function refreshSes() {
  void mutate((key) => {
    const p = Array.isArray(key) ? key[0] : key;
    return typeof p === "string" && (p.startsWith("/api/ses/") || p.startsWith("/api/overview"));
  });
}

export function copyable(value: string, label: string) {
  return (
    <CopyToClipboard
      variant="inline"
      textToCopy={value}
      copyButtonAriaLabel={`Copy ${label}`}
      copySuccessText={`${label} copied`}
      copyErrorText={`Failed to copy ${label}`}
    />
  );
}

export function SesVerificationBadge({ status }: { status: string }) {
  const ind = sesVerificationIndicator(status);
  return <StatusIndicator type={ind.type}>{ind.label}</StatusIndicator>;
}

function parseAddresses(raw: string): string[] {
  return raw
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function SendTestEmailModal({
  defaultFrom = "",
  defaultConfigSet = "",
  onDismiss,
}: {
  defaultFrom?: string;
  defaultConfigSet?: string;
  onDismiss: () => void;
}) {
  const { data: identities = [] } = useApi<EmailIdentitySummary[]>("/api/ses/identities");
  const { data: templates = [] } = useApi<EmailTemplateItem[]>("/api/ses/templates");
  const { data: configSets = [] } = useApi<ConfigurationSetItem[]>("/api/ses/configuration-sets");

  const [mode, setMode] = useState<"simple" | "template">("simple");
  const [from, setFrom] = useState(defaultFrom);
  const [toRaw, setToRaw] = useState("recipient@example.com");
  const [ccRaw, setCcRaw] = useState("");
  const [replyToRaw, setReplyToRaw] = useState("");
  const [configurationSetName, setConfigurationSetName] = useState(defaultConfigSet);
  const [subject, setSubject] = useState("Test email from Port9297");
  const [text, setText] = useState("Hello from Amazon SES running on aws-emulator!");
  const [html, setHtml] = useState("<p>Hello from <strong>Amazon SES</strong> running on aws-emulator!</p>");
  const [templateName, setTemplateName] = useState("");
  const [templateData, setTemplateData] = useState('{\n  "name": "Ada"\n}');
  const [sentMessageId, setSentMessageId] = useState<string | null>(null);

  const to = parseAddresses(toRaw);
  const problem = sendEmailFormError({
    from,
    to,
    mode,
    subject,
    text,
    html,
    templateName,
    templateData,
  });

  const verifiedFromSuggestions = identities.map((i) => ({
    label: i.identityType === "DOMAIN" ? `noreply@${i.identity}` : i.identity,
    value: i.identityType === "DOMAIN" ? `noreply@${i.identity}` : i.identity,
    description: `${i.identityType === "DOMAIN" ? "Domain" : "Email"} · ${i.verificationStatus}`,
  }));

  const templateOptions = templates.map((t) => ({
    value: t.name,
    label: t.name,
    description: t.subject,
  }));

  const configSetOptions = [
    { value: "", label: "None (default)" },
    ...configSets.map((c) => ({ value: c.name, label: c.name })),
  ];

  return (
    <FormModal
      title="Send test email"
      submitLabel="Send test email"
      size="large"
      problem={problem}
      onDismiss={onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api<{ messageId: string }>("/api/ses/send", {
              method: "POST",
              body: JSON.stringify({
                from,
                to,
                cc: parseAddresses(ccRaw),
                replyTo: parseAddresses(replyToRaw),
                configurationSetName: configurationSetName || undefined,
                mode,
                subject,
                text,
                html,
                templateName,
                templateData,
              }),
            }),
          (r) => `Sent email (Message ID: ${r.messageId}).`,
          { inlineError: true },
        );
        if (res.ok) {
          setSentMessageId(res.value.messageId);
          refreshSes();
        }
        return res;
      }}
    >
      <SpaceBetween size="m">
        {sentMessageId && (
          <Alert type="success" header="Email accepted by Amazon SES">
            Message ID: {copyable(sentMessageId, "Message ID")}
          </Alert>
        )}

        <FormField label="Message format">
          <RadioGroup
            value={mode}
            onChange={({ detail }) => setMode(detail.value as "simple" | "template")}
            items={[
              { value: "simple", label: "Formatted (Simple)", description: "Provide Subject, plain-text, and/or HTML body." },
              { value: "template", label: "Template", description: "Render a saved SES email template with JSON data." },
            ]}
          />
        </FormField>

        <ColumnLayout columns={2}>
          <FormField
            label="From address"
            description="Must match a verified email identity or domain."
          >
            <SpaceBetween size="xs">
              <Input
                value={from}
                placeholder="noreply@example.com"
                onChange={({ detail }) => setFrom(detail.value)}
              />
              {verifiedFromSuggestions.length > 0 && (
                <Select
                  placeholder="Pick from verified identities"
                  selectedOption={null}
                  options={verifiedFromSuggestions}
                  onChange={({ detail }) => {
                    if (detail.selectedOption.value) setFrom(detail.selectedOption.value);
                  }}
                />
              )}
            </SpaceBetween>
          </FormField>
          <FormField label="Configuration set - optional">
            <Select
              selectedOption={configSetOptions.find((o) => o.value === configurationSetName) ?? configSetOptions[0]}
              options={configSetOptions}
              onChange={({ detail }) => setConfigurationSetName(detail.selectedOption.value ?? "")}
            />
          </FormField>
        </ColumnLayout>

        <ColumnLayout columns={2}>
          <FormField label="To addresses" description="Comma or newline separated.">
            <Input
              value={toRaw}
              placeholder="recipient@example.com"
              onChange={({ detail }) => setToRaw(detail.value)}
            />
          </FormField>
          <FormField label="CC addresses - optional">
            <Input
              value={ccRaw}
              placeholder="cc@example.com"
              onChange={({ detail }) => setCcRaw(detail.value)}
            />
          </FormField>
        </ColumnLayout>

        <FormField label="Reply-To addresses - optional">
          <Input
            value={replyToRaw}
            placeholder="support@example.com"
            onChange={({ detail }) => setReplyToRaw(detail.value)}
          />
        </FormField>

        {mode === "simple" ? (
          <SpaceBetween size="m">
            <FormField label="Subject">
              <Input value={subject} onChange={({ detail }) => setSubject(detail.value)} />
            </FormField>
            <FormField label="Plain-text body">
              <Textarea rows={3} value={text} onChange={({ detail }) => setText(detail.value)} />
            </FormField>
            <FormField label="HTML body - optional">
              <Textarea rows={4} value={html} onChange={({ detail }) => setHtml(detail.value)} />
            </FormField>
          </SpaceBetween>
        ) : (
          <SpaceBetween size="m">
            <FormField label="Email template">
              <Select
                placeholder="Choose an email template"
                empty="No templates found. Create one on the Email templates page."
                selectedOption={templateOptions.find((o) => o.value === templateName) ?? null}
                options={templateOptions}
                onChange={({ detail }) => setTemplateName(detail.selectedOption.value ?? "")}
              />
            </FormField>
            <FormField label="Template data (JSON)" description="Key-value pairs substituted into {{variables}}.">
              <Textarea rows={5} value={templateData} onChange={({ detail }) => setTemplateData(detail.value)} />
            </FormField>
          </SpaceBetween>
        )}
      </SpaceBetween>
    </FormModal>
  );
}

export function SesTagsTab({
  kind,
  targetName,
  tags,
  onSaved,
}: {
  kind: "identity" | "config-set";
  targetName: string;
  tags: TagPair[];
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<TagPair[]>([]);

  const openEdit = () => {
    setDraft(tags.map((t) => ({ ...t })));
    setEditing(true);
  };

  return (
    <SpaceBetween size="m">
      <Table
        variant="embedded"
        items={tags}
        empty={
          <Box textAlign="center" color="inherit" padding="m">
            <b>No tags</b>
            <Box variant="p" color="text-body-secondary">
              Add key-value tags to organize and filter this SES resource.
            </Box>
          </Box>
        }
        header={
          <Header
            variant="h3"
            counter={`(${tags.length})`}
            actions={<Button onClick={openEdit}>Manage tags</Button>}
          >
            Tags
          </Header>
        }
        columnDefinitions={[
          { id: "key", header: "Key", cell: (t) => t.key },
          { id: "value", header: "Value", cell: (t) => t.value || "-" },
        ]}
      />

      {editing && (
        <FormModal
          title="Manage tags"
          submitLabel="Save tags"
          size="large"
          problem={s3TagsError(draft, 50)}
          onDismiss={() => setEditing(false)}
          onSubmit={async (run) => {
            const url = kind === "identity" ? "/api/ses/identity" : "/api/ses/configuration-sets";
            const payload =
              kind === "identity"
                ? { identity: targetName, kind: "tags", tags: draft }
                : { name: targetName, kind: "tags", tags: draft };
            const res = await run(
              () => api(url, { method: "PATCH", body: JSON.stringify(payload) }),
              `Updated tags for ${targetName}.`,
              { inlineError: true },
            );
            if (res.ok) {
              setEditing(false);
              refreshSes();
              onSaved();
            }
            return res;
          }}
        >
          <S3TagsEditor tags={draft} onChange={setDraft} max={50} />
        </FormModal>
      )}
    </SpaceBetween>
  );
}
