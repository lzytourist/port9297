"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Spinner from "@cloudscape-design/components/spinner";
import ConfirmModal from "@/components/ConfirmModal";
import { cwCrumbs, dashboardHref, metricsHref, RangeControls, type TimeZone } from "@/components/cloudwatch";
import { ROW_PX, SourceModal, WidgetContent, WidgetModal, widgetTitle } from "@/components/cloudwatch-dashboard";
import { invalidate, useApi, useInstance } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { dashboardBodyJson, dashboardNameError, formatRelative, GRID_COLUMNS, nextSlot, parseDashboardBody, parseRelative, settleLayout, type DashboardBody, type TimeRange, type Widget } from "@/lib/cloudwatch";

function DashboardLoader() {
  const params = useSearchParams();
  const name = params.get("name") ?? "";
  useBreadcrumbs(cwCrumbs("dashboards", { text: name, href: dashboardHref(name) }));
  const { data, error } = useApi<{ name: string; body: string }>(name ? `/api/cloudwatch/dashboard?name=${encodeURIComponent(name)}` : null, { revalidateOnFocus: false });
  if (error) return <Alert type="error" header="Couldn't load the dashboard">{error.message}</Alert>;
  if (!data) return <Spinner size="large" />;
  return <Dashboard key={`${name}:${data.body}`} name={name} initial={parseDashboardBody(data.body)} openAdd={params.get("add") === "1"} />;
}

type Box_ = { x: number; y: number; width: number; height: number };
interface Drag {
  index: number;
  mode: "move" | "resize";
  startX: number;
  startY: number;
  orig: Box_;
  cur: Box_;
}

function initialRange(b: DashboardBody): TimeRange {
  const rel = b.start ? parseRelative(b.start) : null;
  if (rel) return { type: "relative", minutes: rel };
  if (b.start && b.end && !Number.isNaN(Date.parse(b.start)) && !Number.isNaN(Date.parse(b.end))) return { type: "absolute", start: b.start, end: b.end };
  return { type: "relative", minutes: 180 };
}

