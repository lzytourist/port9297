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
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { ec2Crumbs, instanceHref } from "@/components/ec2";
import {
  copyable,
  ElbTagsTab,
  lbHref,
  refreshElbAsg,
  RegisterTargetsModal,
  TargetHealthIndicator,
  tgHref,
  vpcHref,
} from "@/components/elb-asg";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { functionHref } from "@/lib/lambda";
import type { RegisteredTarget, TargetGroupDetails } from "@/lib/elb-asg";

export default function TargetGroupDetailPage() {
  return (
    <Suspense>
      <TargetGroupDetailView />
    </Suspense>
  );
}

function TargetGroupDetailView() {
  const router = useRouter();
  const params = useSearchParams();
  const arn = params.get("arn") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "targets");
  const run = useAction();

  const { data: tg, error, isLoading, mutate } = useApi<TargetGroupDetails>(
    arn ? `/api/ec2/target-group?arn=${encodeURIComponent(arn)}` : null,
  );
  const [selectedTargets, setSelectedTargets] = useState<RegisteredTarget[]>([]);
  const [registering, setRegistering] = useState(false);
  const [editingHc, setEditingHc] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useBreadcrumbs(ec2Crumbs("target-groups", { text: tg?.name || "Target group", href: tgHref(arn) }));

  if (isLoading) return <StatusIndicator type="loading">Loading target group</StatusIndicator>;
  if (error || !tg) {
    return (
      <Alert type="error" header="Couldn't load target group">
        {error?.message}
      </Alert>
    );
  }

  async function deregisterSelected() {
    if (!tg || !selectedTargets.length) return;
    const res = await run(
      () =>
        api("/api/ec2/target-group", {
          method: "POST",
          body: JSON.stringify({
            arn: tg.arn,
            action: "deregister",
            targets: selectedTargets.map((t) => ({ id: t.id, port: t.port })),
          }),
        }),
      `Deregistered ${selectedTargets.length} target(s).`,
    );
    if (res.ok) {
      setSelectedTargets([]);
      await mutate();
    }
  }

  const tabs = [
    {
      id: "targets",
      label: `Targets (${tg.targets.length})`,
      content: (
        <Table
          items={tg.targets}
          trackBy="id"
          selectionType="multi"
          selectedItems={selectedTargets}
          onSelectionChange={({ detail }) => setSelectedTargets(detail.selectedItems)}
          header={
            <Header
              variant="h2"
              counter={`(${tg.targets.length})`}
              actions={
                <SpaceBetween direction="horizontal" size="xs">
                  <Button disabled={!selectedTargets.length} onClick={() => void deregisterSelected()}>
                    Deregister
                  </Button>
                  <Button variant="primary" onClick={() => setRegistering(true)}>
                    Register targets
                  </Button>
                </SpaceBetween>
              }
            >
              Registered targets
            </Header>
          }
          columnDefinitions={[
            {
              id: "id",
              header: "Target ID",
              cell: (t) =>
                tg.targetType === "instance" ? (
                  <ConsoleLink href={instanceHref(t.id)}>{t.id}</ConsoleLink>
                ) : tg.targetType === "lambda" ? (
                  <ConsoleLink href={functionHref(t.id.split(":").pop() ?? t.id)}>{t.id}</ConsoleLink>
                ) : (
                  t.id
                ),
            },
            { id: "port", header: "Port", cell: (t) => t.port ?? "-" },
            { id: "az", header: "Zone", cell: (t) => t.az ?? "-" },
            { id: "health", header: "Health status", cell: (t) => <TargetHealthIndicator state={t.healthState} /> },
            { id: "desc", header: "Health status details", cell: (t) => t.healthDescription || t.healthReason || "-" },
          ]}
          empty={<Box textAlign="center">No targets registered in this target group yet.</Box>}
        />
      ),
    },
    {
      id: "health",
      label: "Health checks",
      content: (
        <Container
          header={
            <Header variant="h2" actions={<Button onClick={() => setEditingHc(true)}>Edit</Button>}>
              Health check settings
            </Header>
          }
        >
          <ColumnLayout columns={4} variant="text-grid">
            <Field label="Enabled">{tg.healthCheckEnabled ? "Yes" : "No"}</Field>
            <Field label="Protocol">{tg.healthCheckProtocol ?? "-"}</Field>
            <Field label="Port">{tg.healthCheckPort ?? "traffic-port"}</Field>
            <Field label="Path">{tg.healthCheckPath ?? "-"}</Field>
            <Field label="Healthy threshold">{tg.healthyThresholdCount ?? "-"}</Field>
            <Field label="Unhealthy threshold">{tg.unhealthyThresholdCount ?? "-"}</Field>
            <Field label="Timeout">{tg.healthCheckTimeoutSeconds ? `${tg.healthCheckTimeoutSeconds} s` : "-"}</Field>
            <Field label="Interval">{tg.healthCheckIntervalSeconds ? `${tg.healthCheckIntervalSeconds} s` : "-"}</Field>
            <Field label="Success codes">{tg.matcherHttpCode ?? "-"}</Field>
          </ColumnLayout>
        </Container>
      ),
    },
    {
      id: "tags",
      label: "Tags",
      content: <ElbTagsTab endpoint="/api/ec2/target-group" arn={tg.arn} tags={tg.tags} onSaved={() => void mutate()} />,
    },
  ];

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <Button onClick={() => setDeleting(true)}>Delete</Button>
          </SpaceBetween>
        }
      >
        {tg.name}
      </Header>

      <Container header={<Header variant="h2">Details</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="ARN">{copyable(tg.arn)}</Field>
          <Field label="Target type">{tg.targetType}</Field>
          <Field label="Protocol : Port">{tg.protocol ? `${tg.protocol} : ${tg.port}` : "-"}</Field>
          <Field label="VPC">{tg.vpcId ? <ConsoleLink href={vpcHref(tg.vpcId)}>{tg.vpcId}</ConsoleLink> : "-"}</Field>
          <Field label="Load balancers">
            {tg.loadBalancerArns.length ? (
              <SpaceBetween direction="horizontal" size="xs">
                {tg.loadBalancerArns.map((lbArn) => (
                  <ConsoleLink key={lbArn} href={lbHref(lbArn)}>
                    {lbArn.split("/")[2] ?? lbArn}
                  </ConsoleLink>
                ))}
              </SpaceBetween>
            ) : (
              "None associated"
            )}
          </Field>
        </ColumnLayout>
      </Container>

      <Tabs
        activeTabId={tabs.some((t) => t.id === tab) ? tab : "targets"}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={tabs}
      />

      {registering && (
        <RegisterTargetsModal
          targetGroupArn={tg.arn}
          targetType={tg.targetType}
          defaultPort={tg.port}
          vpcId={tg.vpcId}
          onDismiss={() => setRegistering(false)}
          onDone={() => {
            setRegistering(false);
            void mutate();
          }}
        />
      )}

      {editingHc && (
        <EditHealthCheckModal
          tg={tg}
          onDismiss={() => setEditingHc(false)}
          onDone={() => {
            setEditingHc(false);
            void mutate();
          }}
        />
      )}

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete target group ${tg.name}`}
          confirmLabel="Delete"
          confirmPhrase={tg.name}
          onDismiss={() => setDeleting(false)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/ec2/target-group?arn=${encodeURIComponent(tg.arn)}`, { method: "DELETE" }),
              `Target group ${tg.name} deleted.`,
              { successPath: "/ec2/target-groups" },
            );
            if (res.ok) {
              await refreshElbAsg();
              router.push("/ec2/target-groups");
            }
          }}
        >
          <Box>Permanently delete target group <b>{tg.name}</b>?</Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}

