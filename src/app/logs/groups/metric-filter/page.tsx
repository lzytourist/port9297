"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Grid from "@cloudscape-design/components/grid";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Wizard from "@cloudscape-design/components/wizard";
import { useApi } from "@/components/InstanceProvider";
import { detailsHref, groupCrumbs, groupPath, refreshGroup } from "@/components/logs";
import { TestPattern } from "@/components/logs-events";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import { filterNameError, metricFilterError, METRIC_UNITS, type MetricFilter } from "@/lib/logs";

type Form = Omit<MetricFilter, "createdAt" | "defaultValue"> & { defaultValue: string };

const blank = (): Form => ({ name: "", pattern: "", namespace: "", metricName: "", metricValue: "1", defaultValue: "", unit: "None", dimensions: [] });

export default function MetricFilterPage() {
  return (
    <Suspense>
      <Loader />
    </Suspense>
  );
}

function Loader() {
  const params = useSearchParams();
  const name = params.get("name") ?? "";
  const editing = params.get("filter");
  const { data, error } = useApi<{ filters: MetricFilter[] }>(editing ? groupPath(name, "metricFilters") : null);
  useBreadcrumbs(groupCrumbs(name, { text: editing ? "Edit metric filter" : "Create metric filter", href: "#" }));
  if (error) return <Alert type="error">{error.message}</Alert>;
  if (editing && !data) return <StatusIndicator type="loading">Loading metric filter</StatusIndicator>;
  const existing = data?.filters.find((f) => f.name === editing);
  if (editing && !existing) return <Alert type="error">The metric filter {editing} doesn&apos;t exist.</Alert>;
  return <MetricFilterWizard group={name} existing={existing} />;
}

