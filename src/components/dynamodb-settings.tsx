"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import CodeBlock from "@/components/CodeBlock";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { OnOff, TableStatus } from "@/components/dynamodb";
import { useChange } from "@/components/dynamodb-table";
import { dataStreamHref } from "@/components/kinesis";
import { useApi } from "@/components/InstanceProvider";
import { useAction } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { functionHref } from "@/lib/lambda";
import {
  capacityModeLabel,
  ENCRYPTION_TYPES,
  sizeLabel,
  STREAM_VIEW_TYPES,
  TABLE_CLASSES,
  type AutoScaling,
  type BackupSummary,
  type ExportSummary,
  type StreamTrigger,
  type TableSettings,
  type TableSummary,
} from "@/lib/dynamodb";

interface TabProps {
  table: TableSummary;
  settings?: TableSettings;
}

const editHref = (table: string, page: string) => `/dynamodb/tables/${table}/${page}`;

/** A Container whose header carries one or more action buttons. */
function Section(props: { title: string; description?: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Container header={<Header variant="h2" description={props.description} actions={props.actions}>{props.title}</Header>}>
      {props.children}
    </Container>
  );
}

/** "Turn off"-style confirmation, then one settings change. */
function useTurnOff(name: string) {
  const change = useChange(name);
  const [pending, setPending] = useState<{ title: string; text: string; setting: string; value: unknown; success: string } | null>(null);
  const modal = (
    <ConfirmModal
      visible={Boolean(pending)}
      title={pending?.title ?? ""}
      confirmLabel={pending?.title.split(" ")[0] === "Turn" ? "Turn off" : "Confirm"}
      onDismiss={() => setPending(null)}
      onConfirm={async () => {
        if (pending && (await change(pending.setting, pending.value, pending.success))) setPending(null);
      }}
    >
      <Box>{pending?.text}</Box>
    </ConfirmModal>
  );
  return { ask: setPending, modal };
}

// ---------- Backups ----------

export function BackupsTab({ table, settings }: TabProps) {
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ backups: BackupSummary[] }>(`/api/dynamodb/backups?table=${table.name}`);
  const [selected, setSelected] = useState<BackupSummary[]>([]);
  const [deleting, setDeleting] = useState(false);
  const pitr = settings?.pitr;
  const on = pitr?.status === "ENABLED";
  return (
    <SpaceBetween size="l">
      <Section
        title="Point-in-time recovery (PITR)"
        description="Point-in-time recovery helps protect your table from accidental writes or deletes. You can restore the table to any second in the recovery period."
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button onClick={() => router.push(editHref(table.name, "edit-pitr"))}>Edit</Button>
            <Button disabled={!on} onClick={() => router.push(editHref(table.name, "restore-pitr"))}>
              Restore to point in time
            </Button>
          </SpaceBetween>
        }
      >
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="Status">
            <OnOff status={pitr?.status} />
          </Field>
          <Field label="Backup recovery period">{on ? `${pitr?.periodDays ?? 35} days` : "-"}</Field>
          <Field label="Earliest restore date">{on ? formatDate(pitr?.earliest) : "-"}</Field>
          <Field label="Latest restore date">{on ? formatDate(pitr?.latest) : "-"}</Field>
        </ColumnLayout>
      </Section>
      <Table
        loading={isLoading}
        items={data?.backups ?? []}
        trackBy="arn"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={data ? `(${data.backups.length})` : undefined}
            description="On-demand backups are full copies of the table, kept until you delete them."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh backups" onClick={() => mutate()} />
                <Button disabled={!selected.length} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button disabled={selected[0]?.status !== "AVAILABLE"} onClick={() => router.push(`/dynamodb/backups/restore?arn=${encodeURIComponent(selected[0].arn)}`)}>
                  Restore
                </Button>
                <Button onClick={() => router.push(`/dynamodb/backups/create?table=${table.name}`)}>Create backup</Button>
              </SpaceBetween>
            }
          >
            Backups
          </Header>
        }
        columnDefinitions={BACKUP_COLUMNS.filter((c) => c.id !== "table")}
        empty={<Box textAlign="center" color="inherit">No backups</Box>}
      />
      <DeleteBackupModal
        backup={deleting ? selected[0] : undefined}
        onDismiss={() => setDeleting(false)}
        onDeleted={async () => {
          setDeleting(false);
          setSelected([]);
          await mutate();
        }}
        run={run}
      />
    </SpaceBetween>
  );
}

const backupStatus = (s: string) =>
  s === "AVAILABLE" ? <StatusIndicator type="success">Available</StatusIndicator> : s === "CREATING" ? <StatusIndicator type="in-progress">Creating</StatusIndicator> : <StatusIndicator type="stopped">{s}</StatusIndicator>;

