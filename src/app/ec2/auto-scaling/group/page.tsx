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
import RadioGroup from "@cloudscape-design/components/radio-group";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { METRIC_RANGES, MetricChart, type MetricSeries } from "@/components/dynamodb-table";
import { ec2Crumbs, instanceHref } from "@/components/ec2";
import {
  alarmHref,
  asgHref,
  AsgLifecycleIndicator,
  copyable,
  ltHref,
  refreshElbAsg,
  subnetHref,
  tgHref,
} from "@/components/elb-asg";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import {
  asgCapacityError,
  TARGET_TRACKING_METRICS,
  type AutoScalingGroupDetails,
  type ScalingPolicySummary,
  type TargetGroupSummary,
} from "@/lib/elb-asg";

export default function AutoScalingGroupDetailPage() {
  return (
    <Suspense>
      <AutoScalingGroupDetailView />
    </Suspense>
  );
}

function AutoScalingGroupDetailView() {
  const router = useRouter();
  const params = useSearchParams();
  const name = params.get("name") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "details");
  const run = useAction();

  const { data, error, isLoading, mutate } = useApi<AutoScalingGroupDetails>(
    name ? `/api/ec2/auto-scaling/group?name=${encodeURIComponent(name)}` : null,
    {
      refreshInterval: (d) => {
        if (!d) return 0;
        const instBusy = d.instances.some(
          (i) => i.lifecycleState.startsWith("Pending") || i.lifecycleState.startsWith("Terminating") || i.lifecycleState === "Detaching",
        );
        const refBusy = d.refreshes.some((r) => r.status === "Pending" || r.status === "InProgress");
        return instBusy || refBusy ? 2000 : 0;
      },
    },
  );
  const { data: tgData } = useApi<{ targetGroups: TargetGroupSummary[] }>("/api/ec2/target-groups");

  const [editing, setEditing] = useState(false);
  const [addingPolicy, setAddingPolicy] = useState(false);
  const [deletingPolicy, setDeletingPolicy] = useState<ScalingPolicySummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  useBreadcrumbs(ec2Crumbs("auto-scaling", { text: data?.name || name || "Group", href: asgHref(name) }));

  if (isLoading) return <StatusIndicator type="loading">Loading Auto Scaling group</StatusIndicator>;
  if (error || !data) {
    return (
      <Alert type="error" header="Couldn't load Auto Scaling group">
        {error?.message}
      </Alert>
    );
  }

  const group = data;
  const allInstanceTgs = (tgData?.targetGroups ?? []).filter((g) => g.targetType === "instance");
  const tgNameByArn = Object.fromEntries((tgData?.targetGroups ?? []).map((g) => [g.arn, g.name]));
  const activeRefresh = group.refreshes.find((r) => r.status === "Pending" || r.status === "InProgress");

  async function executePolicy(policyName: string) {
    const res = await run(
      () =>
        api("/api/ec2/auto-scaling/group", {
          method: "POST",
          body: JSON.stringify({ name: group.name, action: "execute-policy", policyName }),
        }),
      `Executed policy ${policyName}.`,
    );
    if (res.ok) {
      await refreshElbAsg();
      await mutate();
    }
  }

  async function startRefresh() {
    const res = await run(
      () =>
        api<{ instanceRefreshId: string }>("/api/ec2/auto-scaling/group", {
          method: "POST",
          body: JSON.stringify({ name: group.name, action: "start-refresh" }),
        }),
      (r) => `Started instance refresh ${r.instanceRefreshId}.`,
    );
    if (res.ok) await mutate();
  }

  async function cancelRefresh() {
    const res = await run(
      () =>
        api("/api/ec2/auto-scaling/group", {
          method: "POST",
          body: JSON.stringify({ name: group.name, action: "cancel-refresh" }),
        }),
      "Cancelled instance refresh.",
    );
    if (res.ok) await mutate();
  }

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <Button onClick={() => setEditing(true)}>Edit capacity &amp; settings</Button>
            <Button onClick={() => setDeleting(true)}>Delete</Button>
          </SpaceBetween>
        }
      >
        {group.name}
      </Header>

      <Container header={<Header variant="h2">Summary</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="ARN">{copyable(group.arn)}</Field>
          <Field label="Instances">{group.instances.length}</Field>
          <Field label="Capacity (Min / Desired / Max)">
            {group.minSize} / {group.desiredCapacity} / {group.maxSize}
          </Field>
          <Field label="Created">{formatDate(group.createdAt)}</Field>
        </ColumnLayout>
      </Container>

      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          {
            id: "details",
            label: "Details",
            content: (
              <SpaceBetween size="l">
                <Container
                  header={
                    <Header variant="h2" actions={<Button onClick={() => setEditing(true)}>Edit</Button>}>
                      Group details
                    </Header>
                  }
                >
                  <ColumnLayout columns={3} variant="text-grid">
                    <Field label="Desired capacity">{group.desiredCapacity}</Field>
                    <Field label="Minimum capacity">{group.minSize}</Field>
                    <Field label="Maximum capacity">{group.maxSize}</Field>
                    <Field label="Launch template">
                      {group.launchTemplate ? (
                        <ConsoleLink href={ltHref(group.launchTemplate.id)}>
                          {group.launchTemplate.name || group.launchTemplate.id} ({group.launchTemplate.version})
                        </ConsoleLink>
                      ) : (
                        "-"
                      )}
                    </Field>
                    <Field label="Health check type">{group.healthCheckType}</Field>
                    <Field label="Health check grace period">{group.healthCheckGracePeriod} seconds</Field>
                    <Field label="Availability Zones">{group.availabilityZones.join(", ") || "-"}</Field>
                    <Field label="Subnets">
                      {group.subnetIds.length ? (
                        <SpaceBetween direction="horizontal" size="xs">
                          {group.subnetIds.map((sid) => (
                            <ConsoleLink key={sid} href={subnetHref(sid)}>
                              {sid}
                            </ConsoleLink>
                          ))}
                        </SpaceBetween>
                      ) : (
                        "-"
                      )}
                    </Field>
                    <Field label="Target groups">
                      {group.targetGroupArns.length ? (
                        <SpaceBetween direction="vertical" size="xxs">
                          {group.targetGroupArns.map((arn) => (
                            <ConsoleLink key={arn} href={tgHref(arn)}>
                              {tgNameByArn[arn] ?? arn}
                            </ConsoleLink>
                          ))}
                        </SpaceBetween>
                      ) : (
                        "None"
                      )}
                    </Field>
                  </ColumnLayout>
                </Container>
              </SpaceBetween>
            ),
          },
          {
            id: "activity",
            label: `Activity (${group.activities.length})`,
            content: (
              <Table
                items={group.activities}
                trackBy="id"
                header={<Header variant="h2" counter={`(${group.activities.length})`}>Activity history</Header>}
                columnDefinitions={[
                  {
                    id: "status",
                    header: "Status",
                    cell: (a) => (
                      <StatusIndicator
                        type={
                          a.statusCode === "Successful"
                            ? "success"
                            : a.statusCode === "Failed" || a.statusCode === "Cancelled"
                              ? "error"
                              : "in-progress"
                        }
                      >
                        {a.statusCode}
                      </StatusIndicator>
                    ),
                  },
                  { id: "desc", header: "Description", cell: (a) => a.description || "-" },
                  { id: "cause", header: "Cause", cell: (a) => a.cause || "-" },
                  { id: "start", header: "Start time", cell: (a) => formatDate(a.startTime) },
                  { id: "end", header: "End time", cell: (a) => formatDate(a.endTime) },
                ]}
                empty={<Box textAlign="center">No scaling activities recorded yet.</Box>}
              />
            ),
          },
          {
            id: "scaling",
            label: `Automatic scaling (${group.policies.length})`,
            content: (
              <Table
                items={group.policies}
                trackBy="name"
                header={
                  <Header
                    variant="h2"
                    counter={`(${group.policies.length})`}
                    actions={
                      <Button variant="primary" onClick={() => setAddingPolicy(true)}>
                        Create dynamic scaling policy
                      </Button>
                    }
                  >
                    Dynamic scaling policies
                  </Header>
                }
                columnDefinitions={[
                  { id: "name", header: "Policy name", cell: (p) => p.name },
                  { id: "type", header: "Policy type", cell: (p) => p.policyType },
                  {
                    id: "config",
                    header: "Configuration",
                    cell: (p) =>
                      p.targetTracking
                        ? `${p.targetTracking.metricType} = ${p.targetTracking.targetValue}${p.targetTracking.disableScaleIn ? " (scale-in disabled)" : ""}`
                        : `${p.adjustmentType ?? "ChangeInCapacity"}: ${p.scalingAdjustment ?? 0} (cooldown ${p.cooldown ?? 300}s)`,
                  },
                  {
                    id: "alarms",
                    header: "CloudWatch alarms",
                    cell: (p) =>
                      p.alarms.length ? (
                        <SpaceBetween direction="vertical" size="xxs">
                          {p.alarms.map((a) => (
                            <ConsoleLink key={a.name} href={alarmHref(a.name)}>
                              {a.name}
                            </ConsoleLink>
                          ))}
                        </SpaceBetween>
                      ) : (
                        "-"
                      ),
                  },
                  {
                    id: "actions",
                    header: "Actions",
                    cell: (p) => (
                      <SpaceBetween direction="horizontal" size="xs">
                        {p.policyType === "SimpleScaling" && (
                          <Button variant="inline-link" onClick={() => void executePolicy(p.name)}>
                            Execute
                          </Button>
                        )}
                        <Button variant="inline-link" onClick={() => setDeletingPolicy(p)}>
                          Delete
                        </Button>
                      </SpaceBetween>
                    ),
                  },
                ]}
                empty={<Box textAlign="center">No dynamic scaling policies configured.</Box>}
              />
            ),
          },
          {
            id: "instances",
            label: `Instance management (${group.instances.length})`,
            content: (
              <Table
                items={group.instances}
                trackBy="id"
                header={<Header variant="h2" counter={`(${group.instances.length})`}>Instances</Header>}
                columnDefinitions={[
                  { id: "id", header: "Instance ID", cell: (i) => <ConsoleLink href={instanceHref(i.id)}>{i.id}</ConsoleLink> },
                  { id: "lifecycle", header: "Lifecycle", cell: (i) => <AsgLifecycleIndicator state={i.lifecycleState} /> },
                  {
                    id: "health",
                    header: "Health status",
                    cell: (i) => (
                      <StatusIndicator type={i.healthStatus === "Healthy" ? "success" : "error"}>{i.healthStatus}</StatusIndicator>
                    ),
                  },
                  { id: "az", header: "Availability Zone", cell: (i) => i.az || "-" },
                  { id: "type", header: "Instance type", cell: (i) => i.instanceType || "-" },
                  { id: "ver", header: "Launch template version", cell: (i) => i.launchTemplateVersion || "-" },
                ]}
                empty={<Box textAlign="center">No instances currently in this Auto Scaling group.</Box>}
              />
            ),
          },
          {
            id: "refresh",
            label: `Instance refresh (${group.refreshes.length})`,
            content: (
              <Table
                items={group.refreshes}
                trackBy="id"
                header={
                  <Header
                    variant="h2"
                    counter={`(${group.refreshes.length})`}
                    actions={
                      <SpaceBetween direction="horizontal" size="xs">
                        {activeRefresh && <Button onClick={() => void cancelRefresh()}>Cancel refresh</Button>}
                        <Button variant="primary" disabled={Boolean(activeRefresh)} onClick={() => void startRefresh()}>
                          Start instance refresh
                        </Button>
                      </SpaceBetween>
                    }
                  >
                    Instance refreshes
                  </Header>
                }
                columnDefinitions={[
                  { id: "id", header: "Refresh ID", cell: (r) => copyable(r.id) },
                  {
                    id: "status",
                    header: "Status",
                    cell: (r) => (
                      <StatusIndicator
                        type={
                          r.status === "Successful"
                            ? "success"
                            : r.status === "Failed" || r.status === "Cancelled"
                              ? "error"
                              : "in-progress"
                        }
                      >
                        {r.status}
                      </StatusIndicator>
                    ),
                  },
                  {
                    id: "pct",
                    header: "Complete",
                    cell: (r) => (typeof r.percentageComplete === "number" ? `${r.percentageComplete}%` : "-"),
                  },
                  { id: "start", header: "Start time", cell: (r) => formatDate(r.startTime) },
                  { id: "end", header: "End time", cell: (r) => formatDate(r.endTime) },
                  { id: "reason", header: "Status reason", cell: (r) => r.statusReason || "-" },
                ]}
                empty={<Box textAlign="center">No instance refreshes have been run for this group.</Box>}
              />
            ),
          },
          {
            id: "monitoring",
            label: "Monitoring",
            content: <AsgMonitoringTab groupName={group.name} />,
          },
        ]}
      />

      {editing && (
        <EditAsgModal
          group={group}
          allInstanceTgs={allInstanceTgs}
          onDismiss={() => setEditing(false)}
          onDone={() => {
            setEditing(false);
            void mutate();
          }}
        />
      )}

      {addingPolicy && (
        <AddScalingPolicyModal
          groupName={group.name}
          onDismiss={() => setAddingPolicy(false)}
          onDone={() => {
            setAddingPolicy(false);
            void mutate();
          }}
        />
      )}

      {deletingPolicy && (
        <ConfirmModal
          visible
          title={`Delete scaling policy ${deletingPolicy.name}`}
          confirmLabel="Delete"
          onDismiss={() => setDeletingPolicy(null)}
          onConfirm={async () => {
            const res = await run(
              () =>
                api("/api/ec2/auto-scaling/group", {
                  method: "POST",
                  body: JSON.stringify({ name: group.name, action: "delete-policy", policyName: deletingPolicy.name }),
                }),
              `Deleted scaling policy ${deletingPolicy.name}.`,
            );
            if (res.ok) {
              setDeletingPolicy(null);
              await mutate();
            }
          }}
        >
          <Box>
            Delete scaling policy <b>{deletingPolicy.name}</b> from <b>{group.name}</b>?
          </Box>
        </ConfirmModal>
      )}

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete Auto Scaling group ${group.name}`}
          confirmLabel="Delete"
          confirmPhrase={group.name}
          onDismiss={() => setDeleting(false)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/ec2/auto-scaling/group?name=${encodeURIComponent(group.name)}&force=true`, { method: "DELETE" }),
              `Auto Scaling group ${group.name} deleted.`,
              { successPath: "/ec2/auto-scaling" },
            );
            if (res.ok) {
              await refreshElbAsg();
              router.push("/ec2/auto-scaling");
            }
          }}
        >
          <Box>
            Force-delete Auto Scaling group <b>{group.name}</b> and terminate its {group.instances.length} instance(s)?
          </Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}

