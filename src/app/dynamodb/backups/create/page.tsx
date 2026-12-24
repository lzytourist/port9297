"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { refreshTable, tableHref } from "@/components/dynamodb";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { backupNameError, type TableSummary } from "@/lib/dynamodb";

export default function CreateBackupPage() {
  return (
    <Suspense>
      <CreateBackup />
    </Suspense>
  );
}

function CreateBackup() {
  const preset = useSearchParams().get("table");
  useBreadcrumbs([
    { text: "DynamoDB", href: "/dynamodb" },
    { text: "Backups", href: "/dynamodb/backups" },
    { text: "Create backup", href: "#" },
  ]);
  const router = useRouter();
  const run = useAction();
  const { data } = useApi<{ tables: TableSummary[] }>(preset ? null : "/api/dynamodb/tables");
  const [table, setTable] = useState(preset ?? "");
  const [name, setName] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const back = preset ? tableHref(preset, "backups") : "/dynamodb/backups";
  const problem = !table ? "Choose a source table." : backupNameError(name);
  return (
    <ContentLayout header={<Header variant="h1" description="Back up a table to keep a full copy of its data, as it is now.">Create on-demand backup</Header>}>
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(back)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                setBusy(true);
                const done = await run(
                  () => api("/api/dynamodb/backups", { method: "POST", body: JSON.stringify({ action: "create", table, name }) }),
                  `The backup "${name}" is being created.`,
                  { successPath: back.split("?")[0], inlineError: true },
                );
                setBusy(false);
                if (done.ok) {
                  await Promise.all([invalidate("/api/dynamodb/backups"), refreshTable(table)]);
                  router.push(back);
                } else setError(done.error);
              }}
            >
              Create backup
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Source table</Header>}>
            <FormField label="Table name">
              {preset ? (
                <Input value={preset} readOnly />
              ) : (
                <Select
                  placeholder="Choose a table"
                  filteringType="auto"
                  selectedOption={table ? { value: table, label: table } : null}
                  options={(data?.tables ?? []).map((t) => ({ value: t.name, label: t.name }))}
                  onChange={({ detail }) => setTable(detail.selectedOption.value!)}
                />
              )}
            </FormField>
          </Container>
          <Container header={<Header variant="h2">Backup settings</Header>}>
            <FormField label="Backup name" constraintText="Between 3 and 255 characters, containing only letters, numbers, underscores (_), hyphens (-), and periods (.).">
              <Input value={name} placeholder="Enter a backup name" onChange={({ detail }) => setName(detail.value)} />
            </FormField>
          </Container>
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
