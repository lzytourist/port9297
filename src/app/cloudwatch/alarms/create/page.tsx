"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import KeyValuePairs from "@cloudscape-design/components/key-value-pairs";
import Modal from "@cloudscape-design/components/modal";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Spinner from "@cloudscape-design/components/spinner";
import Textarea from "@cloudscape-design/components/textarea";
import Tiles from "@cloudscape-design/components/tiles";
import Wizard from "@cloudscape-design/components/wizard";
import { ActionsEditor, ActionsSummary, TagsStep } from "@/components/cloudwatch-alarms";
import { MetricsTabs } from "@/components/cloudwatch-metrics";
import { alarmHref, cwCrumbs, decodeState, GraphView, refreshAlarms, useMetricData, type TimeZone } from "@/components/cloudwatch";
import { useApi, useInstance } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import {
  actionsError,
  alarmNameError,
  alarmPeriod,
  BAND_COMPARISONS,
  COMPARISONS,
  conditionText,
  defaultMetricAlarmForm,
  descriptionError,
  emptyGraph,
  isExtendedStatistic,
  isInsightsQuery,
  metricStepError,
  MISSING_DATA,
  nextId,
  PERIODS,
  periodLabel,
  STATISTICS,
  tagsError,
  type Graph,
  type GraphRow,
  type MetricAlarmForm,
  type TimeRange,
} from "@/lib/cloudwatch";
import type { AlarmDetails } from "@/server/services/cloudwatch";

type MetricRow = Extract<GraphRow, { kind: "metric" }>;
const RANGE: TimeRange = { type: "relative", minutes: 180 };

/** The rows the wizard graphs: the alarm's rows, plus the band when it uses anomaly detection. */
function previewRows(f: MetricAlarmForm): GraphRow[] {
  if (f.thresholdType !== "anomaly" || !f.returnId) return f.rows.map((r) => ({ ...r, visible: r.id === f.returnId }));
  const id = nextId(f.rows, "ad");
  return [...f.rows.map((r) => ({ ...r, visible: r.id === f.returnId })), { kind: "expression", id, expression: `ANOMALY_DETECTION_BAND(${f.returnId}, ${f.bandWidth})`, label: "Expected", visible: true, yAxis: "left" }];
}

function fromDetails(a: AlarmDetails, copy: boolean): MetricAlarmForm {
  const s = a.metricAlarm!;
  return {
    ...defaultMetricAlarmForm(),
    name: copy ? `Copy of ${a.name}` : a.name,
    description: a.description,
    rows: s.rows,
    returnId: s.returnId,
    thresholdType: s.thresholdType,
    comparison: s.comparison,
    threshold: s.threshold ?? NaN,
    bandWidth: s.bandWidth,
    evaluationPeriods: s.evaluationPeriods,
    datapointsToAlarm: s.datapointsToAlarm,
    missing: s.missing,
    lowSample: s.lowSample,
    actions: a.actions,
    actionsEnabled: a.actionsEnabled,
    tags: copy ? a.tags : [],
  };
}

function CreateAlarm() {
  const params = useSearchParams();
  const editName = params.get("edit");
  const copyName = params.get("copy");
  const source = editName ?? copyName;
  useBreadcrumbs(cwCrumbs("alarms", { text: editName ? "Edit alarm" : "Create alarm", href: "#" }));
  const { data: existing, error: loadError } = useApi<AlarmDetails>(source ? `/api/cloudwatch/alarm?name=${encodeURIComponent(source)}` : null);
  if (source && loadError) return <Alert type="error" header="Couldn't load the alarm">{loadError.message}</Alert>;
  if (source && !existing) return <Spinner size="large" />;
  if (existing && !existing.metricAlarm) return <Alert type="error">{source} isn&apos;t a metric alarm.</Alert>;
  return <AlarmWizard initial={existing ? fromDetails(existing, Boolean(copyName)) : fromGraphLink(params.get("graph"))} editName={editName} />;
}

