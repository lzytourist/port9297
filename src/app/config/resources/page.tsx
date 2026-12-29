"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Modal from "@cloudscape-design/components/modal";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { cfgCrumbs } from "@/components/aws-config";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import type {
  DiscoveredResourceCountItem,
  DiscoveredResourceItem,
  ResourceConfigDetail,
} from "@/lib/aws-config";
import { formatDate } from "@/lib/format";

export default function ConfigResourcesPage() {
  return (
    <Suspense>
      <ConfigResourcesView />
    </Suspense>
  );
}

interface ResourcesPayload {
  total: number;
  counts: DiscoveredResourceCountItem[];
  selectedType: string;
  resources: DiscoveredResourceItem[];
}

function ConfigResourcesView() {
  useBreadcrumbs(cfgCrumbs({ text: "Resources", href: "/config/resources" }));
  const params = useSearchParams();
  const initialType = params.get("type") ?? "";
  const run = useAction();

  const [typeDraft, setTypeDraft] = useState<string | null>(null);
  const selectedType = typeDraft ?? initialType;
  const { data, isLoading, mutate } = useApi<ResourcesPayload>(
    selectedType ? `/api/config/resources?type=${encodeURIComponent(selectedType)}` : "/api/config/resources",
  );

  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<ResourceConfigDetail | null>(null);

  const activeType = data?.selectedType || selectedType;

  const inspectResource = async (r: DiscoveredResourceItem) => {
    setBusy(true);
    const res = await run(() =>
      api<ResourceConfigDetail>(
        `/api/config/resources?type=${encodeURIComponent(r.resourceType)}&id=${encodeURIComponent(r.resourceId)}`,
      ),
    );
    setBusy(false);
    if (res.ok) setDetail(res.value);
  };

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        counter={`(${data?.total ?? 0} total)`}
        description="Browse live resources discovered by AWS Config and inspect their captured configuration JSON and history."
        actions={<Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />}
      >
        Resource inventory
      </Header>

      <Container header={<Header variant="h2">Filter by resource type</Header>}>
        <FormField label="Resource type">
          <Select
            selectedOption={activeType ? { label: activeType, value: activeType } : null}
            onChange={({ detail: d }) => setTypeDraft(d.selectedOption.value ?? "")}
            options={(data?.counts ?? []).map((c) => ({
              label: `${c.resourceType} (${c.count})`,
              value: c.resourceType,
            }))}
            placeholder="Select a discovered resource type"
            empty="No resources discovered yet. Enable the AWS Config recorder on the Dashboard first."
          />
        </FormField>
      </Container>

      <Table<DiscoveredResourceItem>
        loading={isLoading}
        items={data?.resources ?? []}
        trackBy="resourceId"
        header={<Header variant="h2" counter={`(${data?.resources.length ?? 0})`}>{activeType || "Resources"}</Header>}
        columnDefinitions={[
          {
            id: "id",
            header: "Resource ID",
            cell: (r) => (
              <Button variant="inline-link" loading={busy} onClick={() => void inspectResource(r)}>
                {r.resourceId}
              </Button>
            ),
          },
          { id: "name", header: "Resource name", cell: (r) => r.resourceName || "-" },
          { id: "type", header: "Resource type", cell: (r) => r.resourceType },
          {
            id: "console",
            header: "Console",
            cell: (r) => (r.consoleHref ? <ConsoleLink href={r.consoleHref}>Open in console</ConsoleLink> : "-"),
          },
        ]}
        empty={<Box textAlign="center">No discovered resources for this type.</Box>}
      />

      {detail && (
        <Modal
          visible
          size="large"
          header={`${detail.resourceType}: ${detail.resourceId}`}
          onDismiss={() => setDetail(null)}
          footer={
            <Box float="right">
              <SpaceBetween direction="horizontal" size="xs">
                {detail.consoleHref && (
                  <ConsoleLink href={detail.consoleHref}>Open resource in console</ConsoleLink>
                )}
                <Button variant="primary" onClick={() => setDetail(null)}>
                  Close
                </Button>
              </SpaceBetween>
            </Box>
          }
        >
          <SpaceBetween size="m">
            <ColumnLayout columns={3} variant="text-grid">
              <Field label="Resource ID">{detail.resourceId}</Field>
              <Field label="Status">{detail.status || "-"}</Field>
              <Field label="Captured">{detail.captureTime ? formatDate(detail.captureTime) : "-"}</Field>
              <Field label="ARN">{detail.arn || "-"}</Field>
              <Field label="Region">{detail.awsRegion || "-"}</Field>
              <Field label="History snapshots">{detail.history.length}</Field>
            </ColumnLayout>

            <Container header={<Header variant="h3">Configuration JSON</Header>}>
              <Box variant="code">
                <pre style={{ margin: 0, maxHeight: 240, overflow: "auto", whiteSpace: "pre-wrap", fontSize: 12 }}>
                  {detail.configuration}
                </pre>
              </Box>
            </Container>

            {Object.keys(detail.supplementaryConfiguration).length > 0 && (
              <Container header={<Header variant="h3">Supplementary configuration</Header>}>
                <SpaceBetween size="s">
                  {Object.entries(detail.supplementaryConfiguration).map(([k, v]) => (
                    <div key={k}>
                      <Box variant="awsui-key-label">{k}</Box>
                      <Box variant="code">
                        <pre style={{ margin: 0, maxHeight: 140, overflow: "auto", whiteSpace: "pre-wrap", fontSize: 12 }}>
                          {v}
                        </pre>
                      </Box>
                    </div>
                  ))}
                </SpaceBetween>
              </Container>
            )}
          </SpaceBetween>
        </Modal>
      )}
    </SpaceBetween>
  );
}
