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
import { ConsoleLink } from "@/components/ConsoleLink";
import { TagsModal, TagsTable } from "@/components/ec2";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { refreshVpc, routeTableHref, State, subnetHref, vpcCrumbs, vpcHref } from "@/components/vpc";
import { DeleteSubnetsModal } from "@/components/vpc-delete";
import { RoutesTable } from "@/components/vpc-routes";
import type { RouteTable, Subnet } from "@/lib/vpc";

export default function SubnetPage() {
  return (
    <Suspense>
      <SubnetDetails />
    </Suspense>
  );
}

function SubnetDetails() {
  const params = useSearchParams();
  const router = useRouter();
  const id = params.get("id") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "route-table");
  const [action, setAction] = useState<"tags" | "delete" | null>(null);
  const { data, error, isLoading, mutate } = useApi<{ subnets: Subnet[] }>("/api/vpc/subnets");
  const s = data?.subnets.find((x) => x.id === id);
  const rt = useApi<RouteTable>(s?.routeTableId ? `/api/vpc/route-table?id=${s.routeTableId}` : null).data;
  useBreadcrumbs(vpcCrumbs("subnets", { text: id, href: subnetHref(id) }));
  if (isLoading) return <StatusIndicator type="loading">Loading subnet</StatusIndicator>;
  if (error || !s) return <Alert type="error" header="Couldn't load the subnet">{error?.message ?? `The subnet ID '${id}' does not exist.`}</Alert>;
  const go = (page: string) => router.push(`/vpc/subnets/${page}?id=${s.id}`);
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <ButtonDropdown
              items={[
                { id: "settings", text: "Edit subnet settings" },
                { id: "route-table", text: "Edit route table association" },
                { id: "tags", text: "Manage tags" },
                { id: "delete", text: "Delete subnet" },
              ]}
              onItemClick={({ detail }) => (detail.id === "settings" || detail.id === "route-table" ? go(detail.id) : setAction(detail.id as "tags" | "delete"))}
            >
              Actions
            </ButtonDropdown>
          </SpaceBetween>
        }
      >
        {s.id}
        {s.name ? ` / ${s.name}` : ""}
      </Header>
      <Container header={<Header variant="h2">Details</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="Subnet ID">{s.id}</Field>
          <Field label="Subnet ARN">{s.arn ?? "-"}</Field>
          <Field label="State">
            <State state={s.state} />
          </Field>
          <Field label="IPv4 CIDR">{s.cidr}</Field>
          <Field label="Available IPv4 addresses">{s.availableIps}</Field>
          <Field label="Availability Zone">{s.az}</Field>
          <Field label="Availability Zone ID">{s.azId ?? "-"}</Field>
          <Field label="VPC">
            <ConsoleLink href={vpcHref(s.vpcId)}>{s.vpcId}</ConsoleLink>
          </Field>
          <Field label="Route table">{s.routeTableId ? <ConsoleLink href={routeTableHref(s.routeTableId)}>{s.routeTableId}</ConsoleLink> : "-"}</Field>
          <Field label="Network ACL">{s.networkAclId ?? "-"}</Field>
          <Field label="Default subnet">{s.isDefault ? "Yes" : "No"}</Field>
          <Field label="Auto-assign public IPv4 address">{s.mapPublicIp ? "Yes" : "No"}</Field>
          <Field label="Owner">{s.ownerId}</Field>
        </ColumnLayout>
      </Container>
      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          {
            id: "route-table",
            label: "Route table",
            content: (
              <SpaceBetween size="m">
                <Container
                  header={
                    <Header variant="h2" actions={<Button onClick={() => go("route-table")}>Edit route table association</Button>}>
                      Route table: {s.routeTableId ? <ConsoleLink href={routeTableHref(s.routeTableId)}>{s.routeTableId}</ConsoleLink> : "-"}
                      {rt?.main ? " (main)" : ""}
                    </Header>
                  }
                >
                  <RoutesTable routes={rt?.routes ?? []} loading={!rt} />
                </Container>
              </SpaceBetween>
            ),
          },
          { id: "tags", label: "Tags", content: <TagsTable tags={s.tags} onManage={() => setAction("tags")} /> },
        ]}
      />
      {action === "tags" && <TagsModal resourceId={s.id} tags={s.tags} title="Manage tags" onDismiss={() => setAction(null)} onSaved={refreshVpc} />}
      {action === "delete" && <DeleteSubnetsModal subnets={[s]} onDismiss={() => setAction(null)} onDone={() => router.push("/vpc/subnets")} />}
    </SpaceBetween>
  );
}
