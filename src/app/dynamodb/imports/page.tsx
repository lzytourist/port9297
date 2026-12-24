"use client";

import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import { ConsoleLink } from "@/components/ConsoleLink";
import { tableHref } from "@/components/dynamodb";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { formatDate } from "@/lib/format";
import type { ImportSummary } from "@/lib/dynamodb";

const status = (s: string) =>
  s === "COMPLETED" ? <StatusIndicator type="success">Completed</StatusIndicator> : s === "IN_PROGRESS" ? <StatusIndicator type="in-progress">In progress</StatusIndicator> : <StatusIndicator type="error">{s === "FAILED" ? "Failed" : s}</StatusIndicator>;

export default function ImportsPage() {
  useBreadcrumbs([
    { text: "DynamoDB", href: "/dynamodb" },
    { text: "Imports from S3", href: "/dynamodb/imports" },
  ]);
  const router = useRouter();
  const { data, isLoading, mutate } = useApi<{ imports: ImportSummary[] }>("/api/dynamodb/imports");
  return (
    <Table
      variant="full-page"
      loading={isLoading}
      items={data?.imports ?? []}
      header={
        <Header
          variant="awsui-h1-sticky"
          counter={data ? `(${data.imports.length})` : undefined}
          description="Import data from S3 into a new table."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
              <Button variant="primary" onClick={() => router.push("/dynamodb/imports/create")}>
                Import from S3
              </Button>
            </SpaceBetween>
          }
        >
          Imports from S3
        </Header>
      }
      columnDefinitions={[
        { id: "arn", header: "Import ARN", cell: (i) => i.arn.split("/").pop() },
        { id: "status", header: "Status", cell: (i) => status(i.status) },
        { id: "table", header: "Destination table", cell: (i) => (i.table ? <ConsoleLink href={tableHref(i.table)}>{i.table}</ConsoleLink> : "-") },
        { id: "source", header: "Source S3 URL", cell: (i) => i.source ?? "-" },
        { id: "format", header: "Import file format", cell: (i) => (i.format === "ION" ? "Amazon Ion" : i.format === "CSV" ? "CSV" : "DynamoDB JSON") },
        { id: "started", header: "Start time", cell: (i) => formatDate(i.startedAt) },
        { id: "count", header: "Imported items", cell: (i) => i.importedCount ?? "-" },
        { id: "errors", header: "Errors", cell: (i) => i.errorCount ?? "-" },
      ]}
      empty={
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No imports</b>
            <Button onClick={() => router.push("/dynamodb/imports/create")}>Import from S3</Button>
          </SpaceBetween>
        </Box>
      }
    />
  );
}