export const BACKUP_COLUMNS: { id: string; header: string; cell: (b: BackupSummary) => React.ReactNode }[] = [
  { id: "name", header: "Name", cell: (b) => b.name },
  { id: "table", header: "Source table", cell: (b) => b.table },
  { id: "status", header: "Status", cell: (b) => backupStatus(b.status) },
  { id: "size", header: "Size", cell: (b) => sizeLabel(b.sizeBytes) },
  { id: "type", header: "Backup type", cell: (b) => (b.type === "USER" ? "On-demand" : b.type === "SYSTEM" ? "System" : b.type) },
  { id: "created", header: "Creation time", cell: (b) => formatDate(b.createdAt) },
  { id: "expires", header: "Expiration date", cell: (b) => (b.expiresAt ? formatDate(b.expiresAt) : "-") },
];

export function DeleteBackupModal(props: { backup?: BackupSummary; onDismiss: () => void; onDeleted: () => void; run: ReturnType<typeof useAction> }) {
  return (
    <ConfirmModal
      visible={Boolean(props.backup)}
      title={`Delete backup ${props.backup?.name}`}
      confirmLabel="Delete"
      confirmPhrase="delete"
      onDismiss={props.onDismiss}
      onConfirm={async () => {
        const b = props.backup!;
        const done = await props.run(() => api(`/api/dynamodb/backups?arn=${encodeURIComponent(b.arn)}`, { method: "DELETE" }), `The backup "${b.name}" was deleted.`);
        if (done.ok) props.onDeleted();
      }}
    >
      <Box>You can&apos;t restore a table from this backup after you delete it.</Box>
    </ConfirmModal>
  );
}

// ---------- Exports and streams ----------

export function StreamsTab({ table, settings }: TabProps) {
  const router = useRouter();
  const change = useChange(table.name);
  const off = useTurnOff(table.name);
  const { data: exports } = useApi<{ exports: ExportSummary[] }>("/api/dynamodb/exports");
  const [selectedTrigger, setSelectedTrigger] = useState<StreamTrigger[]>([]);
  const [deletingTrigger, setDeletingTrigger] = useState(false);
  const mine = (exports?.exports ?? []).filter((e) => e.table === table.name);
  const kinesis = settings?.kinesis.find((k) => k.status !== "DISABLED");
  return (
    <SpaceBetween size="l">
      <Table
        items={mine}
        header={
          <Header
            counter={`(${mine.length})`}
            description="Export the table's data to an S3 bucket. Exports need point-in-time recovery."
            actions={<Button onClick={() => router.push(`/dynamodb/exports/create?table=${table.name}`)}>Export to S3</Button>}
          >
            Exports to S3
          </Header>
        }
        columnDefinitions={EXPORT_COLUMNS.filter((c) => c.id !== "table")}
        empty={<Box textAlign="center" color="inherit">No exports</Box>}
      />
      <Section
        title="Amazon Kinesis data stream details"
        description="Capture item-level changes in the table and replicate them to a Kinesis data stream."
        actions={
          kinesis ? (
            <Button
              onClick={() =>
                off.ask({
                  title: "Turn off Kinesis data stream",
                  text: "Item-level changes will no longer be sent to the data stream.",
                  setting: "kinesis",
                  value: { disable: kinesis.streamArn },
                  success: "Streaming to the Kinesis data stream is being turned off.",
                })
              }
            >
              Turn off
            </Button>
          ) : (
            <Button onClick={() => router.push(editHref(table.name, "kinesis"))}>Turn on</Button>
          )
        }
      >
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Status">
            <OnOff status={kinesis?.status} />
          </Field>
          <Field label="Destination Kinesis data stream">
            {kinesis ? (
              <ConsoleLink href={dataStreamHref(kinesis.streamArn.split("/").pop() ?? kinesis.streamArn)}>
                {kinesis.streamArn.split("/").pop()}
              </ConsoleLink>
            ) : (
              "-"
            )}
          </Field>
          <Field label="Approximate creation date time precision">{kinesis?.precision === "MICROSECOND" ? "Microsecond" : kinesis ? "Millisecond" : "-"}</Field>
        </ColumnLayout>
      </Section>
      <Section
        title="DynamoDB stream details"
        description="Capture item-level changes in the table, and push them to a DynamoDB stream. You can then access the change information through the DynamoDB Streams API."
        actions={
          table.stream.enabled ? (
            <Button
              onClick={() =>
                off.ask({
                  title: "Turn off DynamoDB stream",
                  text: "Turning off the stream stops capturing changes. Triggers that read from it stop receiving records.",
                  setting: "stream",
                  value: null,
                  success: "The DynamoDB stream is being turned off.",
                })
              }
            >
              Turn off
            </Button>
          ) : (
            <Button onClick={() => router.push(editHref(table.name, "edit-stream"))}>Turn on</Button>
          )
        }
      >
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Stream status">{table.stream.enabled ? <StatusIndicator type="success">On</StatusIndicator> : <StatusIndicator type="stopped">Off</StatusIndicator>}</Field>
          <Field label="View type">{STREAM_VIEW_TYPES.find((v) => v.value === table.stream.viewType)?.label ?? "-"}</Field>
          <Field label="Latest stream ARN">{table.stream.arn ?? "-"}</Field>
        </ColumnLayout>
      </Section>
      {table.stream.enabled && (
        <Table
          items={settings?.triggers ?? []}
          trackBy="uuid"
          selectionType="single"
          selectedItems={selectedTrigger}
          onSelectionChange={({ detail }) => setSelectedTrigger(detail.selectedItems)}
          header={
            <Header
              counter={`(${settings?.triggers.length ?? 0})`}
              description="A trigger runs a Lambda function with batches of the stream's records."
              actions={
                <SpaceBetween direction="horizontal" size="xs">
                  <Button disabled={!selectedTrigger.length} onClick={() => setDeletingTrigger(true)}>
                    Delete
                  </Button>
                  <Button onClick={() => router.push(editHref(table.name, "create-trigger"))}>Create trigger</Button>
                </SpaceBetween>
              }
            >
              Trigger
            </Header>
          }
          columnDefinitions={[
            { id: "fn", header: "Function name", cell: (t) => <ConsoleLink href={functionHref(t.functionName)}>{t.functionName}</ConsoleLink> },
            { id: "state", header: "State", cell: (t) => <TableStatus status={t.state === "Enabled" ? "ACTIVE" : t.state.toUpperCase()} /> },
            { id: "batch", header: "Batch size", cell: (t) => t.batchSize ?? "-" },
            { id: "modified", header: "Last modified", cell: (t) => formatDate(t.lastModified) },
          ]}
          empty={<Box textAlign="center" color="inherit">No triggers</Box>}
        />
      )}
      <ConfirmModal
        visible={deletingTrigger}
        title="Delete trigger"
        confirmLabel="Delete"
        onDismiss={() => setDeletingTrigger(false)}
        onConfirm={async () => {
          const t = selectedTrigger[0];
          if (await change("deleteTrigger", t.uuid, `The trigger for ${t.functionName} was deleted.`)) {
            setDeletingTrigger(false);
            setSelectedTrigger([]);
          }
        }}
      >
        <Box>{selectedTrigger[0]?.functionName} will stop receiving the stream&apos;s records.</Box>
      </ConfirmModal>
      {off.modal}
    </SpaceBetween>
  );
}

