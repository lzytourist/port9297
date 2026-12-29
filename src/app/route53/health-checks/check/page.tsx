"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import ConfirmModal from "@/components/ConfirmModal";
import { METRIC_RANGES, MetricChart, type MetricSeries } from "@/components/dynamodb-table";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import {
  copyable,
  healthCheckHref,
  HealthStatusIndicator,
  r53Crumbs,
  refreshRoute53,
  Route53TagsTab,
} from "@/components/route53";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { HealthCheckDetails } from "@/lib/route53";

export default function HealthCheckDetailPage() {
  return (
    <Suspense>
      <HealthCheckDetailView />
    </Suspense>
  );
}

function HealthCheckDetailView() {
  const router = useRouter();
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "checkers");
  const run = useAction();

  const { data, error, isLoading, mutate } = useApi<HealthCheckDetails>(
    id ? `/api/route53/health-check?id=${encodeURIComponent(id)}` : null,
  );
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useBreadcrumbs(
    r53Crumbs("health-checks", {
      text: data?.name || id || "Health check",
      href: healthCheckHref(id),
    }),
  );

  if (isLoading) return <StatusIndicator type="loading">Loading health check</StatusIndicator>;
  if (error || !data) {
    return (
      <Alert type="error" header="Couldn't load health check">
        {error?.message}
      </Alert>
    );
  }

  const hc = data;

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <Button onClick={() => setEditing(true)}>Edit health check</Button>
            <Button onClick={() => setDeleting(true)}>Delete</Button>
          </SpaceBetween>
        }
      >
        {hc.name}
      </Header>

      <Container header={<Header variant="h2">Health check details</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="Status">
            <SpaceBetween direction="horizontal" size="xs">
              <HealthStatusIndicator status={hc.overallStatus} />
              {hc.totalCheckers > 0 && (
                <Box variant="small" color="text-body-secondary">
                  ({hc.healthyCheckers}/{hc.totalCheckers} healthy)
                </Box>
              )}
            </SpaceBetween>
          </Field>
          <Field label="Health check ID">{copyable(hc.id)}</Field>
          <Field label="Protocol">{hc.type}</Field>
          <Field label="Endpoint">{`${hc.ipAddress || hc.fqdn || "-"}:${hc.port}${hc.resourcePath || ""}`}</Field>
          <Field label="Request interval">{`${hc.requestInterval} seconds`}</Field>
          <Field label="Failure threshold">{hc.failureThreshold}</Field>
          <Field label="Inverted">{hc.inverted ? "Yes" : "No"}</Field>
          <Field label="Disabled">{hc.disabled ? "Yes" : "No"}</Field>
        </ColumnLayout>
      </Container>

      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          {
            id: "checkers",
            label: `Health checkers (${hc.observations.length})`,
            content: (
              <Table
                items={hc.observations}
                trackBy="ipAddress"
                header={
                  <Header
                    variant="h2"
                    counter={`(${hc.observations.length})`}
                    actions={<Button iconName="refresh" ariaLabel="Refresh status" onClick={() => mutate()} />}
                  >
                    Regional health checker observations
                  </Header>
                }
                columnDefinitions={[
                  { id: "region", header: "Region", cell: (o) => o.region },
                  { id: "ip", header: "Checker IP", cell: (o) => o.ipAddress },
                  {
                    id: "status",
                    header: "Status",
                    cell: (o) => (
                      <StatusIndicator type={o.healthy ? "success" : "error"}>{o.status}</StatusIndicator>
                    ),
                  },
                  { id: "time", header: "Last checked", cell: (o) => formatDate(o.checkedAt) },
                ]}
                empty={<Box textAlign="center">No health checker observations reported yet.</Box>}
              />
            ),
          },
          {
            id: "monitoring",
            label: "Monitoring",
            content: <HealthCheckMonitoringTab id={hc.id} />,
          },
          {
            id: "tags",
            label: `Tags (${hc.tags.length})`,
            content: (
              <Route53TagsTab
                endpoint="/api/route53/health-check"
                id={hc.id}
                tags={hc.tags}
                onSaved={() => void mutate()}
              />
            ),
          },
        ]}
      />

      {editing && (
        <EditHealthCheckModal
          hc={hc}
          onDismiss={() => setEditing(false)}
          onDone={() => {
            setEditing(false);
            void mutate();
          }}
        />
      )}

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete health check ${hc.name}`}
          confirmLabel="Delete"
          onDismiss={() => setDeleting(false)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/route53/health-check?id=${encodeURIComponent(hc.id)}`, { method: "DELETE" }),
              `Health check ${hc.name} deleted.`,
              { successPath: "/route53/health-checks" },
            );
            if (res.ok) {
              await refreshRoute53();
              router.push("/route53/health-checks");
            }
          }}
        >
          <Box>
            Permanently delete health check <b>{hc.name}</b> ({hc.id})?
          </Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}

