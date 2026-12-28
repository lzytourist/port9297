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
import Multiselect from "@cloudscape-design/components/multiselect";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { METRIC_RANGES, MetricChart, type MetricSeries } from "@/components/dynamodb-table";
import { ec2Crumbs, groupHref } from "@/components/ec2";
import {
  copyable,
  ElbTagsTab,
  lbHref,
  lbRulesHref,
  LbStateIndicator,
  ListenerModal,
  refreshElbAsg,
  subnetHref,
  TestAlbModal,
  tgHref,
  vpcHref,
} from "@/components/elb-asg";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { SecurityGroup } from "@/lib/ec2";
import {
  formatActionSummary,
  pollLb,
  type ListenerSummary,
  type LoadBalancerDetails,
  type TargetGroupSummary,
} from "@/lib/elb-asg";

export default function LoadBalancerDetailPage() {
  return (
    <Suspense>
      <LoadBalancerDetailView />
    </Suspense>
  );
}

function LoadBalancerDetailView() {
  const router = useRouter();
  const params = useSearchParams();
  const arn = params.get("arn") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "listeners");
  const run = useAction();

  const { data: lb, error, isLoading, mutate } = useApi<LoadBalancerDetails>(
    arn ? `/api/ec2/load-balancer?arn=${encodeURIComponent(arn)}` : null,
    { refreshInterval: (d) => pollLb(d ? [d.state] : []) },
  );
  const { data: tgData } = useApi<{ targetGroups: TargetGroupSummary[] }>("/api/ec2/target-groups");
  const { data: sgData } = useApi<{ groups: SecurityGroup[] }>("/api/ec2/security-groups");

  const [testing, setTesting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editingAttrs, setEditingAttrs] = useState(false);
  const [editingSgs, setEditingSgs] = useState(false);
  const [listenerModal, setListenerModal] = useState<{ mode: "add" } | { mode: "edit"; listener: ListenerSummary } | null>(null);
  const [deletingListener, setDeletingListener] = useState<ListenerSummary | null>(null);

  useBreadcrumbs(ec2Crumbs("load-balancers", { text: lb?.name || "Load balancer", href: lbHref(arn) }));

  if (isLoading) return <StatusIndicator type="loading">Loading load balancer</StatusIndicator>;
  if (error || !lb) {
    return (
      <Alert type="error" header="Couldn't load load balancer">
        {error?.message}
      </Alert>
    );
  }

  const targetGroups = tgData?.targetGroups ?? [];
  const tgNameByArn = Object.fromEntries(targetGroups.map((g) => [g.arn, g.name]));
  const deletionProtected = lb.attributes["deletion_protection.enabled"] === "true";

  const tabs = [
    {
      id: "listeners",
      label: `Listeners and rules (${lb.listeners.length})`,
      content: (
        <Table
          items={lb.listeners}
          trackBy="arn"
          header={
            <Header
              variant="h2"
              counter={`(${lb.listeners.length})`}
              actions={
                <Button variant="primary" onClick={() => setListenerModal({ mode: "add" })}>
                  Add listener
                </Button>
              }
            >
              Listeners
            </Header>
          }
          columnDefinitions={[
            { id: "port", header: "Protocol:Port", width: 150, cell: (l) => `${l.protocol}:${l.port}` },
            {
              id: "action",
              header: "Default action",
              cell: (l) =>
                l.defaultAction.type === "forward" && l.defaultAction.targetGroupArn ? (
                  <>
                    Forward to{" "}
                    <ConsoleLink href={tgHref(l.defaultAction.targetGroupArn)}>
                      {tgNameByArn[l.defaultAction.targetGroupArn] ?? l.defaultAction.targetGroupArn}
                    </ConsoleLink>
                  </>
                ) : (
                  formatActionSummary(l.defaultAction, tgNameByArn)
                ),
            },
            {
              id: "rules",
              header: "Rules",
              width: 150,
              cell: (l) =>
                lb.type === "application" ? (
                  <ConsoleLink href={lbRulesHref(lb.arn, l.arn)}>Manage rules</ConsoleLink>
                ) : (
                  "-"
                ),
            },
            {
              id: "actions",
              header: "Actions",
              width: 180,
              cell: (l) => (
                <SpaceBetween direction="horizontal" size="xs">
                  <Button variant="inline-link" onClick={() => setListenerModal({ mode: "edit", listener: l })}>
                    Edit
                  </Button>
                  <Button variant="inline-link" onClick={() => setDeletingListener(l)}>
                    Delete
                  </Button>
                </SpaceBetween>
              ),
            },
          ]}
          empty={<Box textAlign="center">No listeners configured on this load balancer.</Box>}
        />
      ),
    },
    {
      id: "network",
      label: "Network mapping",
      content: (
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">VPC</Header>}>
            <ColumnLayout columns={3} variant="text-grid">
              <Field label="VPC ID">{lb.vpcId ? <ConsoleLink href={vpcHref(lb.vpcId)}>{lb.vpcId}</ConsoleLink> : "-"}</Field>
              <Field label="Scheme">{lb.scheme}</Field>
              <Field label="IP address type">{lb.ipAddressType ?? "ipv4"}</Field>
            </ColumnLayout>
          </Container>
          <Table
            items={lb.availabilityZones}
            header={<Header variant="h2" counter={`(${lb.availabilityZones.length})`}>Availability Zones</Header>}
            columnDefinitions={[
              { id: "az", header: "Availability Zone", cell: (z) => z.zoneName },
              { id: "subnet", header: "Subnet", cell: (z) => <ConsoleLink href={subnetHref(z.subnetId)}>{z.subnetId}</ConsoleLink> },
            ]}
          />
        </SpaceBetween>
      ),
    },
    ...(lb.type === "application"
      ? [
          {
            id: "security",
            label: "Security",
            content: (
              <Container
                header={
                  <Header variant="h2" actions={<Button onClick={() => setEditingSgs(true)}>Edit security groups</Button>}>
                    Security groups
                  </Header>
                }
              >
                {lb.securityGroups.length ? (
                  <SpaceBetween size="xs">
                    {lb.securityGroups.map((id) => {
                      const sg = sgData?.groups.find((g) => g.id === id);
                      return (
                        <div key={id}>
                          <ConsoleLink href={groupHref(id)}>
                            {id}
                            {sg ? ` (${sg.name})` : ""}
                          </ConsoleLink>
                        </div>
                      );
                    })}
                  </SpaceBetween>
                ) : (
                  <Box color="text-body-secondary">No security groups attached.</Box>
                )}
              </Container>
            ),
          },
        ]
      : []),
    {
      id: "attributes",
      label: "Attributes & monitoring",
      content: <LbAttributesAndMetricsTab lb={lb} onEditAttrs={() => setEditingAttrs(true)} />,
    },
    {
      id: "tags",
      label: "Tags",
      content: <ElbTagsTab endpoint="/api/ec2/load-balancer" arn={lb.arn} tags={lb.tags} onSaved={() => void mutate()} />,
    },
  ];

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            {lb.type === "application" && (
              <Button disabled={lb.state !== "active"} onClick={() => setTesting(true)}>
                Test HTTP request
              </Button>
            )}
            <Button onClick={() => setDeleting(true)}>Delete</Button>
          </SpaceBetween>
        }
      >
        {lb.name}
      </Header>

      <Container header={<Header variant="h2">Details</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="DNS name">{copyable(lb.dnsName)}</Field>
          <Field label="State">
            <LbStateIndicator state={lb.state} />
          </Field>
          <Field label="Type">{lb.type}</Field>
          <Field label="Scheme">{lb.scheme}</Field>
          <Field label="ARN">{copyable(lb.arn)}</Field>
          <Field label="VPC">{lb.vpcId ? <ConsoleLink href={vpcHref(lb.vpcId)}>{lb.vpcId}</ConsoleLink> : "-"}</Field>
          <Field label="Deletion protection">{deletionProtected ? "Enabled" : "Disabled"}</Field>
          <Field label="Created">{formatDate(lb.createdAt)}</Field>
        </ColumnLayout>
      </Container>

      <Tabs
        activeTabId={tabs.some((t) => t.id === tab) ? tab : "listeners"}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={tabs}
      />

      {testing && <TestAlbModal arn={lb.arn} name={lb.name} dnsName={lb.dnsName} onDismiss={() => setTesting(false)} />}

      {listenerModal && (
        <ListenerModal
          loadBalancerArn={lb.arn}
          lbType={lb.type}
          targetGroups={targetGroups}
          existing={listenerModal.mode === "edit" ? listenerModal.listener : undefined}
          onDismiss={() => setListenerModal(null)}
          onDone={() => {
            setListenerModal(null);
            void mutate();
          }}
        />
      )}

      {deletingListener && (
        <ConfirmModal
          visible
          title={`Delete listener ${deletingListener.protocol}:${deletingListener.port}`}
          confirmLabel="Delete"
          onDismiss={() => setDeletingListener(null)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/ec2/listeners?kind=listener&arn=${encodeURIComponent(deletingListener.arn)}`, { method: "DELETE" }),
              "Listener deleted.",
            );
            if (res.ok) {
              setDeletingListener(null);
              await mutate();
            }
          }}
        >
          <Box>Delete listener {deletingListener.protocol}:{deletingListener.port} and all its rules?</Box>
        </ConfirmModal>
      )}

      {editingAttrs && (
        <EditLbAttributesModal
          lb={lb}
          onDismiss={() => setEditingAttrs(false)}
          onDone={() => {
            setEditingAttrs(false);
            void mutate();
          }}
        />
      )}

      {editingSgs && (
        <EditLbSecurityGroupsModal
          lb={lb}
          allGroups={(sgData?.groups ?? []).filter((g) => !lb.vpcId || g.vpcId === lb.vpcId)}
          onDismiss={() => setEditingSgs(false)}
          onDone={() => {
            setEditingSgs(false);
            void mutate();
          }}
        />
      )}

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete load balancer ${lb.name}`}
          confirmLabel="Delete"
          confirmPhrase="confirm"
          confirmDisabled={deletionProtected}
          warning={deletionProtected ? "Deletion protection is enabled. Edit attributes to disable it first." : undefined}
          onDismiss={() => setDeleting(false)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/ec2/load-balancer?arn=${encodeURIComponent(lb.arn)}`, { method: "DELETE" }),
              `Load balancer ${lb.name} deleted.`,
              { successPath: "/ec2/load-balancers" },
            );
            if (res.ok) {
              await refreshElbAsg();
              router.push("/ec2/load-balancers");
            }
          }}
        >
          <Box>Permanently delete load balancer <b>{lb.name}</b>?</Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}

function LbAttributesAndMetricsTab({ lb, onEditAttrs }: { lb: LoadBalancerDetails; onEditAttrs: () => void }) {
  const [hours, setHours] = useState("1");
  const kind = lb.type === "network" ? "nlb" : "alb";
  const { data, isLoading, mutate } = useApi<Record<string, MetricSeries[]>>(
    `/api/ec2/elb-metrics?kind=${kind}&id=${encodeURIComponent(lb.arn)}&hours=${hours}`,
  );
  const h = Number(hours);

  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2" actions={<Button onClick={onEditAttrs}>Edit</Button>}>Attributes</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Deletion protection">{lb.attributes["deletion_protection.enabled"] === "true" ? "Enabled" : "Disabled"}</Field>
          {lb.type === "application" && (
            <Field label="Idle timeout">{lb.attributes["idle_timeout.timeout_seconds"] || "60"} seconds</Field>
          )}
          {lb.type === "network" && (
            <Field label="Cross-zone load balancing">
              {lb.attributes["load_balancing.cross_zone.enabled"] === "true" ? "Enabled" : "Disabled"}
            </Field>
          )}
        </ColumnLayout>
      </Container>

      <Header
        variant="h2"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <SegmentedControl selectedId={hours} onChange={({ detail }) => setHours(detail.selectedId)} label="Time range" options={METRIC_RANGES} />
            <Button iconName="refresh" ariaLabel="Refresh metrics" onClick={() => mutate()} />
          </SpaceBetween>
        }
      >
        CloudWatch metrics
      </Header>

      <ColumnLayout columns={2}>
        {lb.type === "application" ? (
          <>
            <MetricChart title="Request count" unit="Count" series={data?.requests} hours={h} loading={isLoading} />
            <MetricChart title="Target response time" unit="Seconds" series={data?.latency} hours={h} loading={isLoading} />
            <MetricChart title="Target 2XX responses" unit="Count" series={data?.http2xx} hours={h} loading={isLoading} />
            <MetricChart title="ELB 5XX responses" unit="Count" series={data?.http5xx} hours={h} loading={isLoading} />
            <MetricChart title="Healthy host count" unit="Count" series={data?.healthyHosts} hours={h} loading={isLoading} />
          </>
        ) : (
          <>
            <MetricChart title="Active flow count" unit="Count" series={data?.activeFlows} hours={h} loading={isLoading} />
            <MetricChart title="New flow count" unit="Count" series={data?.newFlows} hours={h} loading={isLoading} />
            <MetricChart title="Processed bytes" unit="Bytes" series={data?.processedBytes} hours={h} loading={isLoading} />
            <MetricChart title="Healthy host count" unit="Count" series={data?.healthyHosts} hours={h} loading={isLoading} />
          </>
        )}
      </ColumnLayout>
    </SpaceBetween>
  );
}

function EditLbAttributesModal(props: { lb: LoadBalancerDetails; onDismiss: () => void; onDone: () => void }) {
  const [delProt, setDelProt] = useState(props.lb.attributes["deletion_protection.enabled"] === "true");
  const [idleTimeout, setIdleTimeout] = useState(Number(props.lb.attributes["idle_timeout.timeout_seconds"] || "60"));
  const [crossZone, setCrossZone] = useState(props.lb.attributes["load_balancing.cross_zone.enabled"] === "true");

  return (
    <FormModal
      title="Edit load balancer attributes"
      submitLabel="Save changes"
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const attributes = [
          { key: "deletion_protection.enabled", value: String(delProt) },
          ...(props.lb.type === "application"
            ? [{ key: "idle_timeout.timeout_seconds", value: String(idleTimeout) }]
            : [{ key: "load_balancing.cross_zone.enabled", value: String(crossZone) }]),
        ];
        const res = await run(
          () => api("/api/ec2/load-balancer", { method: "PATCH", body: JSON.stringify({ arn: props.lb.arn, attributes }) }),
          "Load balancer attributes saved.",
          { inlineError: true },
        );
        if (res.ok) props.onDone();
        return res;
      }}
    >
      <Checkbox checked={delProt} onChange={({ detail }) => setDelProt(detail.checked)}>
        Deletion protection
      </Checkbox>
      {props.lb.type === "application" ? (
        <FormField label="Idle timeout (seconds)">
          <Input type="number" value={String(idleTimeout)} onChange={({ detail }) => setIdleTimeout(Number(detail.value))} />
        </FormField>
      ) : (
        <Checkbox checked={crossZone} onChange={({ detail }) => setCrossZone(detail.checked)}>
          Cross-zone load balancing
        </Checkbox>
      )}
    </FormModal>
  );
}

function EditLbSecurityGroupsModal(props: { lb: LoadBalancerDetails; allGroups: SecurityGroup[]; onDismiss: () => void; onDone: () => void }) {
  const [ids, setIds] = useState<string[]>(props.lb.securityGroups);
  const options = props.allGroups.map((g) => ({ value: g.id, label: `${g.name} (${g.id})`, description: g.description }));
  return (
    <FormModal
      title="Edit security groups"
      submitLabel="Save changes"
      problem={!ids.length ? "Select at least one security group." : null}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () => api("/api/ec2/load-balancer", { method: "PATCH", body: JSON.stringify({ arn: props.lb.arn, securityGroupIds: ids }) }),
          "Security groups updated.",
          { inlineError: true },
        );
        if (res.ok) props.onDone();
        return res;
      }}
    >
      <FormField label="Security groups">
        <Multiselect
          selectedOptions={options.filter((o) => ids.includes(o.value))}
          options={options}
          onChange={({ detail }) => setIds(detail.selectedOptions.map((o) => o.value!).filter(Boolean))}
        />
      </FormField>
    </FormModal>
  );
}
