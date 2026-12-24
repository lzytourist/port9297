"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import { BACKUP_COLUMNS, DeleteBackupModal } from "@/components/dynamodb-settings";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import type { BackupSummary } from "@/lib/dynamodb";

export default function BackupsPage() {
  useBreadcrumbs([
    { text: "DynamoDB", href: "/dynamodb" },
    { text: "Backups", href: "/dynamodb/backups" },
  ]);
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ backups: BackupSummary[] }>("/api/dynamodb/backups");
  const [selected, setSelected] = useState<BackupSummary[]>([]);
  const [deleting, setDeleting] = useState(false);
  return (
    <>
      <Table
        variant="full-page"
        loading={isLoading}
        items={data?.backups ?? []}
        trackBy="arn"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.backups.length})` : undefined}
            description="On-demand backups of your tables. Restoring a backup creates a new table."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!selected.length} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button disabled={selected[0]?.status !== "AVAILABLE"} onClick={() => router.push(`/dynamodb/backups/restore?arn=${encodeURIComponent(selected[0].arn)}`)}>
                  Restore
                </Button>
                <Button variant="primary" onClick={() => router.push("/dynamodb/backups/create")}>
                  Create backup
                </Button>
              </SpaceBetween>
            }
          >
            Backups
          </Header>
        }
        columnDefinitions={BACKUP_COLUMNS}
        empty={
          <Box textAlign="center" color="inherit">
            <SpaceBetween size="xs">
              <b>No backups</b>
              <Button onClick={() => router.push("/dynamodb/backups/create")}>Create backup</Button>
            </SpaceBetween>
          </Box>
        }
      />
      <DeleteBackupModal
        backup={deleting ? selected[0] : undefined}
        run={run}
        onDismiss={() => setDeleting(false)}
        onDeleted={async () => {
          setDeleting(false);
          setSelected([]);
          await mutate();
        }}
      />
    </>
  );
}
