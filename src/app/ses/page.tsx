"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Toggle from "@cloudscape-design/components/toggle";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import {
  identityHref,
  refreshSes,
  SendTestEmailModal,
  sesCrumbs,
  SesVerificationBadge,
} from "@/components/ses";
import { api } from "@/lib/api";
import type { EmailIdentitySummary, SesAccountSummary } from "@/lib/ses";

interface SesDashboardData {
  account: SesAccountSummary;
  counts: {
    identities: number;
    verifiedIdentities: number;
    templates: number;
    configurationSets: number;
    suppressed: number;
    contactLists: number;
  };
  identities: EmailIdentitySummary[];
}

export default function SesDashboardPage() {
  useBreadcrumbs(sesCrumbs({ text: "Account dashboard", href: "/ses" }));
  const router = useRouter();
  const run = useAction();
  const [busy, setBusy] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);

  const { data, isLoading, mutate } = useApi<SesDashboardData>("/api/ses/account", {
    refreshInterval: (d) => (d?.identities.some((i) => i.verificationStatus === "PENDING") ? 2000 : 0),
  });
  const account = data?.account;
  const counts = data?.counts;

  const exitSandbox = async () => {
    setBusy(true);
    const res = await run(
      () =>
        api("/api/ses/account", {
          method: "PATCH",
          body: JSON.stringify({ kind: "exit-sandbox" }),
        }),
      "Production access enabled for Amazon SES.",
    );
    setBusy(false);
    if (res.ok) {
      refreshSes();
      void mutate();
    }
  };

  const toggleSending = async (enabled: boolean) => {
    setBusy(true);
    const res = await run(
      () =>
        api("/api/ses/account", {
          method: "PATCH",
          body: JSON.stringify({ kind: "sending", enabled }),
        }),
      enabled ? "Enabled email sending for this account." : "Paused email sending for this account.",
    );
    setBusy(false);
    if (res.ok) {
      refreshSes();
      void mutate();
    }
  };

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Manage verified identities, Easy DKIM, email templates, configuration sets, and local email sending."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
              <Button onClick={() => setSendOpen(true)}>Send test email</Button>
              <Button variant="primary" onClick={() => router.push("/ses/identities")}>
                Create identity
              </Button>
            </SpaceBetween>
          }
        >
          Account dashboard
        </Header>
      }
    >
      <SpaceBetween size="l">
        {account && !account.productionAccessEnabled && (
          <Alert
            type="warning"
            header="Your Amazon SES account is in the sandbox"
            action={
              <Button loading={busy} onClick={() => void exitSandbox()}>
                Enable production access
              </Button>
            }
          >
            In the sandbox, sending is restricted and account-level suppression list writes are blocked. Click{" "}
            <b>Enable production access</b> to immediately move this local emulator account out of the sandbox via{" "}
            <code>PutAccountDetails</code>.
          </Alert>
        )}

        <Container
          header={
            <Header
              variant="h2"
              description="Sending status, access mode, and 24-hour sending quotas reported by GetAccount."
            >
              Sending overview
            </Header>
          }
        >
          <ColumnLayout columns={4} variant="text-grid">
            <Field label="Account access">
              {isLoading ? (
                <StatusIndicator type="loading">Loading</StatusIndicator>
              ) : account?.productionAccessEnabled ? (
                <StatusIndicator type="success">Production access</StatusIndicator>
              ) : (
                <StatusIndicator type="warning">Sandbox</StatusIndicator>
              )}
            </Field>
            <Field label="Account sending">
              {account ? (
                <Toggle
                  checked={account.sendingEnabled}
                  disabled={busy}
                  onChange={({ detail }) => void toggleSending(detail.checked)}
                >
                  {account.sendingEnabled ? "Enabled" : "Paused"}
                </Toggle>
              ) : (
                "-"
              )}
            </Field>
            <Field label="24-hour sending quota">
              <Box variant="awsui-value-large">
                {account ? `${account.sentLast24Hours} / ${account.max24HourSend}` : "-"}
              </Box>
            </Field>
            <Field label="Maximum send rate">
              <Box variant="awsui-value-large">
                {account ? `${account.maxSendRate} email/sec` : "-"}
              </Box>
            </Field>
          </ColumnLayout>
        </Container>

        <Container header={<Header variant="h2">Resources summary</Header>}>
          <ColumnLayout columns={5} variant="text-grid">
            <Field label="Identities">
              <ConsoleLink href="/ses/identities">
                <Box variant="awsui-value-large" tagOverride="span">
                  {counts?.identities ?? "-"}
                </Box>
              </ConsoleLink>
            </Field>
            <Field label="Email templates">
              <ConsoleLink href="/ses/templates">
                <Box variant="awsui-value-large" tagOverride="span">
                  {counts?.templates ?? "-"}
                </Box>
              </ConsoleLink>
            </Field>
            <Field label="Configuration sets">
              <ConsoleLink href="/ses/configuration-sets">
                <Box variant="awsui-value-large" tagOverride="span">
                  {counts?.configurationSets ?? "-"}
                </Box>
              </ConsoleLink>
            </Field>
            <Field label="Suppression list">
              <ConsoleLink href="/ses/suppression-list">
                <Box variant="awsui-value-large" tagOverride="span">
                  {counts?.suppressed ?? "-"}
                </Box>
              </ConsoleLink>
            </Field>
            <Field label="Contact lists">
              <ConsoleLink href="/ses/contact-lists">
                <Box variant="awsui-value-large" tagOverride="span">
                  {counts?.contactLists ?? "-"}
                </Box>
              </ConsoleLink>
            </Field>
          </ColumnLayout>
        </Container>

        <Table
          loading={isLoading}
          items={data?.identities ?? []}
          header={
            <Header
              variant="h2"
              counter={`(${counts?.identities ?? 0})`}
              actions={<Button onClick={() => router.push("/ses/identities")}>View all identities</Button>}
            >
              Verified identities
            </Header>
          }
          empty={
            <Box textAlign="center" color="inherit" padding="l">
              <b>No email identities</b>
              <Box variant="p" color="text-body-secondary">
                Create a domain or email address identity to start sending emails.
              </Box>
              <Button onClick={() => router.push("/ses/identities")}>Create identity</Button>
            </Box>
          }
          columnDefinitions={[
            {
              id: "identity",
              header: "Identity",
              cell: (item) => <ConsoleLink href={identityHref(item.identity)}>{item.identity}</ConsoleLink>,
            },
            {
              id: "type",
              header: "Identity type",
              cell: (item) => (item.identityType === "DOMAIN" ? "Domain" : "Email address"),
            },
            {
              id: "status",
              header: "Identity status",
              cell: (item) => <SesVerificationBadge status={item.verificationStatus} />,
            },
            {
              id: "sending",
              header: "Sending",
              cell: (item) => (
                <StatusIndicator type={item.sendingEnabled ? "success" : "stopped"}>
                  {item.sendingEnabled ? "Enabled" : "Disabled"}
                </StatusIndicator>
              ),
            },
          ]}
        />

        {sendOpen && <SendTestEmailModal onDismiss={() => setSendOpen(false)} />}
      </SpaceBetween>
    </ContentLayout>
  );
}
