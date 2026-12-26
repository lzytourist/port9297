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
import { refreshVpc, routeTableHref, subnetHref, vpcCrumbs, vpcHref } from "@/components/vpc";
import { DeleteRouteTableModal, SetMainModal } from "@/components/vpc-delete";
import { RoutesTable } from "@/components/vpc-routes";
import type { RouteTable, Subnet } from "@/lib/vpc";

export default function RouteTablePage() {
  return (
    <Suspense>
      <RouteTableDetails />
    </Suspense>
  );
}

function RouteTableDetails() {
  const params = useSearchParams();
  const router = useRouter();
  const id = params.get("id") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "routes");
  const [action, setAction] = useState<"tags" | "delete" | "main" | null>(null);
  const { data: r, error, isLoading, mutate } = useApi<RouteTable>(id ? `/api/vpc/route-table?id=${encodeURIComponent(id)}` : null);
  const subnets = useApi<{ subnets: Subnet[] }>(r ? `/api/vpc/subnets?vpc=${r.vpcId}` : null).data?.subnets ?? [];
  useBreadcrumbs(vpcCrumbs("route-tables", { text: id, href: routeTableHref(id) }));
  if (isLoading) return <StatusIndicator type="loading">Loading route table</StatusIndicator>;
  if (error || !r) return <Alert type="error" header="Couldn't load the route table">{error?.message}</Alert>;
  const go = (page: string) => router.push(`/vpc/route-tables/${page}?id=${r.id}`);
  const explicit = subnets.filter((s) => r.subnets.some((a) => a.subnetId === s.id));
  const implicit = r.main ? subnets.filter((s) => s.routeTableId === r.id && !explicit.includes(s)) : [];
  const subnetColumns = [
    { id: "name", header: "Name", cell: (s: Subnet) => s.name || "-" },
    { id: "id", header: "Subnet ID", cell: (s: Subnet) => <ConsoleLink href={subnetHref(s.id)}>{s.id}</ConsoleLink> },
    { id: "cidr", header: "IPv4 CIDR", cell: (s: Subnet) => s.cidr },
  ];
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <ButtonDropdown
              items={[
                { id: "main", text: "Set main route table", disabled: r.main },
                { id: "associations", text: "Edit subnet associations" },
                { id: "routes", text: "Edit routes" },
                { id: "tags", text: "Manage tags" },
                { id: "delete", text: "Delete route table" },
              ]}
              onItemClick={({ detail }) => (detail.id === "routes" || detail.id === "associations" ? go(detail.id) : setAction(detail.id as "tags" | "delete" | "main"))}
            >
              Actions
            </ButtonDropdown>
          </SpaceBetween>
        }
      >
        {r.id}
        {r.name ? ` / ${r.name}` : ""}
      </Header>
      <Container header={<Header variant="h2">Details</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="Route table ID">{r.id}</Field>
          <Field label="Main">{r.main ? "Yes" : "No"}</Field>
          <Field label="Explicit subnet associations">{r.subnets.length ? r.subnets.map((s) => s.subnetId).join(", ") : "-"}</Field>
          <Field label="Edge associations">-</Field>
          <Field label="VPC">
            <ConsoleLink href={vpcHref(r.vpcId)}>{r.vpcId}</ConsoleLink>
          </Field>
          <Field label="Owner ID">{r.ownerId}</Field>
        </ColumnLayout>
      </Container>
      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          {
            id: "routes",
            label: "Routes",
            content: <RoutesTable routes={r.routes} header={<Header variant="h2" counter={`(${r.routes.length})`} actions={<Button onClick={() => go("routes")}>Edit routes</Button>}>Routes</Header>} />,
          },
          {
            id: "associations",
            label: "Subnet associations",
            content: (
              <SpaceBetween size="l">
                <Table
                  header={
                    <Header variant="h2" counter={`(${explicit.length})`} actions={<Button onClick={() => go("associations")}>Edit subnet associations</Button>}>
                      Explicit subnet associations
                    </Header>
                  }
                  items={explicit}
                  columnDefinitions={subnetColumns}
                  empty={<Box textAlign="center" color="inherit">No subnet associations</Box>}
                />
                <Table
                  header={
                    <Header variant="h2" counter={`(${implicit.length})`} description="Subnets without an explicit association use the VPC's main route table.">
                      Subnets without explicit associations
                    </Header>
                  }
                  items={implicit}
                  columnDefinitions={subnetColumns}
                  empty={<Box textAlign="center" color="inherit">{r.main ? "Every subnet has an explicit association." : "Only the main route table has implicit associations."}</Box>}
                />
              </SpaceBetween>
            ),
          },
          { id: "tags", label: "Tags", content: <TagsTable tags={r.tags} onManage={() => setAction("tags")} /> },
        ]}
      />
      {action === "tags" && <TagsModal resourceId={r.id} tags={r.tags} title="Manage tags" onDismiss={() => setAction(null)} onSaved={refreshVpc} />}
      {action === "delete" && <DeleteRouteTableModal table={r} onDismiss={() => setAction(null)} onDone={() => router.push("/vpc/route-tables")} />}
      {action === "main" && <SetMainModal table={r} onDismiss={() => setAction(null)} />}
    </SpaceBetween>
  );
}
