"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import Modal from "@cloudscape-design/components/modal";
import Pagination from "@cloudscape-design/components/pagination";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import {
  athenaCrumbs,
  athenaEditorHref,
  AthenaStateBadge,
  copyable,
  formatBytesCompact,
} from "@/components/athena-glue";
import {
  s3ObjectHrefFromUri,
  type AthenaQueryExecutionItem,
  type AthenaWorkGroupItem,
} from "@/lib/athena-glue";
import { formatDate } from "@/lib/format";

export default function AthenaRecentQueriesPage() {
  useBreadcrumbs(athenaCrumbs({ text: "Recent queries", href: "/athena/queries" }));
  const router = useRouter();

  const [workGroup, setWorkGroup] = useState("primary");
  const { data: workGroups = [] } = useApi<AthenaWorkGroupItem[]>("/api/athena/workgroups");
  const { data: queries = [], isLoading, mutate } = useApi<AthenaQueryExecutionItem[]>(
    `/api/athena/queries?workGroup=${encodeURIComponent(workGroup)}`,
  );

  const [selected, setSelected] = useState<AthenaQueryExecutionItem[]>([]);
  const [inspectItem, setInspectItem] = useState<AthenaQueryExecutionItem | null>(null);

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(queries, {
    filtering: {
      filteringFunction: (q, term) =>
        q.query.toLowerCase().includes(term.toLowerCase()) ||
        q.id.toLowerCase().includes(term.toLowerCase()) ||
        (q.database ?? "").toLowerCase().includes(term.toLowerCase()),
    },
    pagination: { pageSize: 20 },
  });

  const active = selected[0];
  const wgOptions = (workGroups.length ? workGroups : [{ name: "primary" }]).map((w) => ({
    value: w.name,
    label: `Workgroup: ${w.name}`,
  }));

  return (
    <SpaceBetween size="l">
      <Table
        {...collectionProps}
        loading={isLoading}
        items={items}
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        trackBy="id"
        header={
          <Header
            variant="h1"
            counter={`(${queries.length})`}
            description="History of SQL queries executed in the selected Athena workgroup."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Select
                  selectedOption={wgOptions.find((o) => o.value === workGroup) ?? { value: workGroup, label: `Workgroup: ${workGroup}` }}
                  options={wgOptions}
                  onChange={({ detail }) => {
                    if (detail.selectedOption.value) {
                      setWorkGroup(detail.selectedOption.value);
                      setSelected([]);
                    }
                  }}
                />
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
                <Button disabled={!active} onClick={() => { if (active) setInspectItem(active); }}>
                  Inspect SQL
                </Button>
                <Button
                  variant="primary"
                  disabled={!active}
                  onClick={() => {
                    if (active) {
                      router.push(
                        athenaEditorHref({
                          database: active.database,
                          query: active.query,
                          workGroup: active.workGroup,
                        }),
                      );
                    }
                  }}
                >
                  Open in Query editor
                </Button>
              </SpaceBetween>
            }
          >
            Recent queries
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find queries by SQL, ID, or database"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        empty={
          <Box textAlign="center" color="inherit" padding="l">
            <b>No recent queries in {workGroup}</b>
            <Box variant="p" color="text-body-secondary">
              Execute a SQL query in the Query editor to see execution history here.
            </Box>
            <Button onClick={() => router.push("/athena")}>Open Query editor</Button>
          </Box>
        }
        columnDefinitions={[
          {
            id: "id",
            header: "Query ID",
            cell: (q) => copyable(q.id, "Query ID"),
          },
          {
            id: "state",
            header: "State",
            cell: (q) => <AthenaStateBadge state={q.state} />,
          },
          {
            id: "database",
            header: "Database",
            cell: (q) => q.database || "-",
          },
          {
            id: "query",
            header: "Query",
            cell: (q) => (
              <Box variant="code" fontSize="body-s">
                {q.query.length > 90 ? `${q.query.slice(0, 90)}…` : q.query}
              </Box>
            ),
          },
          {
            id: "scanned",
            header: "Data scanned",
            cell: (q) => formatBytesCompact(q.dataScannedBytes),
          },
          {
            id: "time",
            header: "Run time",
            cell: (q) => `${q.totalExecutionTimeMs} ms`,
          },
          {
            id: "submitted",
            header: "Submitted",
            cell: (q) => (q.submittedAt ? formatDate(q.submittedAt) : "-"),
          },
        ]}
      />

      {inspectItem && (
        <Modal
          visible
          size="large"
          onDismiss={() => setInspectItem(null)}
          header={`Query execution: ${inspectItem.id}`}
          footer={
            <Box float="right">
              <SpaceBetween direction="horizontal" size="xs">
                <Button onClick={() => setInspectItem(null)}>Close</Button>
                <Button
                  variant="primary"
                  onClick={() =>
                    router.push(
                      athenaEditorHref({
                        database: inspectItem.database,
                        query: inspectItem.query,
                        workGroup: inspectItem.workGroup,
                      }),
                    )
                  }
                >
                  Open in Query editor
                </Button>
              </SpaceBetween>
            </Box>
          }
        >
          <SpaceBetween size="m">
            <AthenaStateBadge state={inspectItem.state} />
            {inspectItem.stateChangeReason && (
              <Box color="text-status-error">{inspectItem.stateChangeReason}</Box>
            )}
            <Box variant="code">
              <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 12 }}>{inspectItem.query}</pre>
            </Box>
            {inspectItem.outputLocation && (
              <Box variant="small">
                Output location:{" "}
                {s3ObjectHrefFromUri(inspectItem.outputLocation) ? (
                  <ConsoleLink href={s3ObjectHrefFromUri(inspectItem.outputLocation)!}>
                    {inspectItem.outputLocation}
                  </ConsoleLink>
                ) : (
                  inspectItem.outputLocation
                )}
              </Box>
            )}
          </SpaceBetween>
        </Modal>
      )}
    </SpaceBetween>
  );
}
