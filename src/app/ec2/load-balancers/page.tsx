"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { ec2Crumbs } from "@/components/ec2";
import { copyable, lbHref, LbStateIndicator, refreshElbAsg, TestAlbModal, vpcHref } from "@/components/elb-asg";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { pollLb, type LoadBalancerSummary } from "@/lib/elb-asg";

export default function LoadBalancersPage() {
  useBreadcrumbs(ec2Crumbs("load-balancers"));
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ loadBalancers: LoadBalancerSummary[] }>("/api/ec2/load-balancers", {
    refreshInterval: (d) => pollLb((d?.loadBalancers ?? []).map((x) => x.state)),
  });
  const [testing, setTesting] = useState<LoadBalancerSummary | null>(null);
  const [deleting, setDeleting] = useState<LoadBalancerSummary | null>(null);

  const lbs = data?.loadBalancers ?? [];
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(lbs, {
    filtering: {
      filteringFunction: (lb, text) => {
        const q = text.toLowerCase();
        return [lb.name, lb.dnsName, lb.type, lb.scheme, lb.state, lb.vpcId ?? ""].some((v) => v.toLowerCase().includes(q));
      },
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No load balancers</b>
            <Box color="inherit">Create an Application Load Balancer (HTTP/HTTPS) or Network Load Balancer (TCP/UDP).</Box>
            <Button onClick={() => router.push("/ec2/load-balancers/create")}>Create load balancer</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: <Box textAlign="center"><b>No matching load balancers</b></Box>,
    },
    pagination: { pageSize: 25 },
    selection: { trackBy: "arn" },
  });

  const selected = collectionProps.selectedItems?.[0] ?? null;

  return (
    <SpaceBetween size="l">
      <Table
        {...collectionProps}
        variant="full-page"
        items={items}
        loading={isLoading}
        selectionType="single"
        trackBy="arn"
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${lbs.length})` : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button
                  disabled={!selected || selected.type !== "application" || selected.state !== "active"}
                  onClick={() => selected && setTesting(selected)}
                >
                  Test HTTP
                </Button>
                <Button disabled={!selected} onClick={() => selected && setDeleting(selected)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push("/ec2/load-balancers/create")}>
                  Create load balancer
                </Button>
              </SpaceBetween>
            }
          >
            Load balancers
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Find load balancers" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", cell: (lb) => <ConsoleLink href={lbHref(lb.arn)}>{lb.name}</ConsoleLink> },
          { id: "dns", header: "DNS name", cell: (lb) => copyable(lb.dnsName) },
          { id: "state", header: "State", cell: (lb) => <LbStateIndicator state={lb.state} /> },
          { id: "type", header: "Type", cell: (lb) => lb.type },
          { id: "scheme", header: "Scheme", cell: (lb) => lb.scheme },
          {
            id: "vpc",
            header: "VPC",
            cell: (lb) => (lb.vpcId ? <ConsoleLink href={vpcHref(lb.vpcId)}>{lb.vpcId}</ConsoleLink> : "-"),
          },
          { id: "azs", header: "Availability Zones", cell: (lb) => lb.availabilityZones.map((z) => z.zoneName).join(", ") || "-" },
          { id: "created", header: "Date created", cell: (lb) => formatDate(lb.createdAt) },
        ]}
      />

      {testing && <TestAlbModal arn={testing.arn} name={testing.name} dnsName={testing.dnsName} onDismiss={() => setTesting(null)} />}

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete load balancer ${deleting.name}`}
          confirmLabel="Delete"
          confirmPhrase="confirm"
          onDismiss={() => setDeleting(null)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/ec2/load-balancer?arn=${encodeURIComponent(deleting.arn)}`, { method: "DELETE" }),
              `Load balancer ${deleting.name} deleted.`,
            );
            if (res.ok) {
              setDeleting(null);
              actions.setSelectedItems([]);
              await refreshElbAsg();
            }
          }}
        >
          <Box>Permanently delete load balancer <b>{deleting.name}</b>? Disable deletion protection first if enabled.</Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
