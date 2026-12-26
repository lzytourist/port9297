"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { AddToDashboardModal } from "@/components/cloudwatch-dashboard-add";
import { MetricsTabs } from "@/components/cloudwatch-metrics";
import { cwCrumbs, decodeState, encodeState, GraphView, metricsHref, RangeControls, useMetricData, type TimeZone } from "@/components/cloudwatch";
import { useInstance } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs, usePageChrome } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { emptyGraph, resolveRange, type Graph, type TimeRange } from "@/lib/cloudwatch";

function AllMetrics() {
  useBreadcrumbs(cwCrumbs("metrics"));
  const params = useSearchParams();
  const router = useRouter();
  const { region } = useInstance();
  const { flash } = usePageChrome();
  const run = useAction();
  const shared = decodeState<{ graph: Graph; range?: TimeRange }>(params.get("graph"));
  const [graph, setGraph] = useState<Graph>(shared?.graph ?? emptyGraph());
  const [range, setRange] = useState<TimeRange>(shared?.range ?? { type: "relative", minutes: 180 });
  const [tz, setTz] = useState<TimeZone>("utc");
  const [auto, setAuto] = useState(0);
  const [editingTitle, setEditingTitle] = useState(false);
  const [adding, setAdding] = useState(false);
  const { data, isLoading, error, mutate } = useMetricData(graph.rows, range, { refreshInterval: auto });
  const download = async () => {
    const { start, end } = resolveRange(range);
    const r = await run(() => api<{ png: string }>("/api/cloudwatch/widget-image", { method: "POST", body: JSON.stringify({ graph, start: start.toISOString(), end: end.toISOString() }) }));
    if (!r.ok) return;
    const a = document.createElement("a");
    a.href = `data:image/png;base64,${r.value.png}`;
    a.download = `${graph.title || "graph"}.png`;
    a.click();
  };
  const share = async () => {
    const url = `${window.location.origin}${metricsHref(graph, range)}`;
    await navigator.clipboard?.writeText(url).catch(() => undefined);
    flash({ type: "success", content: "Copied a link to this graph. Anyone with access to this console and emulator can open it." });
  };
  return (
    <SpaceBetween size="l">
      <Container
        header={
          <Header
            variant="h1"
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <ButtonDropdown
                  items={[
                    { id: "dashboard", text: "Add to dashboard", disabled: !graph.rows.length },
                    { id: "alarm", text: "Create alarm", disabled: !graph.rows.length },
                    { id: "png", text: "Download as PNG", disabled: !graph.rows.length },
                    { id: "share", text: "Share", disabled: !graph.rows.length },
                    { id: "clear", text: "Clear graph", disabled: !graph.rows.length },
                  ]}
                  onItemClick={({ detail }) => {
                    if (detail.id === "dashboard") setAdding(true);
                    else if (detail.id === "alarm") router.push(`/cloudwatch/alarms/create?graph=${encodeState({ graph })}`);
                    else if (detail.id === "png") void download();
                    else if (detail.id === "share") void share();
                    else if (detail.id === "clear") setGraph(emptyGraph());
                  }}
                >
                  Actions
                </ButtonDropdown>
              </SpaceBetween>
            }
            description={<RangeControls range={range} onRange={setRange} tz={tz} onTz={setTz} onRefresh={() => mutate()} autoRefresh={auto} onAutoRefresh={setAuto} />}
          >
            {editingTitle ? (
              <SpaceBetween direction="horizontal" size="xs">
                <Input value={graph.title} autoFocus ariaLabel="Graph title" onChange={({ detail }) => setGraph({ ...graph, title: detail.value })} onKeyDown={({ detail }) => detail.key === "Enter" && setEditingTitle(false)} />
                <Button onClick={() => setEditingTitle(false)}>Apply</Button>
              </SpaceBetween>
            ) : (
              <SpaceBetween direction="horizontal" size="xxs" alignItems="center">
                <span>{graph.title || "Untitled graph"}</span>
                <Button variant="icon" iconName="edit" ariaLabel="Rename graph" onClick={() => setEditingTitle(true)} />
              </SpaceBetween>
            )}
          </Header>
        }
      >
        <GraphView graph={graph} series={data?.series} range={range} tz={tz} loading={isLoading} error={error?.message} height={300} />
        {data?.messages.length ? <Box color="text-status-warning" fontSize="body-s">{data.messages.join(" ")}</Box> : null}
      </Container>
      <MetricsTabs graph={graph} onChange={setGraph} series={data?.series} region={region} />
      {adding && <AddToDashboardModal graph={graph} region={region} onDismiss={() => setAdding(false)} />}
    </SpaceBetween>
  );
}

export default function MetricsPage() {
  return (
    <Suspense>
      <AllMetrics />
    </Suspense>
  );
}