function Dashboard({ name, initial, openAdd }: { name: string; initial: DashboardBody; openAdd: boolean }) {
  const router = useRouter();
  const { region } = useInstance();
  const run = useAction();
  const [body, setBody] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const [range, setRange] = useState<TimeRange>(() => initialRange(initial));
  const [tz, setTz] = useState<TimeZone>("utc");
  const [auto, setAuto] = useState(0);
  const [refreshKey, setRefreshKey] = useState(0);
  const [adding, setAdding] = useState(openAdd);
  const [editing, setEditing] = useState<number | null>(null);
  const [enlarged, setEnlarged] = useState<number | null>(null);
  const [source, setSource] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [naming, setNaming] = useState<"rename" | "saveas" | null>(null);
  const [newName, setNewName] = useState("");
  const [saving, setSaving] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const grid = useRef<HTMLDivElement>(null);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const change = (b: DashboardBody) => {
    setBody(b);
    setDirty(true);
  };
  const setWidgets = (widgets: Widget[]) => change({ ...body, widgets });
  const persistedBody = (): DashboardBody => ({
    ...body,
    start: range.type === "relative" ? formatRelative(range.minutes) : range.start,
    end: range.type === "absolute" ? range.end : undefined,
  });
  const save = async () => {
    setSaving(true);
    const r = await run(() => api("/api/cloudwatch/dashboards", { method: "POST", body: JSON.stringify({ name, body: dashboardBodyJson(persistedBody()) }) }), `Dashboard ${name} saved.`);
    setSaving(false);
    if (r.ok) {
      setDirty(false);
      await invalidate("/api/cloudwatch/dashboards");
    }
  };

  const onPointerDown = (e: React.PointerEvent, index: number, mode: Drag["mode"]) => {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const w = body.widgets[index];
    const orig = { x: w.x, y: w.y, width: w.width, height: w.height };
    setDrag({ index, mode, startX: e.clientX, startY: e.clientY, orig, cur: orig });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag || !grid.current) return;
    const col = grid.current.clientWidth / GRID_COLUMNS;
    const dx = Math.round((e.clientX - drag.startX) / col);
    const dy = Math.round((e.clientY - drag.startY) / ROW_PX);
    const o = drag.orig;
    const cur =
      drag.mode === "move"
        ? { ...o, x: Math.min(Math.max(0, o.x + dx), GRID_COLUMNS - o.width), y: Math.max(0, o.y + dy) }
        : { ...o, width: Math.min(Math.max(1, o.width + dx), GRID_COLUMNS - o.x), height: Math.max(1, o.height + dy) };
    if (cur.x !== drag.cur.x || cur.y !== drag.cur.y || cur.width !== drag.cur.width || cur.height !== drag.cur.height) setDrag({ ...drag, cur });
  };
  const onPointerUp = () => {
    if (!drag) return;
    const { index, cur, orig } = drag;
    setDrag(null);
    if (cur.x === orig.x && cur.y === orig.y && cur.width === orig.width && cur.height === orig.height) return;
    setWidgets(settleLayout(body.widgets.map((w, i) => (i === index ? ({ ...w, ...cur } as Widget) : w)), index));
  };

  const ctx = (w: Widget, extraHeight = 0) => ({ range, tz, periodOverride: body.periodOverride, refresh: auto, height: w.height * ROW_PX - (w.type === "text" ? 22 : 52) + extraHeight });
  const rows = Math.max(8, ...body.widgets.map((w, i) => (drag?.index === i ? drag.cur.y + drag.cur.height : w.y + w.height))) + 2;

  return (
    <SpaceBetween size="m">
      <Header
        variant="h1"
        description={
          <SpaceBetween size="xs">
            <RangeControls range={range} onRange={(r) => { setRange(r); setDirty(true); }} tz={tz} onTz={setTz} onRefresh={() => { setRefreshKey(refreshKey + 1); void invalidate("/api/cloudwatch/alarms"); }} autoRefresh={auto} onAutoRefresh={setAuto} />
            {dirty && <Box color="text-status-warning">You have unsaved changes.</Box>}
          </SpaceBetween>
        }
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="add-plus" onClick={() => setAdding(true)}>
              Add widget
            </Button>
            <ButtonDropdown
              items={[
                { id: "rename", text: "Rename dashboard" },
                { id: "saveas", text: "Save dashboard as..." },
                { id: "source", text: "View/edit source" },
                {
                  id: "period",
                  text: "Period override",
                  items: [
                    { id: "period:auto", text: "Auto: periods adjust to the time range", iconName: body.periodOverride !== "inherit" ? "check" : undefined },
                    { id: "period:inherit", text: "Do not override: use each widget's period", iconName: body.periodOverride === "inherit" ? "check" : undefined },
                  ],
                },
                { id: "delete", text: "Delete dashboard" },
              ]}
              onItemClick={({ detail }) => {
                if (detail.id === "rename" || detail.id === "saveas") {
                  setNewName(detail.id === "saveas" ? `${name}-copy` : name);
                  setNaming(detail.id);
                } else if (detail.id === "source") setSource(true);
                else if (detail.id === "delete") setDeleting(true);
                else if (detail.id.startsWith("period:")) change({ ...body, periodOverride: detail.id.slice(7) as "auto" | "inherit" });
              }}
            >
              Actions
            </ButtonDropdown>
            <Button variant="primary" disabled={!dirty} loading={saving} onClick={save}>
              Save
            </Button>
          </SpaceBetween>
        }
      >
        {name}
      </Header>
      {body.widgets.length === 0 ? (
        <Box textAlign="center" padding="xxl" color="text-body-secondary">
          <SpaceBetween size="s">
            <b>This dashboard is empty</b>
            <Box color="inherit">Add a widget to show metrics, alarms, logs or text.</Box>
            <Box>
              <Button onClick={() => setAdding(true)}>Add widget</Button>
            </Box>
          </SpaceBetween>
        </Box>
      ) : (
        <div
          ref={grid}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          style={{ display: "grid", gridTemplateColumns: `repeat(${GRID_COLUMNS}, minmax(0, 1fr))`, gridAutoRows: ROW_PX, gridTemplateRows: `repeat(${rows}, ${ROW_PX}px)`, gap: 0, position: "relative", userSelect: drag ? "none" : undefined }}
        >
          {body.widgets.map((w, i) => {
            const b = drag?.index === i ? drag.cur : w;
            const plain = w.type === "text" && w.background === "transparent";
            return (
              <div
                key={i}
                data-testid={`widget-${i}`}
                style={{
                  gridColumn: `${b.x + 1} / span ${b.width}`,
                  gridRow: `${b.y + 1} / span ${b.height}`,
                  padding: 4,
                  minWidth: 0,
                  zIndex: drag?.index === i ? 2 : 1,
                  opacity: drag?.index === i ? 0.85 : 1,
                }}
              >
                <WidgetFrame plain={plain}>
                  <div style={{ display: "flex", alignItems: "center", gap: 4, padding: "4px 8px 0 12px", ...(w.type === "text" ? { position: "absolute", top: 0, left: 0, right: 0, zIndex: 1 } : {}) }}>
                    <div onPointerDown={(e) => onPointerDown(e, i, "move")} style={{ flex: 1, minWidth: 0, cursor: "move", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: 700 }} title="Drag to move">
                      <Box variant="span" fontWeight="bold">
                        {widgetTitle(w) || "\u00a0"}
                      </Box>
                    </div>
                    <ButtonDropdown
                      variant="inline-icon"
                      ariaLabel={`Widget actions for ${widgetTitle(w) || `widget ${i + 1}`}`}
                      expandToViewport
                      items={[
                        { id: "enlarge", text: "Enlarge" },
                        { id: "edit", text: "Edit", disabled: w.type === "other" },
                        { id: "duplicate", text: "Duplicate" },
                        ...(w.type === "metric" ? [{ id: "metrics", text: "View in metrics" }] : []),
                        { id: "delete", text: "Delete" },
                      ]}
                      onItemClick={({ detail }) => {
                        if (detail.id === "enlarge") setEnlarged(i);
                        else if (detail.id === "edit") setEditing(i);
                        else if (detail.id === "duplicate") setWidgets([...body.widgets, { ...w, ...nextSlot(body.widgets, w.width, w.height) } as Widget]);
                        else if (detail.id === "metrics" && w.type === "metric") router.push(metricsHref(w.graph, range));
                        else if (detail.id === "delete") setWidgets(body.widgets.filter((_, j) => j !== i));
                      }}
                    />
                  </div>
                  <div key={refreshKey} style={{ flex: 1, minHeight: 0, overflow: "auto", padding: w.type === "text" ? "6px 36px 8px 12px" : "4px 12px 12px" }}>
                    <WidgetContent w={{ ...w, ...b } as Widget} ctx={ctx({ ...w, ...b } as Widget)} />
                  </div>
                  <div
                    onPointerDown={(e) => onPointerDown(e, i, "resize")}
                    aria-label="Drag to resize"
                    title="Drag to resize"
                    style={{ position: "absolute", right: 0, bottom: 0, width: 16, height: 16, cursor: "nwse-resize", background: "linear-gradient(135deg, transparent 50%, #8d99a8 50%, #8d99a8 60%, transparent 60%, transparent 70%, #8d99a8 70%, #8d99a8 80%, transparent 80%)" }}
                  />
                </WidgetFrame>
              </div>
            );
          })}
        </div>
      )}
      {(adding || editing !== null) && (
        <WidgetModal
          initial={editing !== null ? body.widgets[editing] : undefined}
          region={region}
          range={range}
          onDismiss={() => {
            setAdding(false);
            setEditing(null);
          }}
          onSave={(w) => {
            if (editing !== null) setWidgets(body.widgets.map((x, j) => (j === editing ? w : x)));
            else {
              const size = w.type === "text" ? { width: 6, height: 4 } : w.type === "alarm" ? { width: 12, height: 3 } : { width: 6, height: 6 };
              setWidgets([...body.widgets, { ...w, ...nextSlot(body.widgets, size.width, size.height) } as Widget]);
            }
            setAdding(false);
            setEditing(null);
          }}
        />
      )}
      {enlarged !== null && body.widgets[enlarged] && (
        <Modal visible size="max" header={widgetTitle(body.widgets[enlarged]) || "Widget"} onDismiss={() => setEnlarged(null)}>
          <WidgetContent w={body.widgets[enlarged]} ctx={{ ...ctx(body.widgets[enlarged]), height: 520 }} />
        </Modal>
      )}
      {source && (
        <SourceModal
          body={persistedBody()}
          onDismiss={() => setSource(false)}
          onApply={(b) => {
            change(b);
            setRange(initialRange(b));
            setSource(false);
          }}
        />
      )}
      {naming && (
        <FormModal
          title={naming === "rename" ? "Rename dashboard" : "Save dashboard as"}
          submitLabel={naming === "rename" ? "Rename" : "Save"}
          problem={dashboardNameError(newName) ?? (newName === name ? "Enter a different name." : null)}
          onDismiss={() => setNaming(null)}
          onSubmit={async (run2) => {
            const json = dashboardBodyJson(persistedBody());
            const r = await run2(
              async () => {
                await api("/api/cloudwatch/dashboards", { method: "POST", body: JSON.stringify({ name: newName, body: json, create: true }) });
                if (naming === "rename") await api("/api/cloudwatch/dashboards", { method: "DELETE", body: JSON.stringify({ names: [name] }) });
              },
              naming === "rename" ? `Renamed the dashboard to ${newName}.` : `Saved the dashboard as ${newName}.`,
              { inlineError: true, successPath: dashboardHref(newName) },
            );
            if (r.ok) {
              setDirty(false);
              await invalidate("/api/cloudwatch/dashboards");
              router.replace(dashboardHref(newName));
            }
            return r;
          }}
        >
          <FormField label="Dashboard name" constraintText="Letters, numbers, hyphens (-) and underscores (_).">
            <Input value={newName} autoFocus onChange={({ detail }) => setNewName(detail.value)} />
          </FormField>
        </FormModal>
      )}
      <ConfirmModal
        visible={deleting}
        title="Delete dashboard"
        confirmLabel="Delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const r = await run(() => api("/api/cloudwatch/dashboards", { method: "DELETE", body: JSON.stringify({ names: [name] }) }), `Successfully deleted dashboard ${name}.`, { successPath: "/cloudwatch/dashboards" });
          setDeleting(false);
          if (r.ok) {
            setDirty(false);
            await invalidate("/api/cloudwatch/dashboards");
            router.push("/cloudwatch/dashboards");
          }
        }}
      >
        <Box>
          Delete <b>{name}</b>? You can&apos;t undo this.
        </Box>
      </ConfirmModal>
    </SpaceBetween>
  );
}

/** A widget's box: a Cloudscape container (so it follows light and dark mode), or nothing for transparent text. */
function WidgetFrame({ plain, children }: { plain: boolean; children: React.ReactNode }) {
  const inner = <div style={{ height: "100%", display: "flex", flexDirection: "column", position: "relative", overflow: "hidden" }}>{children}</div>;
  if (plain) return <div style={{ height: "100%" }}>{inner}</div>;
  return (
    <Container fitHeight disableContentPaddings>
      {inner}
    </Container>
  );
}

export default function DashboardPage() {
  return (
    <Suspense>
      <DashboardLoader />
    </Suspense>
  );
}
