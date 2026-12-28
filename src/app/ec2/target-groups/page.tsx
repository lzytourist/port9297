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
import { lbHref, refreshElbAsg, tgHref, vpcHref } from "@/components/elb-asg";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import type { TargetGroupSummary } from "@/lib/elb-asg";

export default function TargetGroupsPage() {
  useBreadcrumbs(ec2Crumbs("target-groups"));
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ targetGroups: TargetGroupSummary[] }>("/api/ec2/target-groups");
  const [deleting, setDeleting] = useState<TargetGroupSummary | null>(null);

  const groups = data?.targetGroups ?? [];
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(groups, {
    filtering: {
      filteringFunction: (g, text) => {
        const q = text.toLowerCase();
        return [g.name, g.targetType, g.protocol ?? "", String(g.port ?? ""), g.vpcId ?? ""].some((v) => v.toLowerCase().includes(q));
      },
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No target groups</b>
            <Box color="inherit">Target groups route requests to EC2 instances, IP addresses, or Lambda functions.</Box>
            <Button onClick={() => router.push("/ec2/target-groups/create")}>Create target group</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: <Box textAlign="center"><b>No matching target groups</b></Box>,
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
            counter={data ? `(${groups.length})` : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!selected} onClick={() => selected && setDeleting(selected)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push("/ec2/target-groups/create")}>
                  Create target group
                </Button>
              </SpaceBetween>
            }
          >
            Target groups
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Find target groups" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", cell: (g) => <ConsoleLink href={tgHref(g.arn)}>{g.name}</ConsoleLink> },
          { id: "type", header: "Target type", cell: (g) => g.targetType },
          { id: "protocol", header: "Protocol", cell: (g) => g.protocol ?? "-" },
          { id: "port", header: "Port", cell: (g) => g.port ?? "-" },
          {
            id: "vpc",
            header: "VPC",
            cell: (g) => (g.vpcId ? <ConsoleLink href={vpcHref(g.vpcId)}>{g.vpcId}</ConsoleLink> : "-"),
          },
          {
            id: "lbs",
            header: "Load balancer",
            cell: (g) =>
              g.loadBalancerArns.length ? (
                <SpaceBetween direction="horizontal" size="xs">
                  {g.loadBalancerArns.map((arn) => (
                    <ConsoleLink key={arn} href={lbHref(arn)}>
                      {arn.split("/")[2] ?? arn}
                    </ConsoleLink>
                  ))}
                </SpaceBetween>
              ) : (
                "None associated"
              ),
          },
        ]}
      />

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete target group ${deleting.name}`}
          confirmLabel="Delete"
          confirmPhrase={deleting.name}
          onDismiss={() => setDeleting(null)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/ec2/target-group?arn=${encodeURIComponent(deleting.arn)}`, { method: "DELETE" }),
              `Target group ${deleting.name} deleted.`,
            );
            if (res.ok) {
              setDeleting(null);
              actions.setSelectedItems([]);
              await refreshElbAsg();
            }
          }}
        >
          <Box>Permanently delete target group <b>{deleting.name}</b>?</Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
