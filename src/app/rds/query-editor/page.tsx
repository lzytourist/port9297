"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import CodeBlock from "@/components/CodeBlock";
import CodeEditor from "@/components/CodeEditor";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { downloadText, rdsCrumbs, refreshRds } from "@/components/rds";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import {
  displaySqlCell,
  engineLabel,
  queryRowsToCsv,
  sqlTemplates,
  type SqlQueryResult,
} from "@/lib/rds";

interface QueryCluster {
  id: string;
  arn: string;
  engine: string;
  engineVersion: string;
  status: string;
  databaseName: string;
  httpEndpointEnabled: boolean;
  masterUsername: string;
  masterSecretArn: string;
  masterSecretStatus: string;
}

interface QuerySecret {
  name: string;
  arn: string;
  description: string;
}

export default function QueryEditorPage() {
  return (
    <Suspense>
      <QueryEditorView />
    </Suspense>
  );
}

function QueryEditorView() {
  useBreadcrumbs(rdsCrumbs("query-editor"));
  const router = useRouter();
  const params = useSearchParams();
  const initialCluster = params.get("cluster") ?? "";
  const run = useAction();

  const { data, isLoading, mutate } = useApi<{ clusters: QueryCluster[]; secrets: QuerySecret[] }>("/api/rds/query");
  const clusters = data?.clusters ?? [];
  const secrets = data?.secrets ?? [];

  const [selectedClusterId, setSelectedClusterId] = useState(initialCluster);
  const cluster = clusters.find((c) => c.id === selectedClusterId) ?? clusters[0] ?? null;

  const [authMode, setAuthMode] = useState<"managed" | "secret">("managed");
  const [customSecretArn, setCustomSecretArn] = useState("");
  const [databaseOverride, setDatabaseOverride] = useState<string | null>(null);
  const [sql, setSql] = useState("SELECT 1 AS ok;");
  const [busy, setBusy] = useState(false);
  const [enablingDataApi, setEnablingDataApi] = useState(false);
  const [creatingSecret, setCreatingSecret] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [result, setResult] = useState<SqlQueryResult | null>(null);
  const [view, setView] = useState<"table" | "json">("table");

  const effectiveAuthMode = authMode === "managed" && cluster?.masterSecretArn ? "managed" : "secret";
  const effectiveSecretArn =
    effectiveAuthMode === "managed" ? (cluster?.masterSecretArn ?? "") : customSecretArn || secrets[0]?.arn || "";
  const effectiveDatabase =
    databaseOverride !== null
      ? databaseOverride
      : cluster?.databaseName || (cluster?.engine.includes("postgres") ? "postgres" : "");

  const clusterOptions = clusters.map((c) => ({
    value: c.id,
    label: c.id,
    description: `${engineLabel(c.engine)} ${c.engineVersion} · ${c.httpEndpointEnabled ? "Data API enabled" : "Data API disabled"}`,
  }));
  const secretOptions = secrets.map((s) => ({ value: s.arn, label: s.name, description: s.arn }));
  const samples = sqlTemplates(cluster?.engine ?? "aurora-postgresql");

  async function enableDataApi() {
    if (!cluster) return;
    setEnablingDataApi(true);
    const res = await run(
      () => api("/api/rds/cluster", { method: "PATCH", body: JSON.stringify({ id: cluster.id, enableHttpEndpoint: true, applyImmediately: true }) }),
      `Enabled RDS Data API on ${cluster.id}.`,
    );
    setEnablingDataApi(false);
    if (res.ok) {
      await refreshRds();
      await mutate();
    }
  }

  async function execute() {
    if (!cluster || !effectiveSecretArn || !sql.trim()) return;
    setBusy(true);
    setError(null);
    const res = await run(
      () =>
        api<SqlQueryResult>("/api/rds/query", {
          method: "POST",
          body: JSON.stringify({
            resourceArn: cluster.arn,
            secretArn: effectiveSecretArn,
            database: effectiveDatabase || undefined,
            sql,
          }),
        }),
      undefined,
      { inlineError: true },
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      setResult(null);
      return;
    }
    setResult(res.value);
  }

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description="Run SQL statements against Aurora clusters using the RDS Data API (rds-data ExecuteStatement)."
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <Button onClick={() => router.push("/rds/databases/create")}>Create Aurora cluster</Button>
          </SpaceBetween>
        }
      >
        Query Editor
      </Header>

      {!isLoading && clusters.length === 0 ? (
        <Alert
          type="info"
          header="No Aurora DB clusters found"
          action={<Button onClick={() => router.push("/rds/databases/create")}>Create database</Button>}
        >
          Query Editor uses the RDS Data API on Aurora PostgreSQL or Aurora MySQL clusters. Create an Aurora cluster with RDS Data API enabled to run SQL here.
        </Alert>
      ) : (
        <>
          <Container header={<Header variant="h2">Database connection</Header>}>
            <SpaceBetween size="m">
              <ColumnLayout columns={2}>
                <FormField label="Aurora DB cluster">
                  <Select
                    selectedOption={clusterOptions.find((o) => o.value === cluster?.id) ?? null}
                    options={clusterOptions}
                    placeholder="Select an Aurora DB cluster"
                    onChange={({ detail }) => {
                      setSelectedClusterId(detail.selectedOption.value ?? "");
                      setDatabaseOverride(null);
                      setError(null);
                    }}
                  />
                </FormField>
                <FormField label="Database name (optional)" description="Leave empty for the cluster default database.">
                  <Input
                    value={effectiveDatabase}
                    placeholder={cluster?.engine.includes("postgres") ? "postgres" : "mydb"}
                    onChange={({ detail }) => setDatabaseOverride(detail.value)}
                  />
                </FormField>
              </ColumnLayout>

              {cluster && !cluster.httpEndpointEnabled && (
                <Alert
                  type="warning"
                  header="RDS Data API is disabled on this cluster"
                  action={
                    <Button loading={enablingDataApi} onClick={enableDataApi}>
                      Enable RDS Data API
                    </Button>
                  }
                >
                  Enable the HTTP endpoint (RDS Data API) on {cluster.id} before running SQL queries.
                </Alert>
              )}

              <FormField label="Database credentials">
                <RadioGroup
                  value={effectiveAuthMode}
                  onChange={({ detail }) => setAuthMode(detail.value as "managed" | "secret")}
                  items={[
                    {
                      value: "managed",
                      label: "Use cluster's managed master user secret",
                      description: cluster?.masterSecretArn
                        ? cluster.masterSecretArn
                        : "Not configured on this cluster (use a Secrets Manager secret below).",
                      disabled: !cluster?.masterSecretArn,
                    },
                    {
                      value: "secret",
                      label: "Connect with a Secrets Manager ARN",
                      description: "Use a Secrets Manager secret containing {\"username\": \"...\", \"password\": \"...\"}.",
                    },
                  ]}
                />
              </FormField>

              {effectiveAuthMode === "secret" && (
                <SpaceBetween size="s">
                  <ColumnLayout columns={2}>
                    <FormField label="Secrets Manager secret">
                      <Select
                        selectedOption={secretOptions.find((o) => o.value === effectiveSecretArn) ?? null}
                        options={secretOptions}
                        placeholder="Select a secret"
                        empty="No secrets in Secrets Manager"
                        onChange={({ detail }) => setCustomSecretArn(detail.selectedOption.value ?? "")}
                      />
                    </FormField>
                    <FormField label="Or paste Secrets Manager ARN">
                      <Input
                        value={customSecretArn}
                        placeholder="arn:aws:secretsmanager:..."
                        onChange={({ detail }) => setCustomSecretArn(detail.value)}
                      />
                    </FormField>
                  </ColumnLayout>
                  <div>
                    <Button onClick={() => setCreatingSecret(true)}>Create database secret in Secrets Manager</Button>
                  </div>
                </SpaceBetween>
              )}
            </SpaceBetween>
          </Container>

          <Container
            header={
              <Header
                variant="h2"
                actions={
                  <SpaceBetween direction="horizontal" size="xs">
                    <ButtonDropdown
                      items={[
                        { id: "tables", text: "List tables" },
                        { id: "create", text: "Create sample table" },
                        { id: "insert", text: "Insert sample rows" },
                        { id: "select", text: "Select sample rows" },
                      ]}
                      onItemClick={({ detail }) => {
                        const key = detail.id as keyof typeof samples;
                        setSql(samples[key]);
                      }}
                    >
                      Sample SQL
                    </ButtonDropdown>
                    <Button onClick={() => setSql("")}>Clear</Button>
                    <Button
                      variant="primary"
                      loading={busy}
                      disabled={!cluster || !cluster.httpEndpointEnabled || !effectiveSecretArn || !sql.trim()}
                      onClick={execute}
                    >
                      Run
                    </Button>
                  </SpaceBetween>
                }
              >
                Editor
              </Header>
            }
          >
            <CodeEditor ariaLabel="SQL query" value={sql} onChange={setSql} rows={9} />
          </Container>

          <ActionErrorAlert error={error} />

          {result && (
            <SpaceBetween size="s">
              <Alert type="success">
                Query succeeded · Rows returned: {result.rows.length} · Records updated: {result.recordsUpdated}
              </Alert>
              <Table
                items={result.rows}
                header={
                  <Header
                    counter={`(${result.rows.length})`}
                    actions={
                      <SpaceBetween direction="horizontal" size="xs">
                        <SegmentedControl
                          selectedId={view}
                          label="Result view"
                          onChange={({ detail }) => setView(detail.selectedId as "table" | "json")}
                          options={[
                            { id: "table", text: "Table view" },
                            { id: "json", text: "JSON view" },
                          ]}
                        />
                        <Button
                          disabled={!result.rows.length}
                          onClick={() =>
                            downloadText(
                              "query-results.csv",
                              queryRowsToCsv(
                                result.columns.map((c) => c.name),
                                result.rows,
                              ),
                            )
                          }
                        >
                          Download CSV
                        </Button>
                      </SpaceBetween>
                    }
                  >
                    Output
                  </Header>
                }
                columnDefinitions={
                  view === "table"
                    ? result.columns.map((c) => ({
                        id: c.name,
                        header: c.typeName ? `${c.label} (${c.typeName})` : c.label,
                        cell: (r: Record<string, string | number | boolean | null>) => displaySqlCell(r[c.name]),
                      }))
                    : [
                        {
                          id: "json",
                          header: "Row",
                          cell: (r: Record<string, string | number | boolean | null>) => (
                            <CodeBlock label="Row" code={JSON.stringify(r, null, 2)} />
                          ),
                        },
                      ]
                }
                empty={<Box textAlign="center" color="inherit">Statement completed without returning rows.</Box>}
              />
            </SpaceBetween>
          )}
        </>
      )}

      {creatingSecret && (
        <CreateDbSecretModal
          defaultName={cluster ? `${cluster.id}-credentials` : "rds-credentials"}
          defaultUsername={cluster?.masterUsername || "postgres"}
          onDismiss={() => setCreatingSecret(false)}
          onCreated={async (arn) => {
            setCreatingSecret(false);
            setAuthMode("secret");
            setCustomSecretArn(arn);
            await mutate();
          }}
        />
      )}
    </SpaceBetween>
  );
}

