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
import { cfCrumbs, CfStatusBadge, distHref, EdgeTestModal, refreshCloudFront } from "@/components/cloudfront";
import { api } from "@/lib/api";
import type { DistributionSummaryItem } from "@/lib/cloudfront";
import { formatDate } from "@/lib/format";

export default function DistributionsListPage() {
  useBreadcrumbs(cfCrumbs({ text: "Distributions", href: "/cloudfront/distributions" }));
  const router = useRouter();
  const run = useAction();
  const [busy, setBusy] = useState(false);

  const { data: dists = [], isLoading, mutate } = useApi<DistributionSummaryItem[]>("/api/cloudfront/distributions");
  const [selected, setSelected] = useState<DistributionSummaryItem[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [testing, setTesting] = useState(false);

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(dists, {
    filtering: {
      filteringFunction: (item, q) => {
        const s = q.toLowerCase();
        return (
          item.id.toLowerCase().includes(s) ||
          item.domainName.toLowerCase().includes(s) ||
          item.comment.toLowerCase().includes(s) ||
          item.primaryOriginDomain.toLowerCase().includes(s) ||
          item.aliases.some((a) => a.toLowerCase().includes(s))
        );
      },
    },
    pagination: { pageSize: 20 },
    sorting: { defaultState: { sortingColumn: { sortingField: "id" } } },
  });

  const active = selected[0];

  const toggleEnabled = async () => {
    if (!active) return;
    setBusy(true);
    const res = await run(
      () =>
        api("/api/cloudfront/distribution", {
          method: "PATCH",
          body: JSON.stringify({ id: active.id, kind: "toggle-enabled", enabled: !active.enabled }),
        }),
      active.enabled ? `Disabled ${active.id}.` : `Enabled ${active.id}.`,
    );
    setBusy(false);
    if (res.ok) {
      refreshCloudFront();
      void mutate();
    }
  };

  return (
    <SpaceBetween size="l">
      <Table
        {...collectionProps}
        loading={isLoading}
        loadingText="Loading distributions"
        items={items}
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        trackBy="id"
        header={
          <Header
            variant="h1"
            counter={`(${dists.length})`}
            description="Each distribution starts a local CloudFront HTTP edge server (127.0.0.1:<port>) that serves S3, ALB, or custom origins."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
                <Button disabled={!active} onClick={() => setTesting(true)}>
                  Test edge
                </Button>
                <Button disabled={!active} loading={busy} onClick={() => void toggleEnabled()}>
                  {active?.enabled ? "Disable" : "Enable"}
                </Button>
                <Button disabled={!active} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push("/cloudfront/distributions/create")}>
                  Create distribution
                </Button>
              </SpaceBetween>
            }
          >
            Distributions
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find distributions by ID, domain, origin, or alias"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          {
            id: "id",
            header: "ID",
            cell: (d) => <ConsoleLink href={distHref(d.id)}>{d.id}</ConsoleLink>,
            sortingField: "id",
          },
          {
            id: "description",
            header: "Description",
            cell: (d) => d.comment || "-",
          },
          {
            id: "domainName",
            header: "Local edge endpoint",
            cell: (d) => <Box variant="code">{d.domainName}</Box>,
          },
          {
            id: "aliases",
            header: "Alternate domain names",
            cell: (d) => (d.aliases.length ? d.aliases.join(", ") : "-"),
          },
          {
            id: "origin",
            header: "Origins",
            cell: (d) => (d.originsCount > 1 ? `${d.primaryOriginDomain} (+${d.originsCount - 1})` : d.primaryOriginDomain || "-"),
          },
          {
            id: "status",
            header: "Status",
            cell: (d) => <CfStatusBadge status={d.status} enabled={d.enabled} />,
            sortingField: "status",
          },
          {
            id: "lastModified",
            header: "Last modified",
            cell: (d) => (d.lastModifiedTime ? formatDate(d.lastModifiedTime) : "-"),
          },
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            <SpaceBetween size="xs">
              <b>No distributions</b>
              <Box variant="p" color="text-body-secondary">
                Create a CloudFront distribution to serve S3 buckets, ALBs, or custom HTTP origins locally.
              </Box>
              <Button variant="primary" onClick={() => router.push("/cloudfront/distributions/create")}>
                Create distribution
              </Button>
            </SpaceBetween>
          </Box>
        }
      />

      {active && (
        <EdgeTestModal
          visible={testing}
          distributionId={active.id}
          domainName={active.domainName}
          defaultHost={active.aliases[0]}
          onDismiss={() => setTesting(false)}
        />
      )}

      <ConfirmModal
        visible={confirmDelete && Boolean(active)}
        title={`Delete distribution ${active?.id ?? ""}?`}
        confirmLabel="Disable & Delete"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={async () => {
          if (!active) return;
          const res = await run(
            () =>
              api("/api/cloudfront/distribution", {
                method: "DELETE",
                body: JSON.stringify({ id: active.id, forceDisable: true }),
              }),
            `Deleted distribution ${active.id}.`,
          );
          if (res.ok) {
            setSelected([]);
            setConfirmDelete(false);
            refreshCloudFront();
            void mutate();
          }
        }}
      >
        This automatically disables (if enabled) and permanently deletes distribution <b>{active?.id}</b>.
      </ConfirmModal>
    </SpaceBetween>
  );
}
