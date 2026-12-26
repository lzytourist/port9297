"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import { ConsoleLink } from "@/components/ConsoleLink";
import { DeleteGroupsModal, ec2Crumbs, groupHref, refreshGroups, TagsModal } from "@/components/ec2";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { nameOf, type SecurityGroup } from "@/lib/ec2";

type Action = "details" | "inbound" | "outbound" | "tags" | "delete";

export default function SecurityGroupsPage() {
  useBreadcrumbs(ec2Crumbs("security-groups"));
  const router = useRouter();
  const [action, setAction] = useState<Action | null>(null);
  const { data, isLoading, mutate } = useApi<{ groups: SecurityGroup[] }>("/api/ec2/security-groups");
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(data?.groups ?? [], {
    filtering: {
      filteringFunction: (g, text) => [g.name, g.id, g.description, g.vpcId ?? "", ...g.tags.flatMap((t) => [t.key, t.value])].some((v) => v.toLowerCase().includes(text.toLowerCase())),
      empty: <Box textAlign="center" color="inherit"><b>No security groups</b></Box>,
      noMatch: <Box textAlign="center" color="inherit"><b>No matches</b></Box>,
    },
    pagination: { pageSize: 25 },
    sorting: {},
    selection: { trackBy: "id", keepSelection: false },
  });
  const selected = collectionProps.selectedItems ?? [];
  const one = selected.length === 1 ? selected[0] : null;
  const go = (a: Action) => {
    if (a === "details" && one) router.push(groupHref(one.id));
    else if ((a === "inbound" || a === "outbound") && one) router.push(`/ec2/security-groups/rules?id=${one.id}&direction=${a}`);
    else setAction(a);
  };
  return (
    <>
      <Table
        {...collectionProps}
        variant="full-page"
        loading={isLoading}
        loadingText="Loading security groups"
        items={items}
        selectionType="multi"
        trackBy="id"
        ariaLabels={{ itemSelectionLabel: (_, g) => g.name, allItemsSelectionLabel: () => "Select all security groups", selectionGroupLabel: "Security groups" }}
        resizableColumns
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? (selected.length ? `(${selected.length}/${data.groups.length})` : `(${data.groups.length})`) : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <ButtonDropdown
                  disabled={!selected.length}
                  items={[
                    { id: "details", text: "View details", disabled: !one },
                    { id: "inbound", text: "Edit inbound rules", disabled: !one },
                    { id: "outbound", text: "Edit outbound rules", disabled: !one },
                    { id: "tags", text: "Manage tags", disabled: !one },
                    { id: "delete", text: "Delete security groups" },
                  ]}
                  onItemClick={({ detail }) => go(detail.id as Action)}
                >
                  Actions
                </ButtonDropdown>
                <Button variant="primary" onClick={() => router.push("/ec2/security-groups/create")}>
                  Create security group
                </Button>
              </SpaceBetween>
            }
          >
            Security Groups
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Find resources by attribute or tag" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "tagName", header: "Name", cell: (g) => nameOf(g.tags) || "-" },
          { id: "id", header: "Security group ID", sortingField: "id", cell: (g) => <ConsoleLink href={groupHref(g.id)}>{g.id}</ConsoleLink> },
          { id: "name", header: "Security group name", sortingField: "name", cell: (g) => g.name },
          { id: "vpc", header: "VPC ID", sortingField: "vpcId", cell: (g) => g.vpcId ?? "-" },
          { id: "description", header: "Description", cell: (g) => g.description },
          { id: "owner", header: "Owner", cell: (g) => g.ownerId },
          { id: "inbound", header: "Inbound rules count", cell: (g) => `${g.inbound.length} Permission ${g.inbound.length === 1 ? "entry" : "entries"}` },
          { id: "outbound", header: "Outbound rules count", cell: (g) => `${g.outbound.length} Permission ${g.outbound.length === 1 ? "entry" : "entries"}` },
        ]}
      />
      {action === "delete" && (
        <DeleteGroupsModal
          groups={selected}
          onDismiss={() => setAction(null)}
          onDone={() => {
            setAction(null);
            actions.setSelectedItems([]);
          }}
        />
      )}
      {action === "tags" && one && <TagsModal resourceId={one.id} tags={one.tags} title="Manage tags" onDismiss={() => setAction(null)} onSaved={refreshGroups} />}
    </>
  );
}
