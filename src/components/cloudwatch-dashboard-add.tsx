"use client";

import { useState } from "react";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import FormField from "@cloudscape-design/components/form-field";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Tiles from "@cloudscape-design/components/tiles";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { dashboardBodyJson, dashboardNameError, nextSlot, parseDashboardBody, VIEWS, type Graph, type View } from "@/lib/cloudwatch";

/** Actions > Add to dashboard: an existing dashboard or a new one, with the widget type and title. */
export function AddToDashboardModal({ graph, region, onDismiss }: { graph: Graph; region: string; onDismiss: () => void }) {
  const run = useAction();
  const { data } = useApi<{ dashboards: { name: string }[] }>("/api/cloudwatch/dashboards");
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [dashboard, setDashboard] = useState("");
  const [newName, setNewName] = useState("");
  const [view, setView] = useState<View>(graph.view);
  const [title, setTitle] = useState(graph.title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const target = mode === "new" || !data?.dashboards.length ? newName : dashboard;
  const problem = mode === "new" || !data?.dashboards.length ? dashboardNameError(newName) : dashboard ? null : "Choose a dashboard.";
  const add = async () => {
    setBusy(true);
    const r = await run(
      async () => {
        const creating = mode === "new" || !data?.dashboards.length;
        const current = creating ? '{"widgets":[]}' : (await api<{ body: string }>(`/api/cloudwatch/dashboard?name=${encodeURIComponent(target)}`)).body;
        const body = parseDashboardBody(current);
        body.widgets.push({ type: "metric", ...nextSlot(body.widgets, 6, 6), graph: { ...graph, view, title }, region });
        await api("/api/cloudwatch/dashboards", { method: "POST", body: JSON.stringify({ name: target, body: dashboardBodyJson(body), create: creating }) });
      },
      `Added the graph to dashboard ${target}.`,
      { inlineError: true },
    );
    setBusy(false);
    if (!r.ok) return setError(r.error);
    await invalidate("/api/cloudwatch/dashboards");
    await invalidate("/api/cloudwatch/dashboard");
    onDismiss();
  };
  return (
    <Modal
      visible
      header="Add to dashboard"
      size="medium"
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} disabled={Boolean(problem)} onClick={add}>
              Add to dashboard
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="l">
        {data?.dashboards.length ? (
          <RadioGroup
            value={mode}
            onChange={({ detail }) => setMode(detail.value as typeof mode)}
            items={[
              { value: "existing", label: "Select a dashboard" },
              { value: "new", label: "Create new" },
            ]}
          />
        ) : null}
        {mode === "existing" && data?.dashboards.length ? (
          <FormField label="Dashboard">
            <Select selectedOption={dashboard ? { value: dashboard, label: dashboard } : null} placeholder="Choose a dashboard" filteringType="auto" options={data.dashboards.map((d) => ({ value: d.name, label: d.name }))} onChange={({ detail }) => setDashboard(detail.selectedOption.value!)} />
          </FormField>
        ) : (
          <FormField label="New dashboard name" constraintText="Letters, numbers, hyphens (-) and underscores (_), up to 255 characters." errorText={newName ? dashboardNameError(newName) : undefined}>
            <Input value={newName} onChange={({ detail }) => setNewName(detail.value)} />
          </FormField>
        )}
        <FormField label="Widget type">
          <Tiles value={view} onChange={({ detail }) => setView(detail.value as View)} items={VIEWS.map((v) => ({ value: v.value, label: v.label }))} columns={3} />
        </FormField>
        <FormField label="Customize widget title">
          <Input value={title} onChange={({ detail }) => setTitle(detail.value)} />
        </FormField>
        <ActionErrorAlert error={error} />
        {target && !problem && <Box color="text-body-secondary">The widget goes at the bottom of {target}. Open the dashboard to move or resize it.</Box>}
      </SpaceBetween>
    </Modal>
  );
}