function EditHealthCheckModal(props: { tg: TargetGroupDetails; onDismiss: () => void; onDone: () => void }) {
  const { tg } = props;
  const [enabled, setEnabled] = useState(tg.healthCheckEnabled);
  const [path, setPath] = useState(tg.healthCheckPath ?? "/");
  const [interval, setIntervalSec] = useState(tg.healthCheckIntervalSeconds ?? 30);
  const [timeout, setTimeoutSec] = useState(tg.healthCheckTimeoutSeconds ?? 5);
  const [healthy, setHealthy] = useState(tg.healthyThresholdCount ?? 5);
  const [unhealthy, setUnhealthy] = useState(tg.unhealthyThresholdCount ?? 2);
  const [matcher, setMatcher] = useState(tg.matcherHttpCode ?? "200");
  const isHttp = tg.targetType !== "lambda" && (tg.protocol === "HTTP" || tg.protocol === "HTTPS");

  return (
    <FormModal
      title="Edit health check settings"
      submitLabel="Save changes"
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/ec2/target-group", {
              method: "PATCH",
              body: JSON.stringify({
                arn: tg.arn,
                healthCheckEnabled: enabled,
                ...(isHttp ? { healthCheckPath: path, matcherHttpCode: matcher } : {}),
                healthCheckIntervalSeconds: interval,
                healthCheckTimeoutSeconds: timeout,
                healthyThresholdCount: healthy,
                unhealthyThresholdCount: unhealthy,
              }),
            }),
          "Health check settings saved.",
          { inlineError: true },
        );
        if (res.ok) props.onDone();
        return res;
      }}
    >
      <Checkbox checked={enabled} onChange={({ detail }) => setEnabled(detail.checked)}>
        Enable health checks
      </Checkbox>
      {isHttp && (
        <ColumnLayout columns={2}>
          <FormField label="Path">
            <Input value={path} onChange={({ detail }) => setPath(detail.value)} />
          </FormField>
          <FormField label="Success codes">
            <Input value={matcher} onChange={({ detail }) => setMatcher(detail.value)} />
          </FormField>
        </ColumnLayout>
      )}
      <ColumnLayout columns={2}>
        <FormField label="Healthy threshold">
          <Input type="number" value={String(healthy)} onChange={({ detail }) => setHealthy(Number(detail.value))} />
        </FormField>
        <FormField label="Unhealthy threshold">
          <Input type="number" value={String(unhealthy)} onChange={({ detail }) => setUnhealthy(Number(detail.value))} />
        </FormField>
        <FormField label="Timeout (seconds)">
          <Input type="number" value={String(timeout)} onChange={({ detail }) => setTimeoutSec(Number(detail.value))} />
        </FormField>
        <FormField label="Interval (seconds)">
          <Input type="number" value={String(interval)} onChange={({ detail }) => setIntervalSec(Number(detail.value))} />
        </FormField>
      </ColumnLayout>
    </FormModal>
  );
}
