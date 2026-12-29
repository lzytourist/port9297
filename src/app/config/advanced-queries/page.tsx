"use client";

import { useState } from "react";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import Textarea from "@cloudscape-design/components/textarea";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { cfgCrumbs } from "@/components/aws-config";
import { api } from "@/lib/api";
import { SAMPLE_CONFIG_QUERIES, type ConfigSqlResult } from "@/lib/aws-config";

export default function AdvancedQueriesPage() {
  useBreadcrumbs(cfgCrumbs({ text: "Advanced queries", href: "/config/advanced-queries" }));
  const run = useAction();

  const [sql, setSql] = useState(SAMPLE_CONFIG_QUERIES[0].sql);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [result, setResult] = useState<ConfigSqlResult | null>(null);

  const execute = async (override?: string) => {
    const expr = (override ?? sql).trim();
    if (!expr) return;
    setBusy(true);
    setError(null);
    const res = await run(
      () =>
        api<ConfigSqlResult>("/api/config/query", {
          method: "POST",
          body: JSON.stringify({ expression: expr }),
        }),
      undefined,
      { inlineError: true },
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setResult(res.value);
  };

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description="Run live SQL queries (configservice:SelectResourceConfig) against the resources discovered by AWS Config."
      >
        Advanced queries
      </Header>

      <Container
        header={
          <Header
            variant="h2"
            actions={
              <Button variant="primary" loading={busy} onClick={() => void execute()}>
                Run
              </Button>
            }
          >
            Query editor
          </Header>
        }
      >
        <SpaceBetween size="m">
          <FormField label="Sample queries">
            <Select
              selectedOption={null}
              placeholder="Choose a sample SQL query…"
              onChange={({ detail }) => {
                const q = SAMPLE_CONFIG_QUERIES.find((s) => s.id === detail.selectedOption.value);
                if (q) setSql(q.sql);
              }}
              options={SAMPLE_CONFIG_QUERIES.map((s) => ({ label: s.label, value: s.id, description: s.sql }))}
            />
          </FormField>
          <FormField label="SQL expression">
            <Textarea rows={4} value={sql} onChange={({ detail }) => setSql(detail.value)} />
          </FormField>
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Container>

      {result && (
        <Table
          items={result.rows}
          header={<Header variant="h2" counter={`(${result.rows.length})`}>Query results</Header>}
          columnDefinitions={
            result.columns.length
              ? result.columns.map((col) => ({
                  id: col,
                  header: col,
                  cell: (row: Record<string, unknown>) => {
                    const val = row[col];
                    return typeof val === "string" ? val : val === undefined ? "-" : JSON.stringify(val);
                  },
                }))
              : [{ id: "raw", header: "Result", cell: (row: Record<string, unknown>) => JSON.stringify(row) }]
          }
          empty={<Box textAlign="center">Query returned 0 rows.</Box>}
        />
      )}
    </SpaceBetween>
  );
}