function MetricFilterWizard({ group, existing }: { group: string; existing?: MetricFilter }) {
  const router = useRouter();
  const run = useAction();
  const [step, setStep] = useState(0);
  const [f, setF] = useState<Form>(() => (existing ? { ...existing, unit: existing.unit ?? "None", defaultValue: existing.defaultValue === undefined ? "" : String(existing.defaultValue) } : blank()));
  const [shown, setShown] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const value = { ...f, defaultValue: f.defaultValue.trim() === "" ? undefined : Number(f.defaultValue) };
  const stepErrors = [
    f.pattern.length > 1024 ? "Filter patterns can be at most 1024 characters long." : null,
    (f.defaultValue.trim() && !Number.isFinite(Number(f.defaultValue)) ? "The default value must be a number." : null) ?? filterNameError(f.name) ?? metricFilterError(value),
    null,
  ];
  const back = detailsHref(group, "metric-filters");
  const setDim = (i: number, d: { key: string; value: string }) => setF({ ...f, dimensions: f.dimensions.map((x, j) => (j === i ? d : x)) });
  return (
    <Wizard
      activeStepIndex={step}
      isLoadingNextStep={busy}
      onCancel={() => router.push(back)}
      onNavigate={({ detail }) => {
        if (detail.requestedStepIndex > step && stepErrors[step]) {
          setShown([...shown, step]);
          return;
        }
        setStep(detail.requestedStepIndex);
      }}
      onSubmit={async () => {
        setBusy(true);
        const done = await run(
          () => api("/api/logs/metric-filters", { method: "POST", body: JSON.stringify({ group, filter: value }) }),
          existing ? `The metric filter ${f.name} was updated.` : `The metric filter ${f.name} was created.`,
          { successPath: "/logs/groups/details", inlineError: true },
        );
        setBusy(false);
        if (done.ok) {
          await refreshGroup(group);
          router.push(back);
        } else setError(done.error);
      }}
      submitButtonText={existing ? "Save changes" : "Create metric filter"}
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
          title: "Define pattern",
          description: "A filter pattern chooses which log events become metric data points.",
          errorText: shown.includes(0) ? stepErrors[0] : null,
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Create filter pattern</Header>}>
                <FormField
                  label="Filter pattern"
                  description="Terms to match (ERROR), JSON conditions ({ $.latency > 100 }) or space-delimited fields ([ip, user, ...]). Leave empty to match every event."
                >
                  <Input value={f.pattern} placeholder='For example: ERROR or { $.level = "error" }' onChange={({ detail }) => setF({ ...f, pattern: detail.value })} />
                </FormField>
              </Container>
              <TestPattern group={group} pattern={f.pattern} />
            </SpaceBetween>
          ),
        },
        {
          title: "Assign metric",
          errorText: shown.includes(1) ? stepErrors[1] : null,
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Create filter name</Header>}>
                <FormField label="Filter name" constraintText="Up to 512 characters. Can't contain : or *.">
                  <Input value={f.name} readOnly={Boolean(existing)} onChange={({ detail }) => setF({ ...f, name: detail.value })} />
                </FormField>
              </Container>
              <Container header={<Header variant="h2">Metric details</Header>}>
                <SpaceBetween size="l">
                  <FormField label="Metric namespace" description="Namespaces group related metrics, such as MyApp. A new namespace is created when you use it.">
                    <Input value={f.namespace} placeholder="MyApp" onChange={({ detail }) => setF({ ...f, namespace: detail.value })} />
                  </FormField>
                  <FormField label="Metric name">
                    <Input value={f.metricName} placeholder="ErrorCount" onChange={({ detail }) => setF({ ...f, metricName: detail.value })} />
                  </FormField>
                  <FormField label="Metric value" description="The value published for each match: 1 to count events, or a field such as $.latency.">
                    <Input value={f.metricValue} onChange={({ detail }) => setF({ ...f, metricValue: detail.value })} />
                  </FormField>
                  <FormField label={<>Default value - <i>optional</i></>} description="Published when no event matches in a period, often 0. Not available with dimensions.">
                    <Input value={f.defaultValue} type="number" onChange={({ detail }) => setF({ ...f, defaultValue: detail.value })} />
                  </FormField>
                  <FormField label={<>Unit - <i>optional</i></>}>
                    <Select selectedOption={{ value: f.unit ?? "None", label: f.unit ?? "None" }} options={METRIC_UNITS.map((u) => ({ value: u, label: u }))} filteringType="auto" onChange={({ detail }) => setF({ ...f, unit: detail.selectedOption.value })} />
                  </FormField>
                  <FormField label={<>Dimensions - <i>optional</i></>} description="Up to three dimensions, each taking its value from a field of JSON or space-delimited events.">
                    <SpaceBetween size="xs">
                      {f.dimensions.map((d, i) => (
                        <Grid key={i} gridDefinition={[{ colspan: 5 }, { colspan: 5 }, { colspan: 2 }]}>
                          <Input value={d.key} placeholder="Dimension name" ariaLabel="Dimension name" onChange={({ detail }) => setDim(i, { ...d, key: detail.value })} />
                          <Input value={d.value} placeholder="$.field" ariaLabel="Dimension value" onChange={({ detail }) => setDim(i, { ...d, value: detail.value })} />
                          <Button onClick={() => setF({ ...f, dimensions: f.dimensions.filter((_, j) => j !== i) })}>Remove</Button>
                        </Grid>
                      ))}
                      <Button disabled={f.dimensions.length >= 3} onClick={() => setF({ ...f, dimensions: [...f.dimensions, { key: "", value: "" }] })}>
                        Add dimension
                      </Button>
                    </SpaceBetween>
                  </FormField>
                </SpaceBetween>
              </Container>
            </SpaceBetween>
          ),
        },
        {
          title: "Review and create",
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Step 1: Define pattern</Header>}>
                <Field label="Filter pattern">
                  <code>{f.pattern || "(all events)"}</code>
                </Field>
              </Container>
              <Container header={<Header variant="h2">Step 2: Assign metric</Header>}>
                <ColumnLayout columns={3} variant="text-grid">
                  <Field label="Filter name">{f.name}</Field>
                  <Field label="Metric namespace">{f.namespace}</Field>
                  <Field label="Metric name">{f.metricName}</Field>
                  <Field label="Metric value">{f.metricValue}</Field>
                  <Field label="Default value">{f.defaultValue || "-"}</Field>
                  <Field label="Unit">{f.unit ?? "None"}</Field>
                  <Field label="Dimensions">{f.dimensions.length ? f.dimensions.map((d) => `${d.key}=${d.value}`).join(", ") : "-"}</Field>
                </ColumnLayout>
              </Container>
              <ActionErrorAlert error={error} />
            </SpaceBetween>
          ),
        },
      ]}
    />
  );
}
