"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Grid from "@cloudscape-design/components/grid";
import Header from "@cloudscape-design/components/header";
import Multiselect from "@cloudscape-design/components/multiselect";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import CodeEditor from "@/components/CodeEditor";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { TIME_RANGES } from "@/lib/logs";

const DEFAULT_QUERY = `fields @timestamp, @message, @logStream
| sort @timestamp desc
| limit 20`;

const SAMPLES = [
  { label: "Latest 20 events", query: DEFAULT_QUERY },
  {
    label: "Errors",
    query: `fields @timestamp, @message
| filter @message like /(?i)error/
| sort @timestamp desc
| limit 50`,
  },
  {
    label: "Lambda invocation reports",
    query: `fields @timestamp, @message
| filter @message like /^REPORT/
| sort @timestamp desc`,
  },
  {
    label: "Events per 5 minutes",
    query: `stats count(*) as events by bin(5m)`,
  },
];

interface Result {
  status?: string;
  rows: Record<string, string>[];
  statistics?: { recordsMatched?: number; recordsScanned?: number };
}

function Insights() {
  const initialGroup = useSearchParams().get("group");
  useBreadcrumbs([
    { text: "CloudWatch Logs", href: "/logs/groups" },
    { text: "Logs Insights", href: "/logs/insights" },
  ]);
  const run = useAction();
  const { data } = useApi<{ groups: { name: string }[] }>("/api/logs/groups");
  const [groups, setGroups] = useState<string[]>(initialGroup ? [initialGroup] : []);
  const [range, setRange] = useState<string>("1d");
  const [query, setQuery] = useState(DEFAULT_QUERY);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);

  const options = (data?.groups ?? []).map((g) => ({ value: g.name, label: g.name }));
  const columns = result?.rows.length ? [...new Set(result.rows.flatMap((r) => Object.keys(r)))] : [];

  async function runQuery() {
    setBusy(true);
    const ms = TIME_RANGES.find((r) => r.value === range)?.ms ?? 0;
    const endTime = Math.ceil(Date.now() / 1000);
    const done = await run(() =>
      api<Result>("/api/logs/insights", {
        method: "POST",
        body: JSON.stringify({ groups, query, startTime: ms ? endTime - Math.ceil(ms / 1000) : 0, endTime }),
      }),
    );
    setBusy(false);
    if (done.ok) setResult(done.value);
  }

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description="Query your log groups with a pipeline of commands: fields, filter, stats, sort and limit."
      >
        Logs Insights
      </Header>
      <Container>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runQuery();
          }}
        >
          <SpaceBetween size="m">
            <Grid gridDefinition={[{ colspan: 8 }, { colspan: 4 }]}>
              <FormField label="Log groups">
                <Multiselect
                  selectedOptions={options.filter((o) => groups.includes(o.value))}
                  onChange={({ detail }) => setGroups(detail.selectedOptions.map((o) => o.value!))}
                  options={options}
                  placeholder="Select log groups"
                  filteringType="auto"
                  tokenLimit={3}
                />
              </FormField>
              <FormField label="Time range">
                <Select
                  selectedOption={TIME_RANGES.find((r) => r.value === range) ?? null}
                  onChange={({ detail }) => setRange(detail.selectedOption.value!)}
                  options={TIME_RANGES.map((r) => ({ value: r.value, label: r.label }))}
                />
              </FormField>
            </Grid>
            <FormField
              label="Query"
              secondaryControl={
                <Select
                  ariaLabel="Sample queries"
                  placeholder="Sample queries"
                  selectedOption={null}
                  onChange={({ detail }) => setQuery(SAMPLES.find((s) => s.label === detail.selectedOption.value)!.query)}
                  options={SAMPLES.map((s) => ({ value: s.label, label: s.label }))}
                />
              }
            >
              <CodeEditor ariaLabel="Query" value={query} onChange={setQuery} rows={6} />
            </FormField>
            <Button variant="primary" loading={busy} disabled={groups.length === 0 || !query.trim()}>
              Run query
            </Button>
          </SpaceBetween>
        </form>
      </Container>
      <Table
        items={result?.rows ?? []}
        wrapLines
        header={
          <Header
            counter={result ? `(${result.rows.length})` : undefined}
            description={
              result?.statistics
                ? `${result.statistics.recordsMatched ?? 0} records matched, ${result.statistics.recordsScanned ?? 0} scanned`
                : undefined
            }
          >
            Logs
          </Header>
        }
        columnDefinitions={columns.map((c) => ({
          id: c,
          header: c,
          cell: (row: Record<string, string>) => <pre className="log-message">{row[c]}</pre>,
        }))}
        empty={
          <Box textAlign="center" color="inherit">
            {result ? "No results." : "Choose log groups and run a query."}
          </Box>
        }
      />
    </SpaceBetween>
  );
}

export default function InsightsPage() {
  return (
    <Suspense fallback={<StatusIndicator type="loading">Loading</StatusIndicator>}>
      <Insights />
    </Suspense>
  );
}
