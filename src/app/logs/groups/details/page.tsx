"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Tabs from "@cloudscape-design/components/tabs";
import { DeleteGroupsModal, DeletionProtectionModal, groupCrumbs, RetentionModal, useLogGroup } from "@/components/logs";
import {
  AnomalyDetectionTab,
  ContributorInsightsTab,
  DataProtectionTab,
  FieldIndexesTab,
  MetricFiltersTab,
  StreamsTab,
  SubscriptionFiltersTab,
  TagsTab,
  TransformerTab,
} from "@/components/logs-tabs";
import { useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { formatDate } from "@/lib/format";
import { bytesLabel, groupPageHref, insightsHref, logClassLabel, retentionLabel, tailHref } from "@/lib/logs";

export default function LogGroupPage() {
  return (
    <Suspense>
      <LogGroup />
    </Suspense>
  );
}

function LogGroup() {
  const params = useSearchParams();
  const name = params.get("name") ?? "";
  const router = useRouter();
  const [tab, setTab] = useState(params.get("tab") ?? "streams");
  const [modal, setModal] = useState<"retention" | "protection" | "delete" | null>(null);
  const { data: group, error, isLoading } = useLogGroup(name);
  useBreadcrumbs(groupCrumbs(name));
  if (isLoading) return <StatusIndicator type="loading">Loading log group</StatusIndicator>;
  if (error || !group) return <Alert type="error" header="Couldn't load the log group">{error?.message}</Alert>;
  const go = (page: string, extra?: Record<string, string>) => router.push(groupPageHref(page, name, extra));
  const props = { group };
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <ButtonDropdown
              items={[
                { id: "retention", text: "Edit retention setting" },
                { id: "protection", text: "Edit deletion protection" },
                { id: "metric-filter", text: "Create metric filter" },
                {
                  id: "subscriptions",
                  text: "Subscription filters",
                  items: [
                    { id: "sub-lambda", text: "Create Lambda subscription filter" },
                    { id: "sub-kinesis", text: "Create Kinesis subscription filter" },
                  ],
                },
                { id: "export", text: "Export data to Amazon S3" },
                { id: "data-protection", text: "Create data protection policy", disabled: group.dataProtection === "ACTIVATED" },
                { id: "delete", text: "Delete log group" },
              ]}
              onItemClick={({ detail }) => {
                if (detail.id === "retention" || detail.id === "protection" || detail.id === "delete") setModal(detail.id);
                else if (detail.id.startsWith("sub-")) go("subscription-filter", { type: detail.id.slice(4) });
                else go(detail.id);
              }}
            >
              Actions
            </ButtonDropdown>
            <Button onClick={() => router.push(insightsHref([name]))}>View in Logs Insights</Button>
            <Button onClick={() => router.push(tailHref([name]))}>Start tailing</Button>
            <Button variant="primary" onClick={() => go("search")}>
              Search log group
            </Button>
          </SpaceBetween>
        }
      >
        {name}
      </Header>
      <Container header={<Header variant="h2">Log group details</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="Log class">{logClassLabel(group.logClass)}</Field>
          <Field label="ARN">{group.arn}</Field>
          <Field label="Creation time">{formatDate(group.createdAt)}</Field>
          <Field label="Retention">{retentionLabel(group.retentionDays)}</Field>
          <Field label="Stored bytes">{bytesLabel(group.storedBytes)}</Field>
          <Field label="Metric filters">{group.metricFilterCount}</Field>
          <Field label="KMS key ID">{group.kmsKeyId ?? "-"}</Field>
          <Field label="Data protection">{group.dataProtection === "ACTIVATED" ? <StatusIndicator type="success">Activated</StatusIndicator> : "-"}</Field>
          <Field label="Deletion protection">{group.deletionProtection ? <StatusIndicator type="success">On</StatusIndicator> : "Off"}</Field>
        </ColumnLayout>
      </Container>
      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          { id: "streams", label: "Log streams", content: <StreamsTab {...props} /> },
          { id: "tags", label: "Tags", content: <TagsTab {...props} /> },
          { id: "anomalies", label: "Anomaly detection", content: <AnomalyDetectionTab {...props} /> },
          { id: "metric-filters", label: "Metric filters", content: <MetricFiltersTab {...props} /> },
          { id: "subscription-filters", label: "Subscription filters", content: <SubscriptionFiltersTab {...props} /> },
          { id: "contributor-insights", label: "Contributor Insights", content: <ContributorInsightsTab {...props} /> },
          { id: "data-protection", label: "Data protection", content: <DataProtectionTab {...props} /> },
          { id: "field-indexes", label: "Field indexes", content: <FieldIndexesTab {...props} /> },
          { id: "transformer", label: "Transformer", content: <TransformerTab {...props} /> },
        ]}
      />
      {modal === "retention" && <RetentionModal groups={[group]} onDismiss={() => setModal(null)} onDone={() => setModal(null)} />}
      {modal === "protection" && <DeletionProtectionModal group={group} onDismiss={() => setModal(null)} onDone={() => setModal(null)} />}
      {modal === "delete" && <DeleteGroupsModal groups={[group]} onDismiss={() => setModal(null)} onDeleted={() => router.push("/logs/groups")} />}
    </SpaceBetween>
  );
}
