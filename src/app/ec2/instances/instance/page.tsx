"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import Header from "@cloudscape-design/components/header";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import { ConsoleLink } from "@/components/ConsoleLink";
import { METRIC_RANGES, MetricChart, type MetricSeries } from "@/components/dynamodb-table";
import {
  ec2Crumbs,
  groupHref,
  imageHref,
  InstanceButtons,
  instanceHref,
  instancePath,
  InstanceStateIndicator,
  refreshInstances,
  RulesTable,
  TagsModal,
  TagsTable,
} from "@/components/ec2";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { formatDate } from "@/lib/format";
import { isTransitioning, type InstanceDetails, type SecurityGroup } from "@/lib/ec2";

export default function InstancePage() {
  return (
    <Suspense>
      <InstanceView />
    </Suspense>
  );
}

const copyable = (v?: string) => (v ? <CopyToClipboard variant="inline" textToCopy={v} copySuccessText="Copied" copyErrorText="Couldn't copy" /> : "-");

function InstanceView() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "details");
  const { data: i, error, isLoading, mutate } = useApi<InstanceDetails>(id ? instancePath(id) : null, {
    refreshInterval: (d) => (d && isTransitioning(d.state) ? 2000 : 0),
  });
  useBreadcrumbs(ec2Crumbs("instances", { text: id, href: instanceHref(id) }));
  if (isLoading) return <StatusIndicator type="loading">Loading instance</StatusIndicator>;
  if (error || !i) return <Alert type="error" header="Couldn't load the instance">{error?.message}</Alert>;
  const tabs = [
    { id: "details", label: "Details", content: <DetailsTab i={i} /> },
    { id: "status", label: "Status and alarms", content: <StatusTab i={i} /> },
    { id: "monitoring", label: "Monitoring", content: <MonitoringTab i={i} /> },
    { id: "security", label: "Security", content: <SecurityTab i={i} /> },
    { id: "networking", label: "Networking", content: <NetworkingTab i={i} /> },
    { id: "storage", label: "Storage", content: <StorageTab i={i} /> },
    { id: "tags", label: "Tags", content: <TagsTab i={i} /> },
  ];
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <InstanceButtons selected={[i]} onDetails />
          </SpaceBetween>
        }
      >
        Instance summary for {i.id}
        {i.name ? ` (${i.name})` : ""}
      </Header>
      <Container>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Instance ID">{copyable(i.id)}</Field>
          <Field label="Public IPv4 address">{copyable(i.publicIp)}</Field>
          <Field label="Private IPv4 addresses">{copyable(i.privateIp)}</Field>
          <Field label="Instance state">
            <InstanceStateIndicator state={i.state} />
          </Field>
          <Field label="Public DNS">{copyable(i.publicDns)}</Field>
          <Field label="Private IP DNS name (IPv4 only)">{copyable(i.privateDns)}</Field>
          <Field label="Instance type">{i.type}</Field>
          <Field label="VPC ID">{i.vpcId ?? "-"}</Field>
          <Field label="Subnet ID">{i.subnetId ?? "-"}</Field>
          <Field label="IAM Role">{i.iamProfileArn?.split("/").pop() ?? "-"}</Field>
          <Field label="Instance ARN">{copyable(i.arn)}</Field>
          <Field label="Auto-assigned IP address">{i.publicIp ? `${i.publicIp} [Public IP]` : "-"}</Field>
        </ColumnLayout>
      </Container>
      <Tabs activeTabId={tabs.some((t) => t.id === tab) ? tab : "details"} onChange={({ detail }) => setTab(detail.activeTabId)} tabs={tabs} />
    </SpaceBetween>
  );
}

