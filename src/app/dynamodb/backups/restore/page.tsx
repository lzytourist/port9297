"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import { RestorePage } from "@/components/dynamodb-restore";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { sizeLabel, type BackupSummary } from "@/lib/dynamodb";

export default function RestoreBackupPage() {
  return (
    <Suspense>
      <RestoreBackup />
    </Suspense>
  );
}

function RestoreBackup() {
  const arn = useSearchParams().get("arn") ?? "";
  useBreadcrumbs([
    { text: "DynamoDB", href: "/dynamodb" },
    { text: "Backups", href: "/dynamodb/backups" },
    { text: "Restore backup", href: "#" },
  ]);
  const { data } = useApi<{ backups: BackupSummary[] }>("/api/dynamodb/backups");
  const backup = data?.backups.find((b) => b.arn === arn);
  return (
    <RestorePage
      title="Restore backup"
      back="/dynamodb/backups"
      sourceError={data && !backup ? "The backup doesn't exist." : null}
      submit={(restore) => api("/api/dynamodb/backups", { method: "POST", body: JSON.stringify({ action: "restore", backupArn: arn, restore }) })}
    >
      <Container header={<Header variant="h2">Backup details</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="Backup name">{backup?.name ?? "-"}</Field>
          <Field label="Source table">{backup?.table ?? "-"}</Field>
          <Field label="Size">{sizeLabel(backup?.sizeBytes)}</Field>
          <Field label="Creation time">{formatDate(backup?.createdAt)}</Field>
        </ColumnLayout>
      </Container>
    </RestorePage>
  );
}