function CreateDbSecretModal(props: {
  defaultName: string;
  defaultUsername: string;
  onDismiss: () => void;
  onCreated: (arn: string) => void;
}) {
  const [name, setName] = useState(props.defaultName);
  const [username, setUsername] = useState(props.defaultUsername);
  const [password, setPassword] = useState("");
  const problem = !name.trim() ? "Enter a secret name." : !username.trim() ? "Enter a username." : !password ? "Enter a password." : null;

  return (
    <FormModal
      title="Create database credentials secret"
      submitLabel="Create secret"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api<{ arn: string; name: string }>("/api/rds/query", {
              method: "POST",
              body: JSON.stringify({ action: "create-secret", name, username, password }),
            }),
          `Secret ${name} created in Secrets Manager.`,
          { inlineError: true },
        );
        if (res.ok) props.onCreated(res.value.arn);
        return res;
      }}
    >
      <FormField label="Secret name">
        <Input value={name} onChange={({ detail }) => setName(detail.value)} />
      </FormField>
      <FormField label="Database username">
        <Input value={username} onChange={({ detail }) => setUsername(detail.value)} />
      </FormField>
      <FormField label="Database password">
        <Input type="password" value={password} onChange={({ detail }) => setPassword(detail.value)} />
      </FormField>
    </FormModal>
  );
}
