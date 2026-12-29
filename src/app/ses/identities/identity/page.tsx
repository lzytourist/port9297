"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import Toggle from "@cloudscape-design/components/toggle";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import {
  configSetHref,
  copyable,
  identityHref,
  refreshSes,
  SendTestEmailModal,
  sesCrumbs,
  SesTagsTab,
  SesVerificationBadge,
} from "@/components/ses";
import { api } from "@/lib/api";
import type { ConfigurationSetItem, EmailIdentityDetails } from "@/lib/ses";

function IdentityDetailView() {
  const searchParams = useSearchParams();
  const identityParam = searchParams.get("identity") ?? "";
  const router = useRouter();
  const run = useAction();

  useBreadcrumbs(
    sesCrumbs(
      { text: "Identities", href: "/ses/identities" },
      { text: identityParam || "Identity", href: identityHref(identityParam) },
    ),
  );

  const { data: detail, isLoading, error, mutate } = useApi<EmailIdentityDetails>(
    identityParam ? `/api/ses/identity?identity=${encodeURIComponent(identityParam)}` : null,
    {
      refreshInterval: (d) =>
        d && (d.verificationStatus === "PENDING" || d.dkimStatus === "PENDING") ? 2000 : 0,
    },
  );
  const { data: configSets = [] } = useApi<ConfigurationSetItem[]>("/api/ses/configuration-sets");

  const [busy, setBusy] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [configSetDraft, setConfigSetDraft] = useState<string | null>(null);

  if (!identityParam) {
    return <Alert type="error">No email identity specified.</Alert>;
  }
  if (error) {
    return <Alert type="error">{error.message}</Alert>;
  }

  const effectiveConfigSet = configSetDraft ?? detail?.configurationSetName ?? "";
  const configSetOptions = [
    { value: "", label: "None" },
    ...configSets.map((c) => ({ value: c.name, label: c.name })),
  ];

  const patchIdentity = async (payload: Record<string, unknown>, message: string) => {
    setBusy(true);
    const res = await run(
      () =>
        api("/api/ses/identity", {
          method: "PATCH",
          body: JSON.stringify({ identity: identityParam, ...payload }),
        }),
      message,
    );
    setBusy(false);
    if (res.ok) {
      refreshSes();
      void mutate();
    }
    return res;
  };

  const publishDkim = async () => {
    if (!detail?.matchedZoneId) return;
    setBusy(true);
    const res = await run(
      () =>
        api<{ createdCount: number; zoneName: string }>("/api/ses/identity", {
          method: "PATCH",
          body: JSON.stringify({
            identity: detail.identity,
            kind: "publish-dkim",
            zoneId: detail.matchedZoneId,
          }),
        }),
      (r) => `Published ${r.createdCount} Easy DKIM CNAME records to Route 53 zone ${r.zoneName}.`,
    );
    setBusy(false);
    if (res.ok) {
      refreshSes();
      void mutate();
    }
  };

  const defaultFrom = detail
    ? detail.identityType === "DOMAIN"
      ? `noreply@${detail.identity}`
      : detail.identity
    : "";

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
              <Button disabled={!detail} onClick={() => setSendOpen(true)}>
                Send test email
              </Button>
              <Button disabled={!detail} onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            </SpaceBetween>
          }
        >
          {identityParam}
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Summary</Header>}>
          {isLoading || !detail ? (
            <StatusIndicator type="loading">Loading identity</StatusIndicator>
          ) : (
            <ColumnLayout columns={4} variant="text-grid">
              <Field label="Identity status">
                <SesVerificationBadge status={detail.verificationStatus} />
              </Field>
              <Field label="Identity type">
                {detail.identityType === "DOMAIN" ? "Domain" : "Email address"}
              </Field>
              <Field label="DKIM status">
                <SesVerificationBadge status={detail.dkimStatus} />
              </Field>
              <Field label="Default configuration set">
                {detail.configurationSetName ? (
                  <ConsoleLink href={configSetHref(detail.configurationSetName)}>
                    {detail.configurationSetName}
                  </ConsoleLink>
                ) : (
                  "None"
                )}
              </Field>
              <Field label="ARN">{copyable(detail.arn, "ARN")}</Field>
            </ColumnLayout>
          )}
        </Container>

        {detail && (
          <Tabs
            tabs={[
              {
                id: "auth",
                label: "Authentication",
                content: (
                  <SpaceBetween size="l">
                    <Container
                      header={
                        <Header
                          variant="h2"
                          description="Easy DKIM cryptographically signs outbound messages using RSA-2048 keys."
                        >
                          DomainKeys Identified Mail (DKIM)
                        </Header>
                      }
                    >
                      <SpaceBetween size="m">
                        <Toggle
                          checked={detail.dkimSigningEnabled}
                          disabled={busy}
                          onChange={({ detail: ev }) =>
                            void patchIdentity(
                              { kind: "dkim-signing", enabled: ev.checked },
                              ev.checked ? "Enabled DKIM signing." : "Disabled DKIM signing.",
                            )
                          }
                        >
                          DKIM signatures {detail.dkimSigningEnabled ? "enabled" : "disabled"}
                        </Toggle>

                        {detail.identityType === "DOMAIN" && (
                          <SpaceBetween size="m">
                            {detail.matchedZoneId ? (
                              <Alert
                                type="info"
                                header={`Matching Route 53 hosted zone found: ${detail.matchedZoneName}`}
                                action={
                                  <SpaceBetween direction="horizontal" size="xs">
                                    <Button
                                      onClick={() =>
                                        router.push(
                                          `/route53/hosted-zones/zone?id=${encodeURIComponent(detail.matchedZoneId!)}`,
                                        )
                                      }
                                    >
                                      Open hosted zone
                                    </Button>
                                    <Button variant="primary" loading={busy} onClick={() => void publishDkim()}>
                                      Publish DKIM records to Route 53
                                    </Button>
                                  </SpaceBetween>
                                }
                              >
                                Publish all {detail.dkimRecords.length} Easy DKIM CNAME records directly into Route 53
                                with one click.
                              </Alert>
                            ) : (
                              <Alert type="info">
                                No matching Route 53 hosted zone was found for <b>{detail.identity}</b>. Create a hosted
                                zone in <ConsoleLink href="/route53/hosted-zones">Route 53</ConsoleLink> to publish
                                these CNAME records in one click.
                              </Alert>
                            )}

                            <Table
                              variant="embedded"
                              items={detail.dkimRecords}
                              header={<Header variant="h3">Publish DNS records (CNAME)</Header>}
                              empty={<Box color="text-body-secondary">No DKIM records returned for this domain.</Box>}
                              columnDefinitions={[
                                { id: "type", header: "Type", cell: (r) => r.type },
                                { id: "name", header: "Name", cell: (r) => copyable(r.name, "CNAME name") },
                                { id: "value", header: "Value", cell: (r) => copyable(r.value, "CNAME value") },
                              ]}
                            />
                          </SpaceBetween>
                        )}
                      </SpaceBetween>
                    </Container>
                  </SpaceBetween>
                ),
              },
              {
                id: "settings",
                label: "Notifications & configuration set",
                content: (
                  <SpaceBetween size="l">
                    <Container header={<Header variant="h2">Feedback notifications</Header>}>
                      <Toggle
                        checked={detail.feedbackForwardingStatus}
                        disabled={busy}
                        onChange={({ detail: ev }) =>
                          void patchIdentity(
                            { kind: "feedback", enabled: ev.checked },
                            ev.checked
                              ? "Enabled email feedback forwarding."
                              : "Disabled email feedback forwarding.",
                          )
                        }
                      >
                        Email feedback forwarding (bounces and complaints)
                      </Toggle>
                    </Container>

                    <Container header={<Header variant="h2">Default configuration set</Header>}>
                      <SpaceBetween size="m">
                        <FormField
                          label="Configuration set"
                          description="Automatically applied to emails sent from this identity unless overridden per message."
                        >
                          <Select
                            selectedOption={
                              configSetOptions.find((o) => o.value === effectiveConfigSet) ?? {
                                value: effectiveConfigSet,
                                label: effectiveConfigSet,
                              }
                            }
                            options={configSetOptions}
                            onChange={({ detail: ev }) => setConfigSetDraft(ev.selectedOption.value ?? "")}
                          />
                        </FormField>
                        <Button
                          variant="primary"
                          loading={busy}
                          disabled={effectiveConfigSet === (detail.configurationSetName ?? "")}
                          onClick={async () => {
                            const res = await patchIdentity(
                              { kind: "configuration-set", configurationSetName: effectiveConfigSet || null },
                              effectiveConfigSet
                                ? `Assigned default configuration set ${effectiveConfigSet}.`
                                : "Cleared default configuration set.",
                            );
                            if (res.ok) setConfigSetDraft(null);
                          }}
                        >
                          Save configuration set
                        </Button>
                      </SpaceBetween>
                    </Container>
                  </SpaceBetween>
                ),
              },
              {
                id: "tags",
                label: `Tags (${detail.tags.length})`,
                content: (
                  <SesTagsTab
                    kind="identity"
                    targetName={detail.identity}
                    tags={detail.tags}
                    onSaved={() => void mutate()}
                  />
                ),
              },
            ]}
          />
        )}

        {sendOpen && detail && (
          <SendTestEmailModal
            defaultFrom={defaultFrom}
            defaultConfigSet={detail.configurationSetName ?? ""}
            onDismiss={() => setSendOpen(false)}
          />
        )}

        {confirmDelete && detail && (
          <ConfirmModal
            visible
            title="Delete identity"
            confirmLabel="Delete"
            onDismiss={() => setConfirmDelete(false)}
            onConfirm={async () => {
              const res = await run(
                () =>
                  api(`/api/ses/identity?identity=${encodeURIComponent(detail.identity)}`, {
                    method: "DELETE",
                  }),
                `Deleted identity ${detail.identity}.`,
              );
              if (res.ok) {
                refreshSes();
                router.push("/ses/identities");
              }
            }}
          >
            Delete identity <b>{detail.identity}</b>?
          </ConfirmModal>
        )}
      </SpaceBetween>
    </ContentLayout>
  );
}

export default function SesIdentityDetailPage() {
  return (
    <Suspense fallback={<StatusIndicator type="loading">Loading identity</StatusIndicator>}>
      <IdentityDetailView />
    </Suspense>
  );
}
