"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { cfgCrumbs, ComplianceBadge, refreshConfig, ruleHref } from "@/components/aws-config";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import type { ComplianceEvaluationItem, ConfigRuleDetails } from "@/lib/aws-config";
import { formatDate } from "@/lib/format";

export default function ConfigRuleDetailPage() {
  return (
    <Suspense>
      <ConfigRuleDetailView />
    </Suspense>
  );
}

function ConfigRuleDetailView() {
  const params = useSearchParams();
  const name = params.get("name") ?? "";
  const router = useRouter();
  const run = useAction();
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const { data: rule, isLoading, mutate } = useApi<ConfigRuleDetails>(
    name ? `/api/config/rules?name=${encodeURIComponent(name)}` : null,
  );

  useBreadcrumbs(
    cfgCrumbs(
      { text: "Rules", href: "/config/rules" },
      { text: rule?.name || name || "Rule", href: ruleHref(name) },
    ),
  );

  if (!name) return <Alert type="warning">No rule name specified.</Alert>;
  if (isLoading && !rule) return <Box padding="l">Loading Config rule…</Box>;
  if (!rule) return <Alert type="error">Config rule not found.</Alert>;

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description={rule.description || rule.arn}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setBusy(true);
                await run(
                  () =>
                    api("/api/config/rules", {
                      method: "PATCH",
                      body: JSON.stringify({ names: [rule.name] }),
                    }),
                  `Re-evaluated ${rule.name}.`,
                );
                setBusy(false);
                void mutate();
              }}
            >
              Re-evaluate
            </Button>
            <Button onClick={() => setConfirmDelete(true)}>Delete</Button>
          </SpaceBetween>
        }
      >
        {rule.name}
      </Header>

      <Container header={<Header variant="h2">Rule details</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Compliance">
            <ComplianceBadge complianceType={rule.complianceType} />
          </Field>
          <Field label="Owner">{rule.owner === "AWS" ? "AWS Managed" : "Custom Lambda"}</Field>
          <Field label="Source identifier">{rule.sourceIdentifier}</Field>
          <Field label="Scope">{rule.scopeResourceTypes.join(", ") || "All"}</Field>
          <Field label="State">{rule.state}</Field>
          <Field label="Parameters">{rule.inputParameters || "-"}</Field>
        </ColumnLayout>
      </Container>

      <Table<ComplianceEvaluationItem>
        items={rule.evaluations}
        trackBy="resourceId"
        header={
          <Header
            variant="h2"
            counter={`(${rule.evaluations.length})`}
            description="Open any noncompliant resource in its console, remediate it, and click Re-evaluate to verify live compliance."
          >
            Resources in scope
          </Header>
        }
        columnDefinitions={[
          { id: "type", header: "Resource type", cell: (e) => e.resourceType },
          {
            id: "id",
            header: "Resource ID",
            cell: (e) => (e.consoleHref ? <ConsoleLink href={e.consoleHref}>{e.resourceId}</ConsoleLink> : e.resourceId),
          },
          { id: "comp", header: "Compliance", cell: (e) => <ComplianceBadge complianceType={e.complianceType} /> },
          { id: "ann", header: "Annotation", cell: (e) => e.annotation || "-" },
          {
            id: "recorded",
            header: "Last evaluated",
            cell: (e) => (e.resultRecordedTime ? formatDate(e.resultRecordedTime) : "-"),
          },
        ]}
        empty={<Box textAlign="center">No evaluation results yet. Click Re-evaluate above.</Box>}
      />

      <ConfirmModal
        visible={confirmDelete}
        title={`Delete Config rule ${rule.name}?`}
        confirmLabel="Delete"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={async () => {
          const res = await run(
            () => api("/api/config/rules", { method: "DELETE", body: JSON.stringify({ name: rule.name }) }),
            `Deleted Config rule ${rule.name}.`,
          );
          if (res.ok) {
            refreshConfig();
            router.push("/config/rules");
          }
        }}
      >
        Delete Config rule <b>{rule.name}</b>?
      </ConfirmModal>
    </SpaceBetween>
  );
}
