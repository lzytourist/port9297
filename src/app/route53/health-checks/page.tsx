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
import {
  copyable,
  healthCheckHref,
  HealthStatusIndicator,
  r53Crumbs,
  refreshRoute53,
} from "@/components/route53";
import { api } from "@/lib/api";
import type { HealthCheckSummary } from "@/lib/route53";

export default function Route53HealthChecksPage() {
  useBreadcrumbs(r53Crumbs("health-checks"));
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ healthChecks: HealthCheckSummary[] }>("/api/route53/health-checks");
  const [deleting, setDeleting] = useState<HealthCheckSummary | null>(null);

  const checks = data?.healthChecks ?? [];
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(checks, {
    filtering: {
      filteringFunction: (h, text) => {
        const q = text.toLowerCase();
        return [h.name, h.id, h.type, h.ipAddress ?? "", h.fqdn ?? "", h.resourcePath ?? "", h.overallStatus].some((v) =>
          v.toLowerCase().includes(q),
        );
      },
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No health checks</b>
            <Box color="inherit">Monitor HTTP, HTTPS, or TCP endpoints and attach health checks to DNS failover records.</Box>
            <Button onClick={() => router.push("/route53/health-checks/create")}>Create health check</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: (
        <Box textAlign="center">
          <b>No matching health checks</b>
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
            counter={data ? `(${checks.length})` : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!selected} onClick={() => selected && setDeleting(selected)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push("/route53/health-checks/create")}>
                  Create health check
                </Button>
              </SpaceBetween>
            }
          >
            Health checks
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Find health checks" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", cell: (h) => <ConsoleLink href={healthCheckHref(h.id)}>{h.name}</ConsoleLink> },
          {
            id: "status",
            header: "Status",
            cell: (h) => (
              <SpaceBetween direction="horizontal" size="xs">
                <HealthStatusIndicator status={h.overallStatus} />
                {h.totalCheckers > 0 && (
                  <Box variant="small" color="text-body-secondary">
                    ({h.healthyCheckers}/{h.totalCheckers})
                  </Box>
                )}
              </SpaceBetween>
            ),
          },
          { id: "id", header: "Health check ID", cell: (h) => copyable(h.id) },
          { id: "type", header: "Protocol", cell: (h) => h.type },
          { id: "host", header: "IP / Domain", cell: (h) => h.ipAddress || h.fqdn || "-" },
          { id: "portPath", header: "Port & path", cell: (h) => `${h.port}${h.resourcePath || ""}` },
          { id: "interval", header: "Interval", cell: (h) => `${h.requestInterval}s` },
        ]}
      />

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete health check ${deleting.name}`}
          confirmLabel="Delete"
          onDismiss={() => setDeleting(null)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/route53/health-check?id=${encodeURIComponent(deleting.id)}`, { method: "DELETE" }),
              `Health check ${deleting.name} deleted.`,
            );
            if (res.ok) {
              setDeleting(null);
              actions.setSelectedItems([]);
              await refreshRoute53();
            }
          }}
        >
          <Box>
            Permanently delete health check <b>{deleting.name}</b> ({deleting.id})?
          </Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
