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
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { copyable, r53Crumbs, refreshRoute53, zoneHref } from "@/components/route53";
import { api } from "@/lib/api";
import { stripTrailingDot, type HostedZoneSummary } from "@/lib/route53";

export default function HostedZonesPage() {
  useBreadcrumbs(r53Crumbs("zones"));
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ zones: HostedZoneSummary[] }>("/api/route53/hosted-zones");
  const [deleting, setDeleting] = useState<HostedZoneSummary | null>(null);

  const zones = data?.zones ?? [];
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(zones, {
    filtering: {
      filteringFunction: (z, text) => {
        const q = text.toLowerCase();
        return [z.name, z.id, z.comment ?? "", z.privateZone ? "private" : "public"].some((v) =>
          v.toLowerCase().includes(q),
        );
      },
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No hosted zones</b>
            <Box color="inherit">Create a public or private hosted zone to manage DNS records for your domains.</Box>
            <Button onClick={() => router.push("/route53/hosted-zones/create")}>Create hosted zone</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: (
        <Box textAlign="center">
          <b>No matching hosted zones</b>
        </Box>
      ),
    },
    pagination: { pageSize: 25 },
    selection: { trackBy: "id" },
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
        trackBy="id"
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${zones.length})` : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!selected} onClick={() => selected && setDeleting(selected)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push("/route53/hosted-zones/create")}>
                  Create hosted zone
                </Button>
              </SpaceBetween>
            }
          >
            Hosted zones
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Find hosted zones" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          {
            id: "name",
            header: "Hosted zone name",
            cell: (z) => <ConsoleLink href={zoneHref(z.id)}>{stripTrailingDot(z.name)}</ConsoleLink>,
          },
          { id: "type", header: "Type", cell: (z) => (z.privateZone ? "Private" : "Public") },
          { id: "count", header: "Record count", cell: (z) => String(z.recordCount) },
          { id: "comment", header: "Description", cell: (z) => z.comment || "-" },
          { id: "id", header: "Hosted zone ID", cell: (z) => copyable(z.id) },
        ]}
      />

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete hosted zone ${stripTrailingDot(deleting.name)}`}
          confirmLabel="Delete"
          confirmPhrase={stripTrailingDot(deleting.name)}
          onDismiss={() => setDeleting(null)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/route53/hosted-zone?id=${encodeURIComponent(deleting.id)}&force=true`, { method: "DELETE" }),
              `Hosted zone ${stripTrailingDot(deleting.name)} deleted.`,
            );
            if (res.ok) {
              setDeleting(null);
              actions.setSelectedItems([]);
              await refreshRoute53();
            }
          }}
        >
          <Box>
            Delete hosted zone <b>{stripTrailingDot(deleting.name)}</b> ({deleting.id}) and all of its non-default DNS records?
          </Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
