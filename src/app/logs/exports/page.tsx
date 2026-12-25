"use client";

import { useState } from "react";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { groupCrumbs } from "@/components/logs";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { groupHref, type ExportTask } from "@/lib/logs";

const status = (s: string) =>
  s === "COMPLETED" ? (
    <StatusIndicator type="success">Completed</StatusIndicator>
  ) : s === "RUNNING" || s === "PENDING" ? (
    <StatusIndicator type="in-progress">{s === "RUNNING" ? "Running" : "Pending"}</StatusIndicator>
  ) : s === "CANCELLED" ? (
    <StatusIndicator type="stopped">Cancelled</StatusIndicator>
  ) : (
    <StatusIndicator type="error">{s === "FAILED" ? "Failed" : s}</StatusIndicator>
  );

export default function ExportsPage() {
  useBreadcrumbs([...groupCrumbs(), { text: "Exports to Amazon S3", href: "/logs/exports" }]);
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ tasks: ExportTask[] }>("/api/logs/exports");
  const [selected, setSelected] = useState<ExportTask[]>([]);
  const [cancelling, setCancelling] = useState(false);
  const active = selected[0] && (selected[0].status === "PENDING" || selected[0].status === "RUNNING");
  return (
    <>
      <Table
        variant="full-page"
        loading={isLoading}
        items={data?.tasks ?? []}
        trackBy="id"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.tasks.length})` : undefined}
            description="Export tasks copy log events to S3. Start one from a log group's Actions menu."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!active} onClick={() => setCancelling(true)}>
                  Cancel export
                </Button>
              </SpaceBetween>
            }
          >
            Exports to Amazon S3
          </Header>
        }
        columnDefinitions={[
          { id: "id", header: "Task ID", cell: (e) => e.id },
          { id: "group", header: "Log group", cell: (e) => <ConsoleLink href={groupHref(e.group)}>{e.group}</ConsoleLink> },
          { id: "status", header: "Status", cell: (e) => status(e.status) },
          { id: "destination", header: "Destination", cell: (e) => `s3://${e.bucket}${e.prefix ? `/${e.prefix}` : ""}` },
          { id: "range", header: "Time range", cell: (e) => `${formatDate(e.from)} - ${formatDate(e.to)}` },
          { id: "created", header: "Creation time", cell: (e) => formatDate(e.createdAt) },
          { id: "message", header: "Message", cell: (e) => e.message ?? "-" },
        ]}
        empty={<Box textAlign="center" color="inherit"><b>No exports</b></Box>}
      />
      <ConfirmModal
        visible={cancelling}
        title="Cancel export task"
        confirmLabel="Cancel export"
        onDismiss={() => setCancelling(false)}
        onConfirm={async () => {
          const done = await run(() => api(`/api/logs/exports?id=${encodeURIComponent(selected[0].id)}`, { method: "DELETE" }), "The export task was cancelled.");
          if (done.ok) {
            setCancelling(false);
            await mutate();
          }
        }}
      >
        <Box>Files already written to S3 stay there.</Box>
      </ConfirmModal>
    </>
  );
}
