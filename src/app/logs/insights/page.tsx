"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import Container from "@cloudscape-design/components/container";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import FormField from "@cloudscape-design/components/form-field";
import Grid from "@cloudscape-design/components/grid";
import Header from "@cloudscape-design/components/header";
import Multiselect from "@cloudscape-design/components/multiselect";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Tabs from "@cloudscape-design/components/tabs";
import CodeEditor from "@/components/CodeEditor";
import ConfirmModal from "@/components/ConfirmModal";
import { downloadText } from "@/components/dynamodb-items";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { rangeTimes, TimeRangePicker, type TimeRange } from "@/components/logs";
import { ResultsTable, SavedQueryItem, SaveQueryModal, Visualization, type Row } from "@/components/logs-insights";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { DEFAULT_QUERY, isStatsQuery, RELATIVE_RANGES, rowsToCsv, type LogGroupSummary, type QueryHistoryEntry, type SavedQuery } from "@/lib/logs";

/** Sample queries, as in the console's Queries panel. */
const SAMPLES = [
  { name: "25 most recent log events", query: "fields @timestamp, @message\n| sort @timestamp desc\n| limit 25" },
  { name: "Number of exceptions per 5 minutes", query: "filter @message like /Exception/\n| stats count(*) as exceptionCount by bin(5m)\n| sort exceptionCount desc" },
  { name: "Events that aren't exceptions", query: "fields @message\n| filter @message not like /Exception/" },
  { name: "Most common log streams", query: "stats count(*) as events by @logStream\n| sort events desc\n| limit 20" },
  { name: "Lambda: invocations' duration", query: 'filter @type = "REPORT"\n| stats avg(@duration), max(@duration), min(@duration) by bin(5m)' },
];

interface Result {
  status: string;
  rows: Row[];
  statistics?: { recordsMatched?: number; recordsScanned?: number; bytesScanned?: number };
  ranAt: number;
  stats: boolean;
}

export default function InsightsPage() {
  return (
    <Suspense>
      <Insights />
    </Suspense>
  );
}

