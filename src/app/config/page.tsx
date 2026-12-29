"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { cfgCrumbs, ComplianceBadge, refreshConfig, ruleHref, SetupRecorderModal } from "@/components/aws-config";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import type {
  ConfigRecorderStatusItem,
  ConfigRuleItem,
  DiscoveredResourceCountItem,
} from "@/lib/aws-config";
import { formatDate } from "@/lib/format";

interface ConfigDashboardPayload {
  recorder: ConfigRecorderStatusItem;
  totalResources: number;
  resourceCounts: DiscoveredResourceCountItem[];
  rulesSummary: { total: number; compliant: number; nonCompliant: number };
  rules: ConfigRuleItem[];
  buckets: { name: string }[];
}

export default function ConfigDashboardPage() {
  useBreadcrumbs(cfgCrumbs({ text: "Dashboard", href: "/config" }));
  const router = useRouter();
  const run = useAction();
  const [busy, setBusy] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);

  const { data, isLoading, mutate } = useApi<ConfigDashboardPayload>("/api/config/dashboard");
  const rec = data?.recorder;

  const toggleRecording = async () => {
    if (!rec) return;
    setBusy(true);
    const res = await run(
      () =>
        api("/api/config/dashboard", {
          method: "PATCH",
          body: JSON.stringify({ name: rec.recorderName, recording: !rec.recording }),
        }),
      rec.recording ? "Stopped AWS Config recording." : "Started AWS Config recording.",
    );
    setBusy(false);
    if (res.ok) {
      refreshConfig();
      void mutate();
    }
  };

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description="Continuously discover resources across your emulator, evaluate live AWS Managed & custom Lambda Config rules, and query resource configurations with SQL."
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
            <Button onClick={() => router.push("/config/advanced-queries")}>Advanced queries</Button>
            {rec?.configured ? (
              <Button loading={busy} onClick={() => void toggleRecording()}>
                {rec.recording ? "Stop recording" : "Start recording"}
              </Button>
            ) : (
              <Button variant="primary" onClick={() => setSetupOpen(true)}>
                1-Click Set Up AWS Config
              </Button>
            )}
          </SpaceBetween>
        }
      >
        AWS Config dashboard
      </Header>

      {rec && !rec.configured && (
        <Alert
          type="info"
          header="AWS Config recorder is not set up yet"
          action={
            <Button variant="primary" onClick={() => setSetupOpen(true)}>
              1-Click Set Up AWS Config
            </Button>
          }
        >
          Click <b>1-Click Set Up AWS Config</b> to create the delivery S3 bucket &amp; policy, IAM role, configuration
          recorder, and start discovering resources immediately.
        </Alert>
      )}

      <ColumnLayout columns={4}>
        <Container header={<Header variant="h2">Recorder</Header>}>
          <SpaceBetween size="xs">
            <StatusIndicator type={rec?.recording ? "success" : rec?.configured ? "stopped" : "pending"}>
              {rec?.recording ? "Recording ON" : rec?.configured ? "Recording OFF" : "Not configured"}
            </StatusIndicator>
            <Box color="text-body-secondary">Bucket: {rec?.s3BucketName || "-"}</Box>
          </SpaceBetween>
        </Container>
        <Container header={<Header variant="h2">Discovered resources</Header>}>
          <SpaceBetween size="xs">
            <Box variant="awsui-value-large">{data?.totalResources ?? (isLoading ? "…" : 0)}</Box>
            <ConsoleLink href="/config/resources">View resource inventory</ConsoleLink>
          </SpaceBetween>
        </Container>
        <Container header={<Header variant="h2">Compliant rules</Header>}>
          <SpaceBetween size="xs">
            <Box variant="awsui-value-large">{data?.rulesSummary.compliant ?? (isLoading ? "…" : 0)}</Box>
            <Box color="text-body-secondary">of {data?.rulesSummary.total ?? 0} total rules</Box>
          </SpaceBetween>
        </Container>
        <Container header={<Header variant="h2">Noncompliant rules</Header>}>
          <SpaceBetween size="xs">
            <Box variant="awsui-value-large" color={(data?.rulesSummary.nonCompliant ?? 0) > 0 ? "text-status-error" : "inherit"}>
              {data?.rulesSummary.nonCompliant ?? (isLoading ? "…" : 0)}
            </Box>
            <ConsoleLink href="/config/rules">Manage rules</ConsoleLink>
          </SpaceBetween>
        </Container>
      </ColumnLayout>

      {rec?.configured && (
        <Container header={<Header variant="h2">Recorder settings</Header>}>
          <ColumnLayout columns={3} variant="text-grid">
            <Field label="Recorder name">{rec.recorderName}</Field>
            <Field label="Delivery bucket">{rec.s3BucketName || "-"}</Field>
            <Field label="Last status">{rec.lastStatus || "-"}</Field>
            <Field label="IAM role ARN">{rec.roleArn || "-"}</Field>
            <Field label="Scope">{rec.allSupported ? "All supported types" : "Custom"}</Field>
            <Field label="Last started">{rec.lastStartTime ? formatDate(rec.lastStartTime) : "-"}</Field>
          </ColumnLayout>
        </Container>
      )}

      <ColumnLayout columns={2}>
        <Container
          header={
            <Header
              variant="h2"
              counter={`(${data?.resourceCounts.length ?? 0})`}
              actions={<ConsoleLink href="/config/resources">Open inventory</ConsoleLink>}
            >
              Resource inventory by type
            </Header>
          }
        >
          <Table
            variant="embedded"
            loading={isLoading}
            items={data?.resourceCounts ?? []}
            columnDefinitions={[
              {
                id: "type",
                header: "Resource type",
                cell: (r) => (
                  <ConsoleLink href={`/config/resources?type=${encodeURIComponent(r.resourceType)}`}>
                    {r.resourceType}
                  </ConsoleLink>
                ),
              },
              { id: "count", header: "Count", cell: (r) => r.count },
            ]}
            empty="No discovered resources yet."
          />
        </Container>

        <Container
          header={
            <Header
              variant="h2"
              counter={`(${data?.rules.length ?? 0})`}
              actions={<ConsoleLink href="/config/rules">View all rules</ConsoleLink>}
            >
              Config rules
            </Header>
          }
        >
          <Table
            variant="embedded"
            loading={isLoading}
            items={data?.rules ?? []}
            columnDefinitions={[
              { id: "name", header: "Rule name", cell: (r) => <ConsoleLink href={ruleHref(r.name)}>{r.name}</ConsoleLink> },
              { id: "comp", header: "Compliance", cell: (r) => <ComplianceBadge complianceType={r.complianceType} /> },
              { id: "noncomp", header: "Noncompliant", cell: (r) => r.nonCompliantCount },
            ]}
            empty="No Config rules yet."
          />
        </Container>
      </ColumnLayout>

      {setupOpen && (
        <SetupRecorderModal
          buckets={data?.buckets ?? []}
          onDismiss={() => setSetupOpen(false)}
          onSaved={() => void mutate()}
        />
      )}
    </SpaceBetween>
  );
}
