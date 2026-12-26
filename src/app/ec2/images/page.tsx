"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import { ConsoleLink } from "@/components/ConsoleLink";
import { ec2Crumbs, imageHref, TagsModal, useAccount } from "@/components/ec2";
import { DeregisterModal } from "@/components/ec2-images";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { formatDate } from "@/lib/format";
import { nameOf, type Image } from "@/lib/ec2";

const OWNERS = [
  { value: "self", label: "Owned by me" },
  { value: "public", label: "Public images" },
];

export default function ImagesPage() {
  useBreadcrumbs(ec2Crumbs("images"));
  const router = useRouter();
  const [owner, setOwner] = useState("self");
  const [action, setAction] = useState<"deregister" | "tags" | null>(null);
  const { data, isLoading, mutate } = useApi<{ images: Image[] }>(`/api/ec2/images?owner=${owner}`, {
    refreshInterval: (d) => (d?.images.some((i) => i.state === "pending") ? 2000 : 0),
  });
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(data?.images ?? [], {
    filtering: {
      filteringFunction: (i, text) => [i.name, i.id, i.description, i.ownerId, i.architecture, ...i.tags.flatMap((t) => [t.key, t.value])].some((v) => v.toLowerCase().includes(text.toLowerCase())),
      empty: (
        <Box textAlign="center" color="inherit">
          <b>No AMIs</b>
          <Box color="inherit">{owner === "self" ? "You don't own any AMIs in this Region. Create one from an instance." : "No public images."}</Box>
        </Box>
      ),
      noMatch: <Box textAlign="center" color="inherit"><b>No matches</b></Box>,
    },
    pagination: { pageSize: 25 },
    sorting: {},
    selection: { trackBy: "id", keepSelection: false },
  });
  const selected = collectionProps.selectedItems?.[0];
  const account = useAccount();
  const notMine = !selected || selected.ownerId !== account;
  return (
    <>
      <Table
        {...collectionProps}
        variant="full-page"
        loading={isLoading}
        loadingText="Loading AMIs"
        items={items}
        selectionType="single"
        trackBy="id"
        ariaLabels={{ itemSelectionLabel: (_, i) => i.name, selectionGroupLabel: "AMIs" }}
        resizableColumns
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.images.length})` : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button variant="primary" disabled={!selected || selected.state !== "available"} onClick={() => router.push(`/ec2/instances/launch?ami=${selected!.id}`)}>
                  Launch instance from AMI
                </Button>
                <ButtonDropdown
                  disabled={!selected}
                  items={[
                    { id: "deregister", text: "Deregister AMI", disabled: notMine },
                    { id: "tags", text: "Manage tags", disabled: notMine },
                  ]}
                  onItemClick={({ detail }) => setAction(detail.id as "deregister" | "tags")}
                >
                  Actions
                </ButtonDropdown>
              </SpaceBetween>
            }
          >
            Amazon Machine Images (AMIs)
          </Header>
        }
        filter={
          <SpaceBetween direction="horizontal" size="xs">
            <Select
              selectedOption={OWNERS.find((o) => o.value === owner)!}
              options={OWNERS}
              onChange={({ detail }) => {
                setOwner(detail.selectedOption.value!);
                actions.setSelectedItems([]);
              }}
              ariaLabel="Images to show"
            />
            <TextFilter {...filterProps} filteringPlaceholder="Find AMI by attribute or tag" countText={`${filteredItemsCount} matches`} />
          </SpaceBetween>
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "tagName", header: "Name", cell: (i) => nameOf(i.tags) || "-" },
          { id: "name", header: "AMI name", sortingField: "name", cell: (i) => i.name },
          { id: "id", header: "AMI ID", sortingField: "id", cell: (i) => <ConsoleLink href={imageHref(i.id)}>{i.id}</ConsoleLink> },
          { id: "source", header: "Source", cell: (i) => i.location ?? `${i.ownerId}/${i.name}` },
          { id: "owner", header: "Owner", cell: (i) => i.ownerId },
          { id: "visibility", header: "Visibility", cell: (i) => (i.public ? "Public" : "Private") },
          { id: "state", header: "Status", cell: (i) => <StatusIndicator type={i.state === "available" ? "success" : i.state === "pending" ? "pending" : "error"}>{i.state === "available" ? "Available" : i.state}</StatusIndicator> },
          { id: "created", header: "Creation date", sortingField: "createdAt", cell: (i) => formatDate(i.createdAt) },
          { id: "platform", header: "Platform", cell: (i) => i.platformDetails },
          { id: "arch", header: "Architecture", cell: (i) => i.architecture },
          { id: "root", header: "Root device type", cell: (i) => i.rootDeviceType },
          { id: "virtualization", header: "Virtualization", cell: (i) => i.virtualization },
        ]}
      />
      {action === "deregister" && selected && (
        <DeregisterModal
          image={selected}
          onDismiss={() => setAction(null)}
          onDone={() => {
            setAction(null);
            actions.setSelectedItems([]);
          }}
        />
      )}
      {action === "tags" && selected && <TagsModal resourceId={selected.id} tags={selected.tags} title="Manage tags" onDismiss={() => setAction(null)} onSaved={() => invalidate("/api/ec2/images")} />}
    </>
  );
}