function DetailsTab({ i }: { i: InstanceDetails }) {
  const enabled = (v: boolean) => (v ? "Enabled" : "Disabled");
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Instance details</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Platform">{i.platformDetails === "Linux/UNIX" ? "Linux/UNIX" : i.platformDetails}</Field>
          <Field label="AMI ID">
            <ConsoleLink href={imageHref(i.imageId)}>{i.imageId}</ConsoleLink>
          </Field>
          <Field label="Monitoring">{i.monitoring}</Field>
          <Field label="Platform details">{i.platformDetails}</Field>
          <Field label="AMI name">{i.imageName ?? "-"}</Field>
          <Field label="Termination protection">{enabled(i.terminationProtection)}</Field>
          <Field label="Stop protection">{enabled(i.stopProtection)}</Field>
          <Field label="Launch time">{formatDate(i.launchTime)}</Field>
          <Field label="Lifecycle">normal</Field>
          <Field label="Shutdown behavior">{i.shutdownBehavior === "stop" ? "Stop" : "Terminate"}</Field>
          <Field label="Key pair assigned at launch">{i.keyName ?? "-"}</Field>
          <Field label="State transition reason">{i.transitionReason ?? "-"}</Field>
          <Field label="State transition message">{i.stateReason ?? "-"}</Field>
          <Field label="Owner">{i.ownerId || "-"}</Field>
          <Field label="Architecture">{i.architecture}</Field>
          <Field label="Virtualization type">{i.virtualization ?? "-"}</Field>
          <Field label="Hypervisor">{i.hypervisor ?? "-"}</Field>
        </ColumnLayout>
      </Container>
      <Container header={<Header variant="h2">Host and placement group</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Availability Zone">{i.az}</Field>
          <Field label="Tenancy">{i.tenancy ?? "default"}</Field>
          <Field label="Placement group">-</Field>
        </ColumnLayout>
      </Container>
      <Container header={<Header variant="h2">Instance metadata options</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="Instance metadata service">{i.metadata.endpoint === "enabled" ? "Enabled" : "Disabled"}</Field>
          <Field label="IMDSv2">{i.metadata.tokens === "required" ? "Required" : "Optional"}</Field>
          <Field label="Metadata response hop limit">{i.metadata.hopLimit}</Field>
          <Field label="Allow tags in instance metadata">{i.metadata.tags === "enabled" ? "Enabled" : "Disabled"}</Field>
        </ColumnLayout>
      </Container>
      <Container header={<Header variant="h2">User data</Header>}>
        {i.userData ? <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 12 }}>{i.userData}</pre> : <Box color="text-status-inactive">No user data</Box>}
      </Container>
    </SpaceBetween>
  );
}

function StatusTab({ i }: { i: InstanceDetails }) {
  const check = (s?: string, label = "") =>
    i.state !== "running" ? (
      <Box color="text-status-inactive">-</Box>
    ) : s === "ok" ? (
      <StatusIndicator>{label} check passed</StatusIndicator>
    ) : s === "impaired" ? (
      <StatusIndicator type="error">{label} check failed</StatusIndicator>
    ) : (
      <StatusIndicator type="pending">Initializing</StatusIndicator>
    );
  return (
    <Container header={<Header variant="h2" description="Status checks detect problems that may impair this instance from running your applications.">Status checks</Header>}>
      <ColumnLayout columns={2} variant="text-grid">
        <Field label="System status checks">{check(i.systemStatus, "System reachability")}</Field>
        <Field label="Instance status checks">{check(i.instanceStatus, "Instance reachability")}</Field>
      </ColumnLayout>
    </Container>
  );
}

function MonitoringTab({ i }: { i: InstanceDetails }) {
  const [hours, setHours] = useState("1");
  const detailed = i.monitoring === "enabled";
  const { data, isLoading, mutate } = useApi<Record<string, MetricSeries[]>>(instancePath(i.id, "metrics", `&hours=${hours}${detailed ? "&detailed=1" : ""}`));
  const h = Number(hours);
  const chart = (title: string, unit: string, key: string) => <MetricChart title={title} unit={unit} series={data?.[key]} hours={h} loading={isLoading} />;
  return (
    <SpaceBetween size="l">
      <Header
        variant="h2"
        description={detailed ? "Detailed monitoring is on: metrics every minute." : "Basic monitoring: metrics every five minutes. Turn on detailed monitoring from Actions, Monitor and troubleshoot."}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <SegmentedControl selectedId={hours} onChange={({ detail }) => setHours(detail.selectedId)} label="Time range" options={METRIC_RANGES} />
            <Button iconName="refresh" ariaLabel="Refresh metrics" onClick={() => mutate()} />
          </SpaceBetween>
        }
      >
        Metrics
      </Header>
      <ColumnLayout columns={2}>
        {chart("CPU utilization (%)", "Percent", "cpu")}
        {chart("Status check failed (any)", "Count", "status")}
        {chart("Network in (bytes)", "Bytes", "networkIn")}
        {chart("Network out (bytes)", "Bytes", "networkOut")}
        {chart("Network packets in (count)", "Count", "packetsIn")}
        {chart("Network packets out (count)", "Count", "packetsOut")}
        {chart("Disk reads (bytes)", "Bytes", "diskReads")}
        {chart("Disk writes (bytes)", "Bytes", "diskWrites")}
        {chart("Disk read operations (operations)", "Count", "diskReadOps")}
        {chart("Disk write operations (operations)", "Count", "diskWriteOps")}
        {chart("Metadata no token (count)", "Count", "metadataNoToken")}
      </ColumnLayout>
    </SpaceBetween>
  );
}

