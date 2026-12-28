"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Multiselect from "@cloudscape-design/components/multiselect";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Spinner from "@cloudscape-design/components/spinner";
import { TagsStep } from "@/components/cloudwatch-alarms";
import { useMetricsList } from "@/components/cloudwatch-metrics";
import { cwCrumbs, streamHref } from "@/components/cloudwatch";
import { ConsoleLink } from "@/components/ConsoleLink";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { metricStreamFormError, OUTPUT_FORMATS, type MetricStreamForm } from "@/lib/cloudwatch";
import type { MetricStream } from "@/server/services/cloudwatch";

const PERCENTILES = ["p50", "p75", "p90", "p95", "p99", "p99.9", "tm99", "tc99", "ts99", "wm99"];
const blank = (): MetricStreamForm => ({ name: `CustomFull-${Math.random().toString(36).slice(2, 8)}`, firehoseArn: "", roleArn: "", outputFormat: "json", scope: "all", filters: [], statistics: [], includeLinkedAccounts: false, tags: [] });

function CreateStream() {
  const params = useSearchParams();
  const editName = params.get("edit");
  useBreadcrumbs(cwCrumbs("streams", { text: editName ? `Edit ${editName}` : "Create metric stream", href: "#" }));
  const { data: s, error } = useApi<MetricStream>(editName ? `/api/cloudwatch/stream?name=${encodeURIComponent(editName)}` : null);
  const [fresh] = useState(blank);
  if (editName && error) return <Alert type="error" header="Couldn't load the metric stream">{error.message}</Alert>;
  if (editName && !s) return <Spinner size="large" />;
  const initial: MetricStreamForm = s
    ? { name: s.name, firehoseArn: s.firehoseArn, roleArn: s.roleArn ?? "", outputFormat: s.outputFormat, scope: s.include.length ? "include" : s.exclude.length ? "exclude" : "all", filters: s.include.length ? s.include : s.exclude, statistics: s.statistics, includeLinkedAccounts: s.includeLinkedAccounts, tags: [] }
    : fresh;
  return <StreamForm initial={initial} editName={editName} />;
}