function AsgMonitoringTab({ groupName }: { groupName: string }) {
  const [hours, setHours] = useState("1");
  const { data, isLoading, mutate } = useApi<Record<string, MetricSeries[]>>(
    `/api/ec2/elb-metrics?kind=asg&id=${encodeURIComponent(groupName)}&hours=${hours}`,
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
        CloudWatch metrics (AWS/AutoScaling)
      </Header>

      <ColumnLayout columns={2}>
        <MetricChart title="In-service instances" unit="Count" series={data?.inService} hours={h} loading={isLoading} />
        <MetricChart title="Desired capacity" unit="Count" series={data?.desired} hours={h} loading={isLoading} />
        <MetricChart title="Min / Max size" unit="Count" series={data?.minMax} hours={h} loading={isLoading} />
        <MetricChart title="Pending / Terminating instances" unit="Count" series={data?.pendingTerminating} hours={h} loading={isLoading} />
      </ColumnLayout>
    </SpaceBetween>
  );
}

function EditAsgModal(props: {
  group: AutoScalingGroupDetails;
  allInstanceTgs: TargetGroupSummary[];
  onDismiss: () => void;
  onDone: () => void;
}) {
  const [desired, setDesired] = useState(props.group.desiredCapacity);
  const [min, setMin] = useState(props.group.minSize);
  const [max, setMax] = useState(props.group.maxSize);
  const [healthCheckType, setHealthCheckType] = useState<"EC2" | "ELB">(props.group.healthCheckType);
  const [gracePeriod, setGracePeriod] = useState(props.group.healthCheckGracePeriod);
  const [tgArns, setTgArns] = useState<string[]>(props.group.targetGroupArns);

  const tgOptions = props.allInstanceTgs.map((g) => ({
    value: g.arn,
    label: g.name,
    description: `${g.protocol ?? ""}:${g.port ?? ""}`,
  }));
  const problem = asgCapacityError(min, desired, max);

  return (
    <FormModal
      title={`Edit ${props.group.name}`}
      submitLabel="Save changes"
      size="large"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/ec2/auto-scaling/group", {
              method: "PATCH",
              body: JSON.stringify({
                name: props.group.name,
                minSize: min,
                desiredCapacity: desired,
                maxSize: max,
                healthCheckType,
                healthCheckGracePeriod: gracePeriod,
                targetGroupArns: tgArns,
              }),
            }),
          `Updated Auto Scaling group ${props.group.name}.`,
          { inlineError: true },
        );
        if (res.ok) {
          await refreshElbAsg();
          props.onDone();
        }
        return res;
      }}
    >
      <ColumnLayout columns={3}>
        <FormField label="Desired capacity">
          <Input type="number" value={String(desired)} onChange={({ detail }) => setDesired(Number(detail.value))} />
        </FormField>
        <FormField label="Minimum capacity">
          <Input type="number" value={String(min)} onChange={({ detail }) => setMin(Number(detail.value))} />
        </FormField>
        <FormField label="Maximum capacity">
          <Input type="number" value={String(max)} onChange={({ detail }) => setMax(Number(detail.value))} />
        </FormField>
      </ColumnLayout>
      <ColumnLayout columns={2}>
        <FormField label="Health check type">
          <RadioGroup
            value={healthCheckType}
            onChange={({ detail }) => setHealthCheckType(detail.value === "ELB" ? "ELB" : "EC2")}
            items={[
              { value: "EC2", label: "EC2" },
              { value: "ELB", label: "ELB" },
            ]}
          />
        </FormField>
        <FormField label="Health check grace period (seconds)">
          <Input type="number" value={String(gracePeriod)} onChange={({ detail }) => setGracePeriod(Number(detail.value))} />
        </FormField>
      </ColumnLayout>
      <FormField label="Attached target groups">
        <Multiselect
          selectedOptions={tgOptions.filter((o) => tgArns.includes(o.value))}
          options={tgOptions}
          placeholder="None"
          empty="No instance target groups available"
          onChange={({ detail }) => setTgArns(detail.selectedOptions.map((o) => o.value!).filter(Boolean))}
        />
      </FormField>
    </FormModal>
  );
}