function SecurityTab({ i }: { i: InstanceDetails }) {
  const ids = i.securityGroups.map((g) => g.id);
  const { data } = useApi<{ groups: SecurityGroup[] }>("/api/ec2/security-groups");
  const groups = (data?.groups ?? []).filter((g) => ids.includes(g.id));
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Security details</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="IAM Role">{i.iamProfileArn?.split("/").pop() ?? "-"}</Field>
          <Field label="Owner ID">{i.ownerId || "-"}</Field>
          <Field label="Launch time">{formatDate(i.launchTime)}</Field>
          <Field label="Security groups">
            <SpaceBetween size="xxs">
              {i.securityGroups.map((g) => (
                <ConsoleLink key={g.id} href={groupHref(g.id)}>
                  {g.id} ({g.name})
                </ConsoleLink>
              ))}
            </SpaceBetween>
          </Field>
        </ColumnLayout>
      </Container>
      <RulesTable direction="inbound" rules={groups.flatMap((g) => g.inbound)} header={<Header variant="h3">Inbound rules</Header>} />
      <RulesTable direction="outbound" rules={groups.flatMap((g) => g.outbound)} header={<Header variant="h3">Outbound rules</Header>} />
    </SpaceBetween>
  );
}

function NetworkingTab({ i }: { i: InstanceDetails }) {
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Networking details</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Public IPv4 address">{i.publicIp ?? "-"}</Field>
          <Field label="Private IPv4 addresses">{i.privateIp ?? "-"}</Field>
          <Field label="VPC ID">{i.vpcId ?? "-"}</Field>
          <Field label="Public DNS">{i.publicDns ?? "-"}</Field>
          <Field label="Private IP DNS name (IPv4 only)">{i.privateDns ?? "-"}</Field>
          <Field label="Subnet ID">{i.subnetId ?? "-"}</Field>
          <Field label="Availability Zone">{i.az}</Field>
        </ColumnLayout>
      </Container>
      <Table
        header={<Header variant="h2" counter={`(${i.networkInterfaces.length})`}>Network interfaces</Header>}
        items={i.networkInterfaces}
        columnDefinitions={[
          { id: "id", header: "Interface ID", cell: (n) => n.id },
          { id: "description", header: "Description", cell: (n) => n.description || "-" },
          { id: "privateIp", header: "IPv4 Prefixes / Private IPv4 address", cell: (n) => n.privateIp ?? "-" },
          { id: "publicIp", header: "Public IPv4 address", cell: (n) => n.publicIp ?? "-" },
          { id: "subnet", header: "Subnet ID", cell: (n) => n.subnetId ?? "-" },
          { id: "vpc", header: "VPC ID", cell: (n) => n.vpcId ?? "-" },
          { id: "mac", header: "MAC address", cell: (n) => n.mac ?? "-" },
          { id: "groups", header: "Security groups", cell: (n) => n.securityGroups.map((g) => g.name).join(", ") || "-" },
          { id: "delete", header: "Delete on termination", cell: (n) => (n.deleteOnTermination ? "Yes" : "No") },
        ]}
        empty={<Box textAlign="center">No network interfaces</Box>}
      />
    </SpaceBetween>
  );
}

function StorageTab({ i }: { i: InstanceDetails }) {
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Root device details</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Root device name">{i.rootDeviceName ?? "-"}</Field>
          <Field label="Root device type">{i.rootDeviceType.toUpperCase()}</Field>
          <Field label="EBS optimization">{i.ebsOptimized ? "enabled" : "disabled"}</Field>
        </ColumnLayout>
      </Container>
      <Table
        header={<Header variant="h2" counter={`(${i.blockDevices.length})`}>Block devices</Header>}
        items={i.blockDevices}
        columnDefinitions={[
          { id: "volume", header: "Volume ID", cell: (b) => b.volumeId },
          { id: "device", header: "Device name", cell: (b) => b.device },
          { id: "size", header: "Volume size (GiB)", cell: (b) => b.size ?? "-" },
          { id: "type", header: "Volume type", cell: (b) => b.volumeType ?? "-" },
          { id: "iops", header: "IOPS", cell: (b) => b.iops ?? "-" },
          { id: "status", header: "Attachment status", cell: (b) => <StatusIndicator type={b.status === "attached" ? "success" : "pending"}>{b.status}</StatusIndicator> },
          { id: "time", header: "Attachment time", cell: (b) => formatDate(b.attachTime) },
          { id: "encrypted", header: "Encrypted", cell: (b) => (b.encrypted ? "Yes" : "No") },
          { id: "kms", header: "KMS key ID", cell: (b) => b.kmsKeyId ?? "-" },
          { id: "delete", header: "Delete on termination", cell: (b) => (b.deleteOnTermination ? "Yes" : "No") },
        ]}
        empty={<Box textAlign="center">No block devices</Box>}
      />
    </SpaceBetween>
  );
}

function TagsTab({ i }: { i: InstanceDetails }) {
  const [managing, setManaging] = useState(false);
  return (
    <>
      <TagsTable tags={i.tags} onManage={i.state === "terminated" ? undefined : () => setManaging(true)} />
      {managing && <TagsModal resourceId={i.id} tags={i.tags} title="Manage tags" onDismiss={() => setManaging(false)} onSaved={refreshInstances} />}
    </>
  );
}
