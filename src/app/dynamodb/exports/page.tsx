"use client";

import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import { EXPORT_COLUMNS } from "@/components/dynamodb-settings";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import type { ExportSummary } from "@/lib/dynamodb";

export default function ExportsPage() {
  useBreadcrumbs([
    { text: "DynamoDB", href: "/dynamodb" },
    { text: "Exports to S3", href: "/dynamodb/exports" },
  ]);
  const router = useRouter();
  const { data, isLoading, mutate } = useApi<{ exports: ExportSummary[] }>("/api/dynamodb/exports");
  return (
    <Table
      variant="full-page"
      loading={isLoading}
      items={data?.exports ?? []}
      header={
        <Header
          variant="awsui-h1-sticky"
          counter={data ? `(${data.exports.length})` : undefined}
          description="Export table data to an S3 bucket, from any point in the point-in-time recovery window."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
              <Button variant="primary" onClick={() => router.push("/dynamodb/exports/create")}>
                Export to S3
              </Button>
            </SpaceBetween>
          }
        >
          Exports to S3
        </Header>
      }
      columnDefinitions={EXPORT_COLUMNS}
      empty={
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No exports</b>
            <Button onClick={() => router.push("/dynamodb/exports/create")}>Export to S3</Button>
          </SpaceBetween>
        </Box>
      }
    />
  );
}