function AddScalingPolicyModal(props: { groupName: string; onDismiss: () => void; onDone: () => void }) {
  const [policyType, setPolicyType] = useState<"TargetTrackingScaling" | "SimpleScaling">("TargetTrackingScaling");
  const [policyName, setPolicyName] = useState("TargetTracking-CPU");
  const [metricType, setMetricType] = useState<(typeof TARGET_TRACKING_METRICS)[number]["value"]>("ASGAverageCPUUtilization");
  const [targetValue, setTargetValue] = useState(50);
  const [disableScaleIn, setDisableScaleIn] = useState(false);
  const [adjustmentType, setAdjustmentType] = useState<"ChangeInCapacity" | "ExactCapacity" | "PercentChangeInCapacity">("ChangeInCapacity");
  const [scalingAdjustment, setScalingAdjustment] = useState(1);
  const [cooldown, setCooldown] = useState(300);

  const problem = !policyName.trim()
    ? "Enter a policy name."
    : policyType === "TargetTrackingScaling" && (!Number.isFinite(targetValue) || targetValue <= 0)
      ? "Target value must be greater than 0."
      : null;

  return (
    <FormModal
      title="Create dynamic scaling policy"
      submitLabel="Create"
      size="large"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const payload =
          policyType === "TargetTrackingScaling"
            ? {
                name: props.groupName,
                action: "put-policy",
                policyType,
                policyName: policyName.trim(),
                metricType,
                targetValue,
                disableScaleIn,
              }
            : {
                name: props.groupName,
                action: "put-policy",
                policyType,
                policyName: policyName.trim(),
                adjustmentType,
                scalingAdjustment,
                cooldown,
              };
        const res = await run(
          () => api("/api/ec2/auto-scaling/group", { method: "POST", body: JSON.stringify(payload) }),
          `Scaling policy ${policyName.trim()} created.`,
          { inlineError: true },
        );
        if (res.ok) {
          await refreshElbAsg();
          props.onDone();
        }
        return res;
      }}
    >
      <FormField label="Policy type">
        <RadioGroup
          value={policyType}
          onChange={({ detail }) => {
            const next = detail.value === "SimpleScaling" ? "SimpleScaling" : "TargetTrackingScaling";
            setPolicyType(next);
            if (next === "SimpleScaling" && policyName === "TargetTracking-CPU") setPolicyName("ScaleOut-1");
            if (next === "TargetTrackingScaling" && policyName === "ScaleOut-1") setPolicyName("TargetTracking-CPU");
          }}
          items={[
            {
              value: "TargetTrackingScaling",
              label: "Target tracking scaling",
              description: "Maintains a target metric value and automatically manages CloudWatch alarms.",
            },
            {
              value: "SimpleScaling",
              label: "Simple scaling",
              description: "Adjusts capacity by a fixed or percentage amount when executed.",
            },
          ]}
        />
      </FormField>

      <FormField label="Policy name">
        <Input value={policyName} onChange={({ detail }) => setPolicyName(detail.value)} />
      </FormField>

      {policyType === "TargetTrackingScaling" ? (
        <SpaceBetween size="m">
          <FormField label="Metric type">
            <Select
              selectedOption={TARGET_TRACKING_METRICS.find((m) => m.value === metricType) ?? TARGET_TRACKING_METRICS[0]}
              options={[...TARGET_TRACKING_METRICS]}
              onChange={({ detail }) =>
                setMetricType((detail.selectedOption.value as (typeof TARGET_TRACKING_METRICS)[number]["value"]) ?? "ASGAverageCPUUtilization")
              }
            />
          </FormField>
          <FormField label="Target value">
            <Input type="number" value={String(targetValue)} onChange={({ detail }) => setTargetValue(Number(detail.value))} />
          </FormField>
          <Checkbox checked={disableScaleIn} onChange={({ detail }) => setDisableScaleIn(detail.checked)}>
            Disable scale-in to create a scale-out only policy
          </Checkbox>
        </SpaceBetween>
      ) : (
        <ColumnLayout columns={3}>
          <FormField label="Adjustment type">
            <Select
              selectedOption={{ value: adjustmentType, label: adjustmentType }}
              options={[
                { value: "ChangeInCapacity", label: "ChangeInCapacity" },
                { value: "ExactCapacity", label: "ExactCapacity" },
                { value: "PercentChangeInCapacity", label: "PercentChangeInCapacity" },
              ]}
              onChange={({ detail }) =>
                setAdjustmentType(
                  detail.selectedOption.value === "ExactCapacity" || detail.selectedOption.value === "PercentChangeInCapacity"
                    ? detail.selectedOption.value
                    : "ChangeInCapacity",
                )
              }
            />
          </FormField>
          <FormField label="Scaling adjustment">
            <Input type="number" value={String(scalingAdjustment)} onChange={({ detail }) => setScalingAdjustment(Number(detail.value))} />
          </FormField>
          <FormField label="Cooldown (seconds)">
            <Input type="number" value={String(cooldown)} onChange={({ detail }) => setCooldown(Number(detail.value))} />
          </FormField>
        </ColumnLayout>
      )}
    </FormModal>
  );
}