function HealthCheckMonitoringTab({ id }: { id: string }) {
  const [hours, setHours] = useState("1");
  const { data, isLoading, mutate } = useApi<{ status: MetricSeries[] }>(
    `/api/route53/health-check?id=${encodeURIComponent(id)}&metrics=true&hours=${hours}`,
  );
  const h = Number(hours);

  return (
    <SpaceBetween size="l">
      <Header
        variant="h2"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <SegmentedControl
              selectedId={hours}
              onChange={({ detail }) => setHours(detail.selectedId)}
              label="Time range"
              options={METRIC_RANGES}
            />
            <Button iconName="refresh" ariaLabel="Refresh metrics" onClick={() => mutate()} />
          </SpaceBetween>
        }
      >
        CloudWatch metrics (AWS/Route53)
      </Header>

      <MetricChart
        title="HealthCheckStatus (1 = healthy, 0 = unhealthy)"
        unit="Count"
        series={data?.status}
        hours={h}
        loading={isLoading}
      />
    </SpaceBetween>
  );
}

function EditHealthCheckModal(props: { hc: HealthCheckDetails; onDismiss: () => void; onDone: () => void }) {
  const [name, setName] = useState(props.hc.name);
  const [port, setPort] = useState(props.hc.port);
  const [resourcePath, setResourcePath] = useState(props.hc.resourcePath ?? "");
  const [searchString, setSearchString] = useState(props.hc.searchString ?? "");
  const [failureThreshold, setFailureThreshold] = useState(props.hc.failureThreshold);
  const [inverted, setInverted] = useState(props.hc.inverted);
  const [disabled, setDisabled] = useState(props.hc.disabled);

  const isTcp = props.hc.type === "TCP";
  const isStr = props.hc.type === "HTTP_STR_MATCH" || props.hc.type === "HTTPS_STR_MATCH";
  const problem =
    !Number.isInteger(port) || port < 1 || port > 65535
      ? "Port must be between 1 and 65535."
      : !Number.isInteger(failureThreshold) || failureThreshold < 1 || failureThreshold > 10
        ? "Failure threshold must be between 1 and 10."
        : null;

  return (
    <FormModal
      title={`Edit health check ${props.hc.name}`}
      submitLabel="Save changes"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/route53/health-check", {
              method: "PATCH",
              body: JSON.stringify({
                id: props.hc.id,
                kind: "config",
                name,
                port,
                resourcePath: !isTcp ? resourcePath : undefined,
                searchString: isStr ? searchString : undefined,
                failureThreshold,
                inverted,
                disabled,
              }),
            }),
          "Health check updated.",
          { inlineError: true },
        );
        if (res.ok) {
          await refreshRoute53();
          props.onDone();
        }
        return res;
      }}
    >
      <FormField label="Name">
        <Input value={name} onChange={({ detail }) => setName(detail.value)} />
      </FormField>
      <ColumnLayout columns={2}>
        <FormField label="Port">
          <Input type="number" value={String(port)} onChange={({ detail }) => setPort(Number(detail.value))} />
        </FormField>
        <FormField label="Failure threshold (1–10)">
          <Input
            type="number"
            value={String(failureThreshold)}
            onChange={({ detail }) => setFailureThreshold(Number(detail.value))}
          />
        </FormField>
      </ColumnLayout>
      {!isTcp && (
        <FormField label="Path">
          <Input value={resourcePath} onChange={({ detail }) => setResourcePath(detail.value)} />
        </FormField>
      )}
      {isStr && (
        <FormField label="Search string">
          <Input value={searchString} onChange={({ detail }) => setSearchString(detail.value)} />
        </FormField>
      )}
      <Checkbox checked={inverted} onChange={({ detail }) => setInverted(detail.checked)}>
        Invert health check status
      </Checkbox>
      <Checkbox checked={disabled} onChange={({ detail }) => setDisabled(detail.checked)}>
        Disable health check
      </Checkbox>
    </FormModal>
  );
}