function Insights() {
  useBreadcrumbs([
    { text: "CloudWatch", href: "/logs/groups" },
    { text: "Logs Insights", href: "/logs/insights" },
  ]);
  const params = useSearchParams();
  const run = useAction();
  const groupsList = useApi<{ groups: LogGroupSummary[] }>("/api/logs/groups");
  const saved = useApi<{ queries: SavedQuery[] }>("/api/logs/queries");
  const history = useApi<{ history: QueryHistoryEntry[] }>("/api/logs/queries?history=1");
  const [groups, setGroups] = useState<string[]>(() => params.getAll("group"));
  const [relative, setRelative] = useState("1h");
  const [custom, setCustom] = useState<TimeRange>(null);
  const [query, setQuery] = useState(DEFAULT_QUERY);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [tab, setTab] = useState("logs");
  const [saving, setSaving] = useState<{ existing?: SavedQuery } | null>(null);
  const [deleting, setDeleting] = useState<SavedQuery | null>(null);
  const [editing, setEditing] = useState<SavedQuery | undefined>();

  const folders = [...new Set((saved.data?.queries ?? []).filter((q) => q.name.includes("/")).map((q) => q.name.slice(0, q.name.lastIndexOf("/"))))].sort();
  const byFolder = new Map<string, SavedQuery[]>();
  for (const q of saved.data?.queries ?? []) {
    const f = q.name.includes("/") ? q.name.slice(0, q.name.lastIndexOf("/")) : "";
    byFolder.set(f, [...(byFolder.get(f) ?? []), q]);
  }

  const execute = async () => {
    if (!groups.length) {
      setError({ title: "Select log groups", message: "Select at least one log group to query.", notImplemented: false });
      return;
    }
    const now = Date.now();
    const range = relative === "custom" ? rangeTimes(custom, now) : { start: now - (RELATIVE_RANGES.find((r) => r.value === relative)?.ms ?? 3_600_000), end: now };
    if (!range.start || !range.end) {
      setError({ title: "Choose a time range", message: "Choose the custom time range to query.", notImplemented: false });
      return;
    }
    setBusy(true);
    const done = await run(
      () => api<Omit<Result, "ranAt" | "stats">>("/api/logs/insights", { method: "POST", body: JSON.stringify({ groups, query, startTime: range.start! / 1000, endTime: range.end! / 1000 }) }),
      undefined,
      { inlineError: true },
    );
    setBusy(false);
    if (!done.ok) {
      setError(done.error);
      return;
    }
    setError(null);
    const stats = isStatsQuery(query);
    setResult({ ...done.value, ranAt: now, stats });
    setTab(stats ? "visualization" : "logs");
    void invalidate("/api/logs/queries");
  };

  const load = (q: { query: string; groups?: string[] }, s?: SavedQuery) => {
    setQuery(q.query);
    if (q.groups?.length) setGroups(q.groups);
    setEditing(s);
  };

  const stats = result?.statistics;
  return (
    <SpaceBetween size="l">
      <Header variant="h1" description="Query your log groups' events interactively with the Logs Insights query language.">
        Logs Insights
      </Header>
      <Grid gridDefinition={[{ colspan: { default: 12, l: 8 } }, { colspan: { default: 12, l: 4 } }]}>
        <SpaceBetween size="l">
          <Container>
            <SpaceBetween size="m">
              <SpaceBetween size="xs">
                <SegmentedControl
                  label="Time range"
                  selectedId={relative}
                  onChange={({ detail }) => setRelative(detail.selectedId)}
                  options={[...RELATIVE_RANGES.slice(0, 6).map((r) => ({ id: r.value, text: r.label })), { id: "custom", text: "Custom" }]}
                />
                {relative === "custom" && <TimeRangePicker value={custom} onChange={setCustom} allowClear={false} />}
              </SpaceBetween>
              <FormField label="Select log group(s)" description="Up to 50 log groups.">
                <Multiselect
                  statusType={groupsList.isLoading ? "loading" : "finished"}
                  selectedOptions={groups.map((g) => ({ value: g, label: g }))}
                  options={(groupsList.data?.groups ?? []).map((g) => ({ value: g.name, label: g.name }))}
                  filteringType="auto"
                  placeholder="Select log groups"
                  tokenLimit={5}
                  empty="No log groups"
                  onChange={({ detail }) => setGroups(detail.selectedOptions.map((o) => o.value!).slice(0, 50))}
                />
              </FormField>
              <CodeEditor ariaLabel="Query" value={query} onChange={setQuery} rows={8} />
              <SpaceBetween direction="horizontal" size="xs">
                <Button variant="primary" loading={busy} onClick={execute}>
                  Run query
                </Button>
                <Button onClick={() => setSaving({ existing: editing })}>Save</Button>
                <Button
                  onClick={() => {
                    setQuery(DEFAULT_QUERY);
                    setEditing(undefined);
                  }}
                >
                  Clear
                </Button>
                {editing && <Box color="text-body-secondary" padding={{ top: "xxs" }}>Editing saved query {editing.name}</Box>}
              </SpaceBetween>
            </SpaceBetween>
          </Container>
          <ActionErrorAlert error={error} />
          {result && (
            <Container
              header={
                <Header
                  variant="h2"
                  description={`${result.status === "Complete" ? "Showing" : result.status}: ${result.rows.length} of ${stats?.recordsMatched ?? result.rows.length} records matched · ${stats?.recordsScanned ?? "?"} records (${stats?.bytesScanned ?? 0} bytes) scanned · ran ${formatDate(new Date(result.ranAt).toISOString())}`}
                  actions={
                    <ButtonDropdown
                      disabled={!result.rows.length}
                      items={[
                        { id: "csv", text: "Download table (CSV)" },
                        { id: "json", text: "Download table (JSON)" },
                      ]}
                      onItemClick={({ detail }) =>
                        detail.id === "csv" ? downloadText("logs-insights-results.csv", rowsToCsv(result.rows)) : downloadText("logs-insights-results.json", JSON.stringify(result.rows, null, 2), "application/json")
                      }
                    >
                      Export results
                    </ButtonDropdown>
                  }
                >
                  Results
                </Header>
              }
            >
              <Tabs
                activeTabId={tab}
                onChange={({ detail }) => setTab(detail.activeTabId)}
                tabs={[
                  { id: "logs", label: "Logs", content: <ResultsTable rows={result.rows} header={undefined} /> },
                  { id: "visualization", label: "Visualization", content: <Visualization rows={result.rows} /> },
                ]}
              />
            </Container>
          )}
        </SpaceBetween>
        <Container header={<Header variant="h2">Queries</Header>}>
          <SpaceBetween size="m">
            <ExpandableSection headerText={`Saved queries (${saved.data?.queries.length ?? 0})`} defaultExpanded>
              {saved.isLoading ? (
                <StatusIndicator type="loading">Loading</StatusIndicator>
              ) : !saved.data?.queries.length ? (
                <Box color="text-body-secondary">No saved queries. Write a query and choose Save.</Box>
              ) : (
                <SpaceBetween size="xs">
                  {[...byFolder.entries()].sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b))).map(([folder, qs]) => {
                    const items = qs.map((q) => (
                      <SavedQueryItem
                        key={q.id}
                        q={q}
                        onLoad={() => load(q, q)}
                        onAction={(a) => {
                          if (a === "delete") setDeleting(q);
                          else if (a === "edit") {
                            load(q, q);
                            setSaving({ existing: q });
                          } else {
                            load(q);
                            setSaving({});
                          }
                        }}
                      />
                    ));
                    return folder ? (
                      <ExpandableSection key={folder} headerText={folder} variant="footer" defaultExpanded>
                        <SpaceBetween size="xxs">{items}</SpaceBetween>
                      </ExpandableSection>
                    ) : (
                      <SpaceBetween key="(none)" size="xxs">{items}</SpaceBetween>
                    );
                  })}
                </SpaceBetween>
              )}
            </ExpandableSection>
            <ExpandableSection headerText="Sample queries">
              <SpaceBetween size="xxs">
                {SAMPLES.map((s) => (
                  <Button key={s.name} variant="inline-link" onClick={() => load(s)}>
                    {s.name}
                  </Button>
                ))}
              </SpaceBetween>
            </ExpandableSection>
            <ExpandableSection headerText="History">
              {!history.data?.history.length ? (
                <Box color="text-body-secondary">No queries run yet.</Box>
              ) : (
                <SpaceBetween size="xs">
                  {history.data.history.slice(0, 20).map((h) => (
                    <Box key={h.id}>
                      <Button variant="inline-link" onClick={() => load({ query: h.query, groups: h.group ? [h.group] : undefined })}>
                        {h.query.split("\n")[0].slice(0, 60) || "(empty)"}
                      </Button>
                      <Box variant="small" color="text-body-secondary">
                        {formatDate(h.createdAt)} · {h.status ?? ""}
                      </Box>
                    </Box>
                  ))}
                </SpaceBetween>
              )}
            </ExpandableSection>
          </SpaceBetween>
        </Container>
      </Grid>
      {saving && (
        <SaveQueryModal
          query={query}
          groups={groups}
          existing={saving.existing}
          folders={folders}
          onDismiss={() => setSaving(null)}
          onSaved={async (q) => {
            setSaving(null);
            setEditing(q);
            await saved.mutate();
          }}
        />
      )}
      <ConfirmModal
        visible={Boolean(deleting)}
        title="Delete saved query"
        confirmLabel="Delete"
        onDismiss={() => setDeleting(null)}
        onConfirm={async () => {
          const q = deleting!;
          const done = await run(() => api(`/api/logs/queries?id=${encodeURIComponent(q.id)}`, { method: "DELETE" }), `The query ${q.name} was deleted.`);
          if (done.ok) {
            setDeleting(null);
            if (editing?.id === q.id) setEditing(undefined);
            await saved.mutate();
          }
        }}
      >
        <Box>The saved query {deleting?.name} will be deleted.</Box>
      </ConfirmModal>
    </SpaceBetween>
  );
}