const exportStatus = (s: string) =>
  s === "COMPLETED" ? <StatusIndicator type="success">Completed</StatusIndicator> : s === "IN_PROGRESS" ? <StatusIndicator type="in-progress">In progress</StatusIndicator> : <StatusIndicator type="error">Failed</StatusIndicator>;

export const EXPORT_COLUMNS: { id: string; header: string; cell: (e: ExportSummary) => React.ReactNode }[] = [
  { id: "arn", header: "Export ARN", cell: (e) => e.arn.split("/").pop() },
  { id: "table", header: "Source table", cell: (e) => e.table ?? "-" },
  { id: "status", header: "Status", cell: (e) => exportStatus(e.status) },
  { id: "type", header: "Export type", cell: (e) => (e.type === "INCREMENTAL_EXPORT" ? "Incremental export" : "Full export") },
  { id: "destination", header: "Destination S3 bucket", cell: (e) => `s3://${e.bucket}${e.prefix ? `/${e.prefix}` : ""}` },
  { id: "format", header: "Exported file format", cell: (e) => (e.format === "ION" ? "Amazon Ion" : "DynamoDB JSON") },
  { id: "started", header: "Start time", cell: (e) => formatDate(e.startedAt) },
  { id: "items", header: "Item count", cell: (e) => e.itemCount ?? "-" },
];

// ---------- Permissions ----------

export function PermissionsTab({ table, settings }: TabProps) {
  const router = useRouter();
  const off = useTurnOff(table.name);
  const policy = settings?.policy;
  return (
    <SpaceBetween size="l">
      <Section
        title="Resource-based policy for table"
        description="A resource-based policy controls which principals can access this table, and how."
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button
              disabled={!policy}
              onClick={() =>
                off.ask({ title: "Delete policy", text: "Access granted by this policy will be removed.", setting: "policy", value: null, success: "The resource-based policy was deleted." })
              }
            >
              Delete
            </Button>
            <Button onClick={() => router.push(editHref(table.name, "edit-policy"))}>{policy ? "Edit table policy" : "Create table policy"}</Button>
          </SpaceBetween>
        }
      >
        {policy ? (
          <CodeBlock label="Policy" code={JSON.stringify(JSON.parse(policy), null, 2)} />
        ) : (
          <Box color="text-body-secondary">No resource-based policy</Box>
        )}
      </Section>
      {off.modal}
    </SpaceBetween>
  );
}