function StreamForm({ initial, editName }: { initial: MetricStreamForm; editName: string | null }) {
  const router = useRouter();
  const run = useAction();
  const { data: firehose } = useApi<{ streams: { name: string; arn: string }[] }>("/api/cloudwatch/firehose");
  const { data: roles } = useApi<{ roles: { name: string; arn: string }[] }>("/api/iam/roles");
  const { data: metricsData } = useMetricsList();
  const [form, setForm] = useState(initial);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const set = (patch: Partial<MetricStreamForm>) => setForm({ ...form, ...patch });
  const metrics = metricsData?.metrics ?? [];
  const namespaces = [...new Set(metrics.map((m) => m.namespace))].sort();
  const namesIn = (ns: string) => [...new Set(metrics.filter((m) => m.namespace === ns).map((m) => m.metricName))].sort();
  const opt = (v: string) => ({ value: v, label: v });
  const problem = metricStreamFormError(form);
  const submit = async () => {
    setTried(true);
    if (problem) return;
    setBusy(true);
    const r = await run(() => api("/api/cloudwatch/streams", { method: "POST", body: JSON.stringify({ form, update: Boolean(editName) }) }), editName ? `Successfully updated metric stream ${form.name}.` : `Successfully created metric stream ${form.name}.`, { inlineError: true, successPath: streamHref(form.name) });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    await Promise.all([invalidate("/api/cloudwatch/streams"), invalidate("/api/cloudwatch/stream")]);
    router.push(streamHref(form.name));
  };
  return (
      <Form
        header={<Header variant="h1" description="Continuously stream CloudWatch metrics to a destination through Amazon Data Firehose.">{editName ? `Edit ${editName}` : "Create metric stream"}</Header>}
        errorText={tried ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(editName ? streamHref(editName) : "/cloudwatch/metrics/streams")}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={submit}>
              {editName ? "Save changes" : "Create metric stream"}
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Container header={<Header variant="h2" description="Custom setup with Firehose: choose an existing Firehose stream and a role CloudWatch uses to write to it.">Destination</Header>}>
            <SpaceBetween size="l">
              <FormField
                label="Select your Amazon Data Firehose stream"
                description={
                  firehose && !firehose.streams.length ? (
                    <>
                      There are no Firehose streams in this Region.{" "}
                      <ConsoleLink href="/firehose/create">Create a Firehose stream</ConsoleLink> first.
                    </>
                  ) : (
                    <ConsoleLink href="/firehose/create">Create a Firehose stream</ConsoleLink>
                  )
                }
              >
                <Select
                  selectedOption={form.firehoseArn ? { value: form.firehoseArn, label: form.firehoseArn.split("/").pop() } : null}
                  placeholder="Choose a Firehose stream"
                  statusType={firehose ? "finished" : "loading"}
                  empty="No Firehose streams."
                  options={(firehose?.streams ?? []).map((f) => ({ value: f.arn, label: f.name, description: f.arn }))}
                  onChange={({ detail }) => set({ firehoseArn: detail.selectedOption.value! })}
                />
              </FormField>
              <FormField label="Service access" description="The role must allow streams.metrics.cloudwatch.amazonaws.com to call firehose:PutRecord and firehose:PutRecordBatch.">
                <Select
                  selectedOption={form.roleArn ? { value: form.roleArn, label: form.roleArn.split("/").pop() } : null}
                  placeholder="Choose a role"
                  filteringType="auto"
                  statusType={roles ? "finished" : "loading"}
                  options={(roles?.roles ?? []).map((r) => ({ value: r.arn, label: r.name, description: r.arn }))}
                  onChange={({ detail }) => set({ roleArn: detail.selectedOption.value! })}
                />
              </FormField>
              <FormField label="Change output format">
                <Select selectedOption={OUTPUT_FORMATS.find((f) => f.value === form.outputFormat)!} options={OUTPUT_FORMATS} onChange={({ detail }) => set({ outputFormat: detail.selectedOption.value! })} />
              </FormField>
            </SpaceBetween>
          </Container>
          <Container header={<Header variant="h2">Metrics to be streamed</Header>}>
            <SpaceBetween size="l">
              <RadioGroup
                value={form.scope}
                onChange={({ detail }) => set({ scope: detail.value as MetricStreamForm["scope"], filters: detail.value === "all" ? [] : form.filters })}
                items={[
                  { value: "all", label: "All metrics", description: "Stream every metric in this account and Region, including new ones." },
                  { value: "include", label: "Select namespaces you wish to include", description: "Stream only metrics in these namespaces (or these metrics)." },
                  { value: "exclude", label: "Select namespaces you wish to exclude", description: "Stream everything except these namespaces (or these metrics)." },
                ]}
              />
              {form.scope !== "all" && (
                <SpaceBetween size="xs">
                  {form.filters.map((f, i) => (
                    <SpaceBetween key={i} direction="horizontal" size="xs">
                      <Select selectedOption={f.namespace ? opt(f.namespace) : null} placeholder="Namespace" filteringType="auto" options={namespaces.map(opt)} onChange={({ detail }) => set({ filters: form.filters.map((x, j) => (j === i ? { namespace: detail.selectedOption.value!, metrics: [] } : x)) })} ariaLabel="Namespace" />
                      <Multiselect selectedOptions={f.metrics.map(opt)} placeholder="All metrics in the namespace" filteringType="auto" options={namesIn(f.namespace).map(opt)} onChange={({ detail }) => set({ filters: form.filters.map((x, j) => (j === i ? { ...x, metrics: detail.selectedOptions.map((o) => o.value!) } : x)) })} ariaLabel="Metric names" />
                      <Button onClick={() => set({ filters: form.filters.filter((_, j) => j !== i) })}>Remove</Button>
                    </SpaceBetween>
                  ))}
                  <Box>
                    <Button onClick={() => set({ filters: [...form.filters, { namespace: "", metrics: [] }] })}>Add namespace</Button>
                  </Box>
                </SpaceBetween>
              )}
              <Checkbox checked={form.includeLinkedAccounts} onChange={({ detail }) => set({ includeLinkedAccounts: detail.checked })}>
                Include source account metrics (for a monitoring account)
              </Checkbox>
            </SpaceBetween>
          </Container>
          <Container header={<Header variant="h2" description="Streams always include Minimum, Maximum, SampleCount and Sum. Add percentiles for specific metrics.">Add additional statistics - optional</Header>}>
            <SpaceBetween size="xs">
              {form.statistics.map((s, i) => (
                <SpaceBetween key={i} direction="horizontal" size="xs">
                  <Select selectedOption={s.namespace ? opt(s.namespace) : null} placeholder="Namespace" filteringType="auto" options={namespaces.map(opt)} onChange={({ detail }) => set({ statistics: form.statistics.map((x, j) => (j === i ? { ...x, namespace: detail.selectedOption.value!, metricName: "" } : x)) })} ariaLabel="Statistic namespace" />
                  <Select selectedOption={s.metricName ? opt(s.metricName) : null} placeholder="Metric" filteringType="auto" options={namesIn(s.namespace).map(opt)} onChange={({ detail }) => set({ statistics: form.statistics.map((x, j) => (j === i ? { ...x, metricName: detail.selectedOption.value! } : x)) })} ariaLabel="Statistic metric" />
                  <Multiselect selectedOptions={s.stats.map(opt)} placeholder="Statistics" options={PERIODS_OR(PERCENTILES, s.stats).map(opt)} onChange={({ detail }) => set({ statistics: form.statistics.map((x, j) => (j === i ? { ...x, stats: detail.selectedOptions.map((o) => o.value!) } : x)) })} ariaLabel="Additional statistics" />
                  <Button onClick={() => set({ statistics: form.statistics.filter((_, j) => j !== i) })}>Remove</Button>
                </SpaceBetween>
              ))}
              <Box>
                <Button onClick={() => set({ statistics: [...form.statistics, { namespace: "", metricName: "", stats: ["p99"] }] })}>Add additional statistics</Button>
              </Box>
            </SpaceBetween>
          </Container>
          <Container header={<Header variant="h2">Metric stream name</Header>}>
            <FormField label="Name" constraintText={editName ? "You can't change the name." : "Letters, numbers, hyphens (-) and underscores (_)."}>
              <Input value={form.name} disabled={Boolean(editName)} onChange={({ detail }) => set({ name: detail.value })} />
            </FormField>
          </Container>
          {!editName && <TagsStep tags={form.tags} onChange={(tags) => set({ tags })} />}
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
  );
}

const PERIODS_OR = (base: string[], extra: string[]) => [...new Set([...base, ...extra])];

export default function CreateStreamPage() {
  return (
    <Suspense>
      <CreateStream />
    </Suspense>
  );
}
