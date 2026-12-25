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
import { apigwCrumbs, refreshApis } from "@/components/apigw";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { apiHref, type ApiSummary } from "@/lib/apigw";
import { formatDate } from "@/lib/format";

export default function ApisPage() {
  useBreadcrumbs(apigwCrumbs());
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ apis: ApiSummary[] }>("/api/apigateway/apis");
  const [deleting, setDeleting] = useState(false);
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(data?.apis ?? [], {
    filtering: {
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No APIs</b>
            <Box color="inherit">An HTTP API sends requests to Lambda functions or other HTTP endpoints.</Box>
            <Button onClick={() => router.push("/apigateway/create")}>Create API</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: <Box textAlign="center"><b>No APIs match</b></Box>,
    },
    pagination: { pageSize: 50 },
    selection: { trackBy: "id", keepSelection: true },
  });
  const selected = collectionProps.selectedItems?.[0];
  return (
    <>
      <Table
        {...collectionProps}
        selectionType="single"
        trackBy="id"
        variant="full-page"
        loading={isLoading}
        loadingText="Loading APIs"
        items={items}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.apis.length})` : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!selected} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push("/apigateway/create")}>
                  Create API
                </Button>
              </SpaceBetween>
            }
          >
            APIs
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Find APIs" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", cell: (a) => <ConsoleLink href={apiHref(a.id)}>{a.name}</ConsoleLink> },
          { id: "description", header: "Description", cell: (a) => a.description || "-" },
          { id: "id", header: "ID", cell: (a) => a.id },
          { id: "protocol", header: "Protocol", cell: (a) => a.protocol },
          { id: "endpoint", header: "API endpoint type", cell: () => "Regional" },
          { id: "created", header: "Created", cell: (a) => formatDate(a.createdAt) },
        ]}
      />
      {deleting && selected && (
        <ConfirmModal
          visible
          title={`Delete ${selected.name}`}
          confirmLabel="Delete"
          confirmPhrase="confirm"
          onDismiss={() => setDeleting(false)}
          onConfirm={async () => {
            const x = await run(() => api(`/api/apigateway/api?id=${encodeURIComponent(selected.id)}`, { method: "DELETE" }), `Successfully deleted API ${selected.name}.`);
            if (x.ok) {
              setDeleting(false);
              actions.setSelectedItems([]);
              await refreshApis();
            }
          }}
        >
          The API, its routes, integrations and stages are deleted, and its URL stops working.
        </ConfirmModal>
      )}
    </>
  );
}
