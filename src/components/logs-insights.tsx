"use client";

import { useState } from "react";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Autosuggest from "@cloudscape-design/components/autosuggest";
import BarChart from "@cloudscape-design/components/bar-chart";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import FormField from "@cloudscape-design/components/form-field";
import Input from "@cloudscape-design/components/input";
import LineChart from "@cloudscape-design/components/line-chart";
import Link from "@cloudscape-design/components/link";
import Modal from "@cloudscape-design/components/modal";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { savedQueryNameError, type SavedQuery } from "@/lib/logs";

export type Row = Record<string, string>;

export const columnsOf = (rows: Row[]) => {
  const cols: string[] = [];
  for (const r of rows) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k);
  return cols;
};

/** The "Logs" results tab: every field the query returned, paged. */
export function ResultsTable({ rows, header }: { rows: Row[]; header: React.ReactNode }) {
  const columns = columnsOf(rows);
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount } = useCollection(rows, {
    filtering: { empty: <Box textAlign="center">No records</Box>, noMatch: <Box textAlign="center">No records match</Box> },
    pagination: { pageSize: 50 },
  });
  return (
    <Table
      {...collectionProps}
      items={items}
      header={header}
      variant="embedded"
      wrapLines
      resizableColumns
      filter={<TextFilter {...filterProps} filteringPlaceholder="Filter results" countText={`${filteredItemsCount} matches`} />}
      pagination={<Pagination {...paginationProps} />}
      columnDefinitions={[
        { id: "#", header: "#", width: 70, cell: (r) => rows.indexOf(r) + 1 },
        ...columns.map((c) => ({ id: c, header: c, cell: (r: Row) => (c === "@message" ? <code style={{ whiteSpace: "pre-wrap" }}>{r[c]}</code> : (r[c] ?? "")) })),
      ]}
    />
  );
}

const isNumber = (v: string | undefined) => v !== undefined && v !== "" && Number.isFinite(Number(v));

/**
 * The "Visualization" tab, for stats queries. With a bin() time field the results are a line
 * chart over time, otherwise a bar chart of each group's values.
 */
export function Visualization({ rows }: { rows: Row[] }) {
  const columns = columnsOf(rows);
  const numeric = columns.filter((c) => rows.every((r) => r[c] === undefined || isNumber(r[c])) && !c.startsWith("bin("));
  const time = columns.find((c) => c.startsWith("bin(")) ?? columns.find((c) => c === "@timestamp");
  const groups = columns.filter((c) => c !== time && !numeric.includes(c));
  if (!rows.length || !numeric.length) {
    return <Box textAlign="center" padding="l" color="text-body-secondary">Visualizations need a stats query that returns at least one numeric value, such as stats count(*) by bin(5m).</Box>;
  }
  const label = (r: Row) => groups.map((g) => r[g]).join(" / ") || "All";
  if (time) {
    // One line per metric, and per group when the stats are grouped by more than time.
    const keys = [...new Set(rows.map(label))].slice(0, 8);
    const series = numeric.flatMap((n) =>
      keys.map((k) => ({
        type: "line" as const,
        title: groups.length ? `${n} (${k})` : n,
        data: rows
          .filter((r) => label(r) === k && isNumber(r[n]))
          .map((r) => ({ x: new Date(r[time].replace(" ", "T") + (r[time].endsWith("Z") ? "" : "Z")), y: Number(r[n]) }))
          .sort((a, b) => a.x.getTime() - b.x.getTime()),
      })),
    );
    return (
      <LineChart
        series={series.slice(0, 8)}
        xScaleType="time"
        height={220}
        hideFilter
        xTitle={time}
        ariaLabel="Query results over time"
        i18nStrings={{ xTickFormatter: (d) => d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) }}
        empty={<Box textAlign="center">No data</Box>}
      />
    );
  }
  const data = rows.slice(0, 50);
  return (
    <BarChart
      series={numeric.slice(0, 8).map((n) => ({ type: "bar" as const, title: n, data: data.map((r) => ({ x: label(r), y: Number(r[n] ?? 0) })) }))}
      xScaleType="categorical"
      height={220}
      hideFilter
      xTitle={groups.join(", ") || undefined}
      ariaLabel="Query results"
      empty={<Box textAlign="center">No data</Box>}
    />
  );
}

/** "Save query": a name and an optional folder ("folder/name"); with `existing`, edits it. */
export function SaveQueryModal({
  query,
  groups,
  existing,
  folders,
  onDismiss,
  onSaved,
}: {
  query: string;
  groups: string[];
  existing?: SavedQuery;
  folders: string[];
  onDismiss: () => void;
  onSaved: (q: SavedQuery) => void;
}) {
  const run = useAction();
  const parts = (existing?.name ?? "").split("/");
  const [name, setName] = useState(parts.pop() ?? "");
  const [folder, setFolder] = useState(parts.join("/"));
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const full = folder.trim() ? `${folder.trim().replace(/\/+$/, "")}/${name.trim()}` : name.trim();
  const problem = !name.trim() ? "Enter a query name." : savedQueryNameError(full);
  return (
    <Modal
      visible
      onDismiss={onDismiss}
      header={existing ? "Edit saved query" : "Save query"}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                const body = { id: existing?.id, name: full, query, groups };
                const done = await run(() => api<{ id: string }>("/api/logs/queries", { method: "POST", body: JSON.stringify(body) }), `The query ${full} was saved.`, { inlineError: true });
                if (done.ok) onSaved({ ...body, id: done.value.id });
                else setError(done.error);
              }}
            >
              Save
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <FormField label="Query name" errorText={touched ? problem : undefined}>
          <Input value={name} onChange={({ detail }) => setName(detail.value)} />
        </FormField>
        <FormField label={<>Folder - <i>optional</i></>} description="Choose a folder or type a new one. Use / for folders inside folders.">
          <Autosuggest
            value={folder}
            onChange={({ detail }) => setFolder(detail.value)}
            options={folders.map((f) => ({ value: f }))}
            enteredTextLabel={(v) => `Create new: "${v}"`}
            placeholder="No folder"
            empty="No folders"
          />
        </FormField>
        <FormField label="Log groups" description="Saved with the query, and selected again when you load it.">
          <Box>{groups.join(", ") || "-"}</Box>
        </FormField>
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Modal>
  );
}

/** One saved query in the Queries panel: load it by name, Actions: Edit, Save as, Delete. */
export function SavedQueryItem({ q, onLoad, onAction }: { q: SavedQuery; onLoad: () => void; onAction: (a: "edit" | "save-as" | "delete") => void }) {
  return (
    <SpaceBetween direction="horizontal" size="xs" alignItems="center">
      <Link onFollow={(e) => { e.preventDefault(); onLoad(); }} href="#">
        {q.name.split("/").pop()}
      </Link>
      <ButtonDropdown
        variant="inline-icon"
        ariaLabel={`Actions for ${q.name}`}
        items={[
          { id: "edit", text: "Edit" },
          { id: "save-as", text: "Save as" },
          { id: "delete", text: "Delete" },
        ]}
        onItemClick={({ detail }) => onAction(detail.id as "edit" | "save-as" | "delete")}
      />
    </SpaceBetween>
  );
}

