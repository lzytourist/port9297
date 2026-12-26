"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import { ConsoleLink } from "@/components/ConsoleLink";
import { TagsModal, TagsTable } from "@/components/ec2";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { refreshVpc, routeTableHref, State, subnetHref, vpcCrumbs, vpcHref } from "@/components/vpc";
import { DeleteVpcModal } from "@/components/vpc-delete";
import type { InternetGateway, NatGateway, RouteTable, Subnet, VpcDetails } from "@/lib/vpc";

export default function VpcPage() {
  return (
    <Suspense>
      <VpcDetailsView />
    </Suspense>
  );
}

const onOff = (b: boolean) => (b ? "Enabled" : "Disabled");

function VpcDetailsView() {
  const params = useSearchParams();
  const router = useRouter();
  const id = params.get("id") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "map");
  const [action, setAction] = useState<"tags" | "delete" | null>(null);
  const q = `?vpc=${encodeURIComponent(id)}`;
  const { data: v, error, isLoading, mutate } = useApi<VpcDetails>(id ? `/api/vpc/vpc?id=${encodeURIComponent(id)}` : null);
  const subnets = useApi<{ subnets: Subnet[] }>(id ? `/api/vpc/subnets${q}` : null).data?.subnets ?? [];
  const tables = useApi<{ routeTables: RouteTable[] }>(id ? `/api/vpc/route-tables${q}` : null).data?.routeTables ?? [];
  const igws = (useApi<{ internetGateways: InternetGateway[] }>(id ? "/api/vpc/internet-gateways" : null).data?.internetGateways ?? []).filter((g) => g.vpcId === id);
  const nats = (useApi<{ natGateways: NatGateway[] }>(id ? "/api/vpc/nat-gateways" : null).data?.natGateways ?? []).filter((n) => n.vpcId === id && n.state !== "deleted");
  useBreadcrumbs(vpcCrumbs("vpcs", { text: id, href: vpcHref(id) }));
  if (isLoading) return <StatusIndicator type="loading">Loading VPC</StatusIndicator>;
  if (error || !v) return <Alert type="error" header="Couldn't load the VPC">{error?.message}</Alert>;
  const column = (title: string, items: { id: string; label: string; href?: string; sub?: string }[]) => (
    <SpaceBetween size="xs">
      <Box variant="h4">
        {title} ({items.length})
      </Box>
      {items.length ? (
        items.map((i) => (
          <Box key={i.id} padding={{ vertical: "xxs" }}>
            {i.href ? <ConsoleLink href={i.href}>{i.label}</ConsoleLink> : i.label}
            {i.sub && (
              <Box fontSize="body-s" color="text-body-secondary">
                {i.sub}
              </Box>
            )}
          </Box>
        ))
      ) : (
        <Box color="text-body-secondary">None</Box>
      )}
    </SpaceBetween>
  );
  const name = (x: { id: string; name: string }) => x.name || x.id;
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <ButtonDropdown
              items={[
                { id: "settings", text: "Edit VPC settings" },
                { id: "tags", text: "Manage tags" },
                { id: "delete", text: "Delete VPC" },
              ]}
              onItemClick={({ detail }) => (detail.id === "settings" ? router.push(`/vpc/vpcs/settings?id=${v.id}`) : setAction(detail.id as "tags" | "delete"))}
            >
              Actions
            </ButtonDropdown>
          </SpaceBetween>
        }
      >
        {v.id}
        {v.name ? ` / ${v.name}` : ""}
      </Header>
      <Container header={<Header variant="h2">Details</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="VPC ID">{v.id}</Field>
          <Field label="State">
            <State state={v.state} />
          </Field>
          <Field label="DNS hostnames">{onOff(v.dnsHostnames)}</Field>
          <Field label="DNS resolution">{onOff(v.dnsSupport)}</Field>
          <Field label="Tenancy">{v.tenancy}</Field>
          <Field label="DHCP option set">{v.dhcpOptionsId ?? "-"}</Field>
          <Field label="Main route table">{v.mainRouteTableId ? <ConsoleLink href={routeTableHref(v.mainRouteTableId)}>{v.mainRouteTableId}</ConsoleLink> : "-"}</Field>
          <Field label="Main network ACL">{v.mainNetworkAclId ?? "-"}</Field>
          <Field label="Default VPC">{v.isDefault ? "Yes" : "No"}</Field>
          <Field label="IPv4 CIDR">{v.cidr}</Field>
          <Field label="Owner ID">{v.ownerId}</Field>
        </ColumnLayout>
      </Container>
      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          {
            id: "map",
            label: "Resource map",
            content: (
              <Container header={<Header variant="h2">Resource map</Header>}>
                <ColumnLayout columns={4} borders="vertical">
                  {column("VPC", [{ id: v.id, label: name(v), sub: v.cidr }])}
                  {column(
                    "Subnets",
                    subnets.map((s) => ({ id: s.id, label: name(s), href: subnetHref(s.id), sub: `${s.az} · ${s.cidr}` })),
                  )}
                  {column(
                    "Route tables",
                    tables.map((r) => ({ id: r.id, label: name(r), href: routeTableHref(r.id), sub: `${r.main ? "Main · " : ""}${r.subnets.length} subnet${r.subnets.length === 1 ? "" : "s"}` })),
                  )}
                  {column("Network connections", [
                    ...igws.map((g) => ({ id: g.id, label: name(g), href: "/vpc/internet-gateways", sub: "Internet gateway" })),
                    ...nats.map((n) => ({ id: n.id, label: name(n), href: "/vpc/nat-gateways", sub: `NAT gateway · ${n.state}` })),
                  ])}
                </ColumnLayout>
              </Container>
            ),
          },
          {
            id: "cidrs",
            label: "CIDRs",
            content: (
              <Table
                header={<Header variant="h2" counter={`(${v.cidrs.length})`}>IPv4 CIDRs</Header>}
                items={v.cidrs.map((c) => ({ cidr: c }))}
                columnDefinitions={[
                  { id: "cidr", header: "CIDR", cell: (c) => c.cidr },
                  { id: "status", header: "Status", cell: () => <StatusIndicator>Associated</StatusIndicator> },
                ]}
              />
            ),
          },
          { id: "tags", label: "Tags", content: <TagsTable tags={v.tags} onManage={() => setAction("tags")} /> },
        ]}
      />
      {action === "tags" && <TagsModal resourceId={v.id} tags={v.tags} title="Manage tags" onDismiss={() => setAction(null)} onSaved={refreshVpc} />}
      {action === "delete" && <DeleteVpcModal vpc={v} onDismiss={() => setAction(null)} onDone={() => router.push("/vpc/vpcs")} />}
    </SpaceBetween>
  );
}