/** A graph sent from All metrics ("Create alarm"): its rows, watching the first visible one. */
function fromGraphLink(param: string | null): MetricAlarmForm {
  const shared = decodeState<{ graph: Graph }>(param);
  if (!shared?.graph) return defaultMetricAlarmForm();
  const band = (r: GraphRow) => r.kind === "expression" && /ANOMALY_DETECTION_BAND/i.test(r.expression);
  const rows = shared.graph.rows.filter((r) => !band(r));
  const watch = rows.find((r) => r.visible) ?? rows[0];
  const hasBand = shared.graph.rows.some(band);
  return { ...defaultMetricAlarmForm(), rows, returnId: watch?.id ?? "", thresholdType: hasBand ? "anomaly" : "static", comparison: hasBand ? "LessThanLowerOrGreaterThanUpperThreshold" : "GreaterThanThreshold" };
}

function AlarmWizard({ initial, editName }: { initial: MetricAlarmForm; editName: string | null }) {
  const router = useRouter();
  const { region } = useInstance();
  const run = useAction();
  const [form, setForm] = useState<MetricAlarmForm>(initial);
  const [step, setStep] = useState(0);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [tried, setTried] = useState<Set<number>>(new Set());

  const set = (patch: Partial<MetricAlarmForm>) => setForm({ ...form, ...patch });
  const watched = form.rows.find((r) => r.id === form.returnId);
  const single = watched?.kind === "metric" && form.rows.length === 1 ? watched : null;
  const setWatched = (patch: Partial<MetricRow>) => set({ rows: form.rows.map((r) => (r.id === form.returnId ? ({ ...r, ...patch } as GraphRow) : r)) });
  const stepErrors = [
    () => metricStepError(form),
    () => actionsError(form.actions),
    () => alarmNameError(form.name) ?? descriptionError(form.description) ?? tagsError(form.tags),
    () => null,
  ];
  const period = alarmPeriod(form);
  const isBand = form.thresholdType === "anomaly";
  const subject = watched ? (watched.kind === "metric" ? watched.metricName : watched.label || watched.id) : "";
  const submit = async () => {
    for (let i = 0; i < 3; i++)
      if (stepErrors[i]()) {
        setTried(new Set([0, 1, 2]));
        return setStep(i);
      }
    setBusy(true);
    const r = await run(() => api("/api/cloudwatch/alarms", { method: "POST", body: JSON.stringify({ type: "metric", form, update: Boolean(editName) }) }), editName ? `Successfully updated alarm ${form.name}.` : `Successfully created alarm ${form.name}.`, { inlineError: true, successPath: alarmHref(form.name) });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    await refreshAlarms();
    router.push(alarmHref(form.name));
  };

  return (
    <>
      <Wizard
        activeStepIndex={step}
        isLoadingNextStep={busy}
        onCancel={() => router.push(editName ? alarmHref(editName) : "/cloudwatch/alarms")}
        onSubmit={submit}
        onNavigate={({ detail }) => {
          if (detail.requestedStepIndex > step) {
            for (let i = step; i < detail.requestedStepIndex; i++) {
              if (stepErrors[i]()) {
                setTried(new Set([...tried, i]));
                return setStep(i);
              }
            }
          }
          setStep(detail.requestedStepIndex);
        }}
        submitButtonText={editName ? "Update alarm" : "Create alarm"}
        i18nStrings={{
          stepNumberLabel: (n) => `Step ${n}`,
          collapsedStepsLabel: (n, total) => `Step ${n} of ${total}`,
          navigationAriaLabel: "Steps",
          cancelButton: "Cancel",
          previousButton: "Previous",
          nextButton: "Next",
          optional: "optional",
        }}
        steps={[
          {
            title: "Specify metric and conditions",
            errorText: tried.has(0) ? (stepErrors[0]() ?? undefined) : undefined,
            content: (
              <SpaceBetween size="l">
                <Container header={<Header variant="h2" actions={<Button onClick={() => setPicking(true)}>{form.rows.length ? "Edit" : "Select metric"}</Button>}>Metric</Header>}>
                  {form.rows.length ? (
                    <SpaceBetween size="l">
                      <PreviewGraph form={form} />
                      {single ? (
                        <ColumnLayout columns={2}>
                          <KeyValuePairs
                            items={[
                              { label: "Namespace", value: single.namespace },
                              { label: "Metric name", value: single.metricName },
                              ...single.dimensions.map((d) => ({ label: d.name, value: d.value })),
                            ]}
                          />
                          <SpaceBetween size="m">
                            <FormField label="Statistic">
                              <Select selectedOption={{ value: single.stat, label: single.stat }} filteringType="auto" options={[...new Set([...STATISTICS, single.stat])].map((s) => ({ value: s, label: s }))} onChange={({ detail }) => setWatched({ stat: detail.selectedOption.value! })} />
                            </FormField>
                            <FormField label="Period">
                              <Select selectedOption={{ value: String(single.period), label: periodLabel(single.period) }} options={PERIODS.map((p) => ({ value: String(p.value), label: p.label }))} onChange={({ detail }) => setWatched({ period: Number(detail.selectedOption.value) })} />
                            </FormField>
                          </SpaceBetween>
                        </ColumnLayout>
                      ) : (
                        <KeyValuePairs
                          columns={2}
                          items={[
                            { label: "Alarm on", value: watched ? `${watched.id}: ${watched.kind === "metric" ? `${watched.namespace} ${watched.metricName}` : watched.expression}` : "-" },
                            { label: "Metrics and expressions", value: form.rows.map((r) => r.id).join(", ") },
                            { label: "Period", value: periodLabel(period) },
                          ]}
                        />
                      )}
                    </SpaceBetween>
                  ) : (
                    <Box color="text-body-secondary">Choose the metric, metric math expression or Metrics Insights query the alarm watches.</Box>
                  )}
                </Container>
                {form.rows.length > 0 && (
                  <Container header={<Header variant="h2">Conditions</Header>}>
                    <SpaceBetween size="l">
                      <FormField label="Threshold type">
                        <Tiles
                          value={form.thresholdType}
                          onChange={({ detail }) => set({ thresholdType: detail.value as "static" | "anomaly", comparison: detail.value === "anomaly" ? "LessThanLowerOrGreaterThanUpperThreshold" : "GreaterThanThreshold" })}
                          items={[
                            { value: "static", label: "Static", description: "Use a value as a threshold" },
                            { value: "anomaly", label: "Anomaly detection", description: "Use a band as a threshold", disabled: watched?.kind === "expression" && isInsightsQuery(watched.expression) },
                          ]}
                        />
                      </FormField>
                      {isBand ? (
                        <>
                          <FormField label={`Whenever ${subject} is...`} description="Define the alarm condition.">
                            <RadioGroup value={form.comparison} onChange={({ detail }) => set({ comparison: detail.value })} items={BAND_COMPARISONS.map((c) => ({ value: c.value, label: c.label }))} />
                          </FormField>
                          <FormField label="Anomaly detection threshold" description="Based on a standard deviation. Higher number means thicker band, lower number means thinner band." constraintText="Must be a positive number.">
                            <Input type="number" value={String(form.bandWidth)} onChange={({ detail }) => set({ bandWidth: Number(detail.value) })} />
                          </FormField>
                        </>
                      ) : (
                        <>
                          <FormField label={`Whenever ${subject} is...`} description="Define the alarm condition.">
                            <RadioGroup value={form.comparison} onChange={({ detail }) => set({ comparison: detail.value })} items={COMPARISONS.map((c) => ({ value: c.value, label: `${c.label} ${c.symbol}`, description: `${c.symbol} threshold` }))} />
                          </FormField>
                          <FormField label="than..." description="Define the threshold value." constraintText="Must be a number.">
                            <Input type="number" value={Number.isFinite(form.threshold) ? String(form.threshold) : ""} onChange={({ detail }) => set({ threshold: detail.value === "" ? NaN : Number(detail.value) })} />
                          </FormField>
                        </>
                      )}
                      <ExpandableSection headerText="Additional configuration">
                        <SpaceBetween size="l">
                          <FormField label="Datapoints to alarm" description="Define the number of datapoints within the evaluation period that must be breaching to cause the alarm to go to ALARM state.">
                            <SpaceBetween direction="horizontal" size="xs" alignItems="center">
                              <Input type="number" ariaLabel="Datapoints to alarm" value={String(form.datapointsToAlarm)} onChange={({ detail }) => set({ datapointsToAlarm: Number(detail.value) })} />
                              <Box>out of</Box>
                              <Input type="number" ariaLabel="Evaluation periods" value={String(form.evaluationPeriods)} onChange={({ detail }) => set({ evaluationPeriods: Number(detail.value) })} />
                            </SpaceBetween>
                          </FormField>
                          <FormField label="Missing data treatment" description="How to treat missing data when evaluating the alarm.">
                            <Select selectedOption={MISSING_DATA.find((m) => m.value === form.missing)!} options={MISSING_DATA} onChange={({ detail }) => set({ missing: detail.selectedOption.value! })} />
                          </FormField>
                          {single && isExtendedStatistic(single.stat) && (
                            <FormField label="Percentiles with low samples" description="When there are too few datapoints to calculate the percentile statistically.">
                              <RadioGroup
                                value={form.lowSample}
                                onChange={({ detail }) => set({ lowSample: detail.value as "evaluate" | "ignore" })}
                                items={[
                                  { value: "evaluate", label: "evaluate", description: "Evaluate the alarm state anyway" },
                                  { value: "ignore", label: "ignore (maintain the alarm state)", description: "Keep the current state" },
                                ]}
                              />
                            </FormField>
                          )}
                        </SpaceBetween>
                      </ExpandableSection>
                    </SpaceBetween>
                  </Container>
                )}
              </SpaceBetween>
            ),
          },
          {
            title: "Configure actions",
            isOptional: true,
            errorText: tried.has(1) ? (stepErrors[1]() ?? undefined) : undefined,
            content: <ActionsEditor actions={form.actions} onChange={(actions) => set({ actions })} kinds={single?.dimensions.some((d) => d.name === "InstanceId") ? ["sns", "lambda", "ec2"] : ["sns", "lambda"]} ec2Hint="The action applies to the instance in the metric's InstanceId dimension." />,
          },
          {
            title: "Add name and description",
            errorText: tried.has(2) ? (stepErrors[2]() ?? undefined) : undefined,
            content: (
              <SpaceBetween size="l">
                <Container header={<Header variant="h2">Name and description</Header>}>
                  <SpaceBetween size="l">
                    <FormField label="Alarm name" constraintText={editName ? "You can't change the name of an existing alarm." : "Up to 255 characters."} errorText={tried.has(2) ? alarmNameError(form.name) : undefined}>
                      <Input value={form.name} disabled={Boolean(editName)} onChange={({ detail }) => set({ name: detail.value })} />
                    </FormField>
                    <FormField label="Alarm description - optional" description="Markdown formatting is applied in the alarm details." constraintText={`Up to 1024 characters (${form.description.length}/1024).`} errorText={descriptionError(form.description)}>
                      <Textarea value={form.description} rows={5} onChange={({ detail }) => set({ description: detail.value })} />
                    </FormField>
                  </SpaceBetween>
                </Container>
                {!editName && <TagsStep tags={form.tags} onChange={(tags) => set({ tags })} />}
              </SpaceBetween>
            ),
          },
          {
            title: "Preview and create",
            content: (
              <SpaceBetween size="l">
                <Container header={<Header variant="h2" actions={<Button onClick={() => setStep(0)}>Edit</Button>}>Step 1: Specify metric and conditions</Header>}>
                  <SpaceBetween size="l">
                    <PreviewGraph form={form} />
                    <KeyValuePairs
                      columns={3}
                      items={[
                        { label: "Conditions", value: conditionText({ subject, comparison: form.comparison, threshold: form.threshold, evaluationPeriods: form.evaluationPeriods, datapointsToAlarm: form.datapointsToAlarm, periodSeconds: period }) },
                        { label: "Threshold type", value: isBand ? `Anomaly detection (band width ${form.bandWidth})` : "Static" },
                        { label: "Period", value: periodLabel(period) },
                        { label: "Datapoints to alarm", value: `${form.datapointsToAlarm} out of ${form.evaluationPeriods}` },
                        { label: "Missing data treatment", value: MISSING_DATA.find((m) => m.value === form.missing)?.label },
                      ]}
                    />
                  </SpaceBetween>
                </Container>
                <Container header={<Header variant="h2" actions={<Button onClick={() => setStep(1)}>Edit</Button>}>Step 2: Configure actions</Header>}>
                  <ActionsSummary actions={form.actions} enabled={form.actionsEnabled} />
                </Container>
                <Container header={<Header variant="h2" actions={<Button onClick={() => setStep(2)}>Edit</Button>}>Step 3: Add name and description</Header>}>
                  <KeyValuePairs
                    columns={2}
                    items={[
                      { label: "Name", value: form.name },
                      { label: "Description", value: form.description || "-" },
                      ...(editName ? [] : [{ label: "Tags", value: form.tags.length ? form.tags.map((t) => `${t.key}=${t.value}`).join(", ") : "-" }]),
                    ]}
                  />
                </Container>
                <ActionErrorAlert error={error} />
              </SpaceBetween>
            ),
          },
        ]}
      />
      {picking && (
        <SelectMetricModal
          region={region}
          form={form}
          onDismiss={() => setPicking(false)}
          onSelect={(rows, returnId) => {
            set({ rows, returnId });
            setPicking(false);
          }}
        />
      )}
    </>
  );
}

