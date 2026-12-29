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
import { acmCrumbs, AcmStatusBadge, certHref, refreshAcm } from "@/components/acm";
import { api } from "@/lib/api";
import type { CertificateSummaryItem } from "@/lib/acm";
import { formatDate } from "@/lib/format";

export default function AcmCertificatesPage() {
  useBreadcrumbs(acmCrumbs({ text: "Certificates", href: "/acm" }));
  const router = useRouter();
  const run = useAction();
  const { data: certs = [], isLoading, mutate } = useApi<CertificateSummaryItem[]>("/api/acm/certificates");
  const [selected, setSelected] = useState<CertificateSummaryItem[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(certs, {
    filtering: {
      filteringFunction: (item, q) => {
        const s = q.toLowerCase();
        return (
          item.domainName.toLowerCase().includes(s) ||
          item.id.toLowerCase().includes(s) ||
          item.status.toLowerCase().includes(s) ||
          item.type.toLowerCase().includes(s)
        );
      },
    },
    pagination: { pageSize: 20 },
    sorting: { defaultState: { sortingColumn: { sortingField: "domainName" } } },
  });

  const active = selected[0];

  return (
    <SpaceBetween size="l">
      <Table
        {...collectionProps}
        loading={isLoading}
        loadingText="Loading certificates"
        items={items}
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        trackBy="arn"
        header={
          <Header
            variant="h1"
            counter={`(${certs.length})`}
            description="Request DNS-validated public TLS certificates (with 1-click Route 53 validation) or import PEM certificates for CloudFront."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
                <Button disabled={!active} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
                <Button onClick={() => router.push("/acm/import")}>Import certificate</Button>
                <Button variant="primary" onClick={() => router.push("/acm/request")}>
                  Request certificate
                </Button>
              </SpaceBetween>
            }
          >
            Certificates
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find certificates by domain, ID, or status"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          {
            id: "id",
            header: "Certificate ID",
            cell: (c) => <ConsoleLink href={certHref(c.arn)}>{c.id}</ConsoleLink>,
            sortingField: "id",
          },
          {
            id: "domainName",
            header: "Domain name",
            cell: (c) => c.domainName,
            sortingField: "domainName",
          },
          {
            id: "sans",
            header: "Additional names",
            cell: (c) => {
              const extras = c.subjectAlternativeNames.filter((s) => s !== c.domainName);
              return extras.length ? extras.join(", ") : "-";
            },
          },
          {
            id: "status",
            header: "Status",
            cell: (c) => <AcmStatusBadge status={c.status} />,
            sortingField: "status",
          },
          {
            id: "type",
            header: "Type",
            cell: (c) => (c.type === "IMPORTED" ? "Imported" : "Amazon issued"),
            sortingField: "type",
          },
          {
            id: "keyAlgorithm",
            header: "Key algorithm",
            cell: (c) => c.keyAlgorithm,
          },
          {
            id: "inUse",
            header: "In use?",
            cell: (c) => (c.inUse ? `Yes (${c.inUseByCount})` : "No"),
          },
          {
            id: "notAfter",
            header: "Not after",
            cell: (c) => (c.notAfter ? formatDate(c.notAfter) : "-"),
          },
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            <SpaceBetween size="xs">
              <b>No certificates</b>
              <Box variant="p" color="text-body-secondary">
                Request a public DNS-validated certificate or import a PEM certificate to attach to CloudFront distributions.
              </Box>
              <SpaceBetween direction="horizontal" size="xs">
                <Button onClick={() => router.push("/acm/import")}>Import certificate</Button>
                <Button variant="primary" onClick={() => router.push("/acm/request")}>
                  Request certificate
                </Button>
              </SpaceBetween>
            </SpaceBetween>
          </Box>
        }
      />

      <ConfirmModal
        visible={confirmDelete && Boolean(active)}
        title={`Delete certificate ${active?.domainName ?? ""}?`}
        confirmLabel="Delete"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={async () => {
          if (!active) return;
          const res = await run(
            () =>
              api("/api/acm/certificate", {
                method: "DELETE",
                body: JSON.stringify({ arn: active.arn }),
              }),
            `Deleted certificate ${active.domainName || active.id}.`,
          );
          if (res.ok) {
            setSelected([]);
            setConfirmDelete(false);
            refreshAcm();
            void mutate();
          }
        }}
      >
        This permanently deletes certificate <b>{active?.id}</b> ({active?.domainName}).
      </ConfirmModal>
    </SpaceBetween>
  );
}