// ---------- Additional settings ----------

const scalingText = (units: number | undefined, a?: AutoScaling) =>
  a ? `Auto scaling on: ${a.min} - ${a.max} units, target utilization ${a.target}%` : `${units ?? "-"} units, auto scaling off`;

export function AdditionalSettingsTab({ table, settings }: TabProps) {
  const router = useRouter();
  const off = useTurnOff(table.name);
  const ttlOn = settings?.ttl.status === "ENABLED" || settings?.ttl.status === "ENABLING";
  const encryption = ENCRYPTION_TYPES.find((e) => e.value === table.encryption.type)!;
  return (
    <SpaceBetween size="l">
      <Section title="Read/write capacity" description="The read/write capacity mode controls how you are charged for read and write throughput and how you manage capacity." actions={<Button onClick={() => router.push(editHref(table.name, "edit-capacity"))}>Edit</Button>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Capacity mode">{capacityModeLabel(table.billingMode)}</Field>
          {table.billingMode === "PROVISIONED" && <Field label="Table read capacity">{scalingText(table.readCapacity, settings?.autoScaling.read)}</Field>}
          {table.billingMode === "PROVISIONED" && <Field label="Table write capacity">{scalingText(table.writeCapacity, settings?.autoScaling.write)}</Field>}
        </ColumnLayout>
      </Section>
      <Section
        title="Time to Live (TTL)"
        description="Automatically delete expired items from the table. An item expires when the epoch time in its TTL attribute has passed."
        actions={
          ttlOn ? (
            <Button
              onClick={() =>
                off.ask({
                  title: "Turn off Time to Live",
                  text: "Items will no longer be deleted when they expire.",
                  setting: "ttl",
                  value: { enabled: false, attribute: settings?.ttl.attribute },
                  success: "Time to Live is being turned off.",
                })
              }
            >
              Turn off
            </Button>
          ) : (
            <Button onClick={() => router.push(editHref(table.name, "edit-ttl"))}>Turn on</Button>
          )
        }
      >
        <ColumnLayout columns={2} variant="text-grid">
          <Field label="TTL status">
            <OnOff status={settings?.ttl.status} />
          </Field>
          <Field label="TTL attribute name">{ttlOn ? settings?.ttl.attribute : "-"}</Field>
        </ColumnLayout>
      </Section>
      <Section title="Encryption" description="All user data stored in DynamoDB is fully encrypted at rest." actions={<Button onClick={() => router.push(editHref(table.name, "edit-encryption"))}>Manage encryption</Button>}>
        <ColumnLayout columns={2} variant="text-grid">
          <Field label="Key management">{encryption.label}</Field>
          <Field label="Key ARN">{table.encryption.keyArn ?? "-"}</Field>
        </ColumnLayout>
      </Section>
      <Section
        title="Deletion protection"
        description="Protects the table from being deleted unintentionally."
        actions={
          table.deletionProtection ? (
            <Button
              onClick={() =>
                off.ask({
                  title: "Turn off deletion protection",
                  text: "The table can then be deleted.",
                  setting: "deletionProtection",
                  value: false,
                  success: "Deletion protection was turned off.",
                })
              }
            >
              Turn off
            </Button>
          ) : (
            <Button
              onClick={() =>
                off.ask({
                  title: "Confirm turning on deletion protection",
                  text: "While deletion protection is on, the table can't be deleted.",
                  setting: "deletionProtection",
                  value: true,
                  success: "Deletion protection was turned on.",
                })
              }
            >
              Turn on
            </Button>
          )
        }
      >
        <Field label="Deletion protection">{table.deletionProtection ? <StatusIndicator type="success">On</StatusIndicator> : <StatusIndicator type="stopped">Off</StatusIndicator>}</Field>
      </Section>
      <Section title="Table class" actions={<Button onClick={() => router.push(editHref(table.name, "edit-table-class"))}>Edit</Button>}>
        <Field label="Table class">{TABLE_CLASSES.find((c) => c.value === table.tableClass)?.label}</Field>
      </Section>
      <Table
        items={settings?.tags ?? []}
        header={
          <Header counter={`(${settings?.tags.length ?? 0})`} actions={<Button onClick={() => router.push(editHref(table.name, "edit-tags"))}>Manage tags</Button>}>
            Tags
          </Header>
        }
        columnDefinitions={[
          { id: "key", header: "Key", cell: (x) => x.key },
          { id: "value", header: "Value", cell: (x) => x.value || "-" },
        ]}
        empty={<Box textAlign="center" color="inherit">No tags</Box>}
      />
      {off.modal}
    </SpaceBetween>
  );
}