function PreviewGraph({ form }: { form: MetricAlarmForm }) {
  const rows = previewRows(form);
  const [tz] = useState<TimeZone>("utc");
  const { data, isLoading, error } = useMetricData(rows, RANGE, { period: alarmPeriod(form) });
  const graph: Graph = { ...emptyGraph(), rows };
  return <GraphView graph={graph} series={data?.series} range={RANGE} tz={tz} loading={isLoading} error={error?.message} height={200} thresholds={form.thresholdType === "static" && Number.isFinite(form.threshold) ? [{ title: "Threshold", y: form.threshold }] : []} />;
}

/** "Select metric": the metrics workspace in a dialog. One row is the one the alarm watches. */
function SelectMetricModal({ region, form, onDismiss, onSelect }: { region: string; form: MetricAlarmForm; onDismiss: () => void; onSelect: (rows: GraphRow[], returnId: string) => void }) {
  const [graph, setGraph] = useState<Graph>({ ...emptyGraph(), rows: form.rows });
  const [returnId, setReturnId] = useState(form.returnId);
  const range: TimeRange = { type: "relative", minutes: 180 };
  const { data } = useMetricData(graph.rows, range);
  const ok = graph.rows.some((r) => r.id === returnId);
  return (
    <Modal
      visible
      size="max"
      header="Select metric"
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>
              Cancel
            </Button>
            <Button variant="primary" disabled={!ok} onClick={() => onSelect(graph.rows, returnId)}>
              Select metric
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Container header={<Header variant="h3">{graph.rows.length ? "Preview" : "Untitled graph"}</Header>}>
          <GraphView graph={graph} series={data?.series} range={range} tz="utc" height={180} />
        </Container>
        <MetricsTabs graph={graph} onChange={setGraph} series={data?.series} region={region} tabs={["browse", "query", "graphed"]} defaults={{ stat: "Average", period: 300 }} single={{ returnId, onReturnId: setReturnId }} />
        {graph.rows.length > 1 && !ok && <Alert type="info">On the Graphed metrics tab, choose the one metric or expression the alarm watches.</Alert>}
      </SpaceBetween>
    </Modal>
  );
}

export default function CreateAlarmPage() {
  return (
    <Suspense>
      <CreateAlarm />
    </Suspense>
  );
}
