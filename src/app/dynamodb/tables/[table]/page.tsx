"use client";

import { Suspense, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Tabs from "@cloudscape-design/components/tabs";
import { DeleteTableModal, tableCrumbs, useTable, useTableSettings } from "@/components/dynamodb";
import { AdditionalSettingsTab, BackupsTab, PermissionsTab, StreamsTab } from "@/components/dynamodb-settings";
import { IndexesTab, MonitorTab, OverviewTab, ReplicasTab } from "@/components/dynamodb-table";
import { useBreadcrumbs } from "@/components/PageChrome";

export default function TablePage() {
  return (
    <Suspense>
      <TableDetails />
    </Suspense>
  );
}

function TableDetails() {
  const { table: name } = useParams<{ table: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const [tab, setTab] = useState(params.get("tab") ?? "overview");
  const [deleting, setDeleting] = useState(false);
  // Poll while the table or an index is changing, so the status settles on its own.
  const { data: table, error, isLoading } = useTable(name);
  const busy = table && (table.status !== "ACTIVE" || table.indexes.some((i) => i.status !== "ACTIVE"));
  const { data: settings } = useTableSettings(table ? name : null);
  useBreadcrumbs(tableCrumbs(name));
  if (isLoading) return <StatusIndicator type="loading">Loading table</StatusIndicator>;
  if (error || !table) return <Alert type="error" header="Couldn't load the table">{error?.message}</Alert>;
  const props = { table, settings };
  const go = (page: string) => router.push(`/dynamodb/tables/${name}/${page}`);
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <ButtonDropdown
              items={[
                { id: "create-index", text: "Create index" },
                { id: "create-replica", text: "Create replica" },
                { id: "restore-pitr", text: "Restore to point in time", disabled: settings?.pitr.status !== "ENABLED" },
                { id: "create-item", text: "Create item" },
                { id: "settings", text: "Update settings" },
                { id: "delete", text: "Delete table" },
              ]}
              onItemClick={({ detail }) => {
                if (detail.id === "delete") setDeleting(true);
                else if (detail.id === "settings") setTab("settings");
                else go(detail.id);
              }}
            >
              Actions
            </ButtonDropdown>
            <Button variant="primary" onClick={() => router.push(`/dynamodb/explore?table=${encodeURIComponent(name)}`)}>
              Explore table items
            </Button>
          </SpaceBetween>
        }
      >
        {name}
      </Header>
      {busy && <PollTable name={name} />}
      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          { id: "overview", label: "Overview", content: <OverviewTab {...props} /> },
          { id: "indexes", label: "Indexes", content: <IndexesTab {...props} /> },
          { id: "monitor", label: "Monitor", content: <MonitorTab {...props} /> },
          { id: "replicas", label: "Global tables", content: <ReplicasTab {...props} /> },
          { id: "backups", label: "Backups", content: <BackupsTab {...props} /> },
          { id: "streams", label: "Exports and streams", content: <StreamsTab {...props} /> },
          { id: "permissions", label: "Permissions", content: <PermissionsTab {...props} /> },
          { id: "settings", label: "Additional settings", content: <AdditionalSettingsTab {...props} /> },
        ]}
      />
      {deleting && <DeleteTableModal table={name} onDismiss={() => setDeleting(false)} onDeleted={() => router.push("/dynamodb")} />}
    </SpaceBetween>
  );
}

/** Refreshes the table every two seconds while it is mounted. */
function PollTable({ name }: { name: string }) {
  useTable(name, 2000);
  return null;
}
