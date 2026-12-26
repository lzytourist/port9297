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
import Multiselect from "@cloudscape-design/components/multiselect";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Spinner from "@cloudscape-design/components/spinner";
import Textarea from "@cloudscape-design/components/textarea";
import Wizard from "@cloudscape-design/components/wizard";
import { ActionsEditor, ActionsSummary, TagsStep } from "@/components/cloudwatch-alarms";
import { alarmHref, cwCrumbs, refreshAlarms } from "@/components/cloudwatch";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { actionsError, alarmNameError, COMPARISONS, descriptionError, logAlarmFormError, MISSING_DATA, tagsError, type LogAlarmForm } from "@/lib/cloudwatch";
import type { LogGroupSummary } from "@/lib/logs";
import type { AlarmDetails } from "@/server/services/cloudwatch";

const blank = (): LogAlarmForm => ({
  name: "",
  description: "",
  logGroups: [],
  query: "fields @timestamp, @message\n| filter @message like /ERROR/",
  aggregation: "count(*)",
  rateMinutes: 5,
  lookbackMinutes: 5,
  roleArn: "",
  comparison: "GreaterThanThreshold",
  threshold: 0,
  evaluate: 1,
  toAlarm: 1,
  missing: "missing",
  actions: [],
  actionsEnabled: true,
  tags: [],
});

function CreateLogAlarm() {
  const params = useSearchParams();
  const editName = params.get("edit");
  const copyName = params.get("copy");
  const source = editName ?? copyName;
  useBreadcrumbs(cwCrumbs("alarms", { text: editName ? "Edit log alarm" : "Create log alarm", href: "#" }));
  const { data: existing, error } = useApi<AlarmDetails>(source ? `/api/cloudwatch/alarm?name=${encodeURIComponent(source)}` : null);
  if (source && error) return <Alert type="error" header="Couldn't load the alarm">{error.message}</Alert>;
  if (source && !existing) return <Spinner size="large" />;
  if (existing && !existing.log) return <Alert type="error">{source} isn&apos;t a log alarm.</Alert>;
  const l = existing?.log;
  const initial: LogAlarmForm = l
    ? { ...blank(), name: copyName ? `Copy of ${existing.name}` : existing.name, description: existing.description, logGroups: l.logGroups, query: l.query, aggregation: l.aggregation, rateMinutes: l.rateMinutes, lookbackMinutes: l.lookbackMinutes, roleArn: l.roleArn, comparison: l.comparison, threshold: l.threshold, evaluate: l.evaluate, toAlarm: l.toAlarm, missing: l.missing, actions: existing.actions, actionsEnabled: existing.actionsEnabled, tags: copyName ? existing.tags : [] }
    : { ...blank(), logGroups: params.get("group") ? [params.get("group")!] : [] };
  return <LogAlarmWizard initial={initial} editName={editName} />;
}

function LogAlarmWizard({ initial, editName }: { initial: LogAlarmForm; editName: string | null }) {
  const router = useRouter();
  const run = useAction();
  const { data: groups } = useApi<{ groups: LogGroupSummary[] }>("/api/logs/groups");
  const { data: roles } = useApi<{ roles: { name: string; arn: string }[] }>("/api/iam/roles");
  const [form, setForm] = useState(initial);
  const [step, setStep] = useState(0);
  const [tried, setTried] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const set = (patch: Partial<LogAlarmForm>) => setForm({ ...form, ...patch });
  const errors = [
    () => logAlarmFormError({ ...form, name: "x", description: "", tags: [], actions: [] }),
    () => actionsError(form.actions),
    () => alarmNameError(form.name) ?? descriptionError(form.description) ?? tagsError(form.tags),
    () => null,
  ];
  const submit = async () => {
    for (let i = 0; i < 3; i++)
      if (errors[i]()) {
        setTried(new Set([0, 1, 2]));
        return setStep(i);
      }
    setBusy(true);
    const r = await run(() => api("/api/cloudwatch/alarms", { method: "POST", body: JSON.stringify({ type: "log", form, update: Boolean(editName) }) }), editName ? `Successfully updated log alarm ${form.name}.` : `Successfully created log alarm ${form.name}.`, { inlineError: true, successPath: alarmHref(form.name) });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    await refreshAlarms();
    router.push(alarmHref(form.name));
  };
  const role = roles?.roles.find((r) => r.arn === form.roleArn);
  const symbol = COMPARISONS.find((c) => c.value === form.comparison)?.symbol;
  return (
    <Wizard
      activeStepIndex={step}
      isLoadingNextStep={busy}
      onCancel={() => router.push(editName ? alarmHref(editName) : "/cloudwatch/alarms")}
      onSubmit={submit}
      onNavigate={({ detail }) => {
        for (let i = step; i < detail.requestedStepIndex; i++)
          if (errors[i]()) {
            setTried(new Set([...tried, i]));
            return setStep(i);
          }
        setStep(detail.requestedStepIndex);
      }}
      submitButtonText={editName ? "Update alarm" : "Create alarm"}
      i18nStrings={{ stepNumberLabel: (n) => `Step ${n}`, collapsedStepsLabel: (n, t) => `Step ${n} of ${t}`, navigationAriaLabel: "Steps", cancelButton: "Cancel", previousButton: "Previous", nextButton: "Next", optional: "optional" }}
      steps={[
        {
          title: "Specify query and conditions",
          description: "A log alarm runs a Logs Insights query on a schedule and compares an aggregate of the results with a threshold.",
          errorText: tried.has(0) ? (errors[0]() ?? undefined) : undefined,
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Query</Header>}>
                <SpaceBetween size="l">
                  <FormField label="Log groups" description="The log groups the query runs on.">
                    <Multiselect
                      selectedOptions={form.logGroups.map((g) => ({ value: g, label: g }))}
                      options={(groups?.groups ?? []).map((g) => ({ value: g.name, label: g.name }))}
                      filteringType="auto"
                      placeholder="Choose log groups"
                      statusType={groups ? "finished" : "loading"}
                      empty="No log groups."
                      onChange={({ detail }) => set({ logGroups: detail.selectedOptions.map((o) => o.value!) })}
                    />
                  </FormField>
                  <FormField label="Query" description="Logs Insights query language. The aggregation below runs on its results.">
                    <Textarea value={form.query} rows={5} spellcheck={false} onChange={({ detail }) => set({ query: detail.value })} />
                  </FormField>
                  <FormField label="Aggregation expression" description="How to turn the query results into the one value the alarm compares, for example count(*), sum(bytes) or avg(latency).">
                    <Input value={form.aggregation} onChange={({ detail }) => set({ aggregation: detail.value })} />
                  </FormField>
                  <ColumnLayout columns={2}>
                    <FormField label="Run the query every" constraintText="In minutes.">
                      <Input type="number" value={String(form.rateMinutes)} onChange={({ detail }) => set({ rateMinutes: Number(detail.value) })} />
                    </FormField>
                    <FormField label="Query time range" description="How far back each run looks." constraintText="In minutes, up to 30 days.">
                      <Input type="number" value={String(form.lookbackMinutes)} onChange={({ detail }) => set({ lookbackMinutes: Number(detail.value) })} />
                    </FormField>
                  </ColumnLayout>
                  <FormField label="IAM role" description="The role CloudWatch Logs uses to run the scheduled query.">
                    <Select
                      selectedOption={form.roleArn ? { value: form.roleArn, label: role?.name ?? form.roleArn } : null}
                      options={(roles?.roles ?? []).map((r) => ({ value: r.arn, label: r.name, description: r.arn }))}
                      filteringType="auto"
                      placeholder="Choose a role"
                      statusType={roles ? "finished" : "loading"}
                      empty="No roles. Create one in IAM."
                      onChange={({ detail }) => set({ roleArn: detail.selectedOption.value! })}
                    />
                  </FormField>
                </SpaceBetween>
              </Container>
              <Container header={<Header variant="h2">Conditions</Header>}>
                <SpaceBetween size="l">
                  <FormField label={`Whenever ${form.aggregation || "the result"} is...`}>
                    <RadioGroup value={form.comparison} onChange={({ detail }) => set({ comparison: detail.value })} items={COMPARISONS.map((c) => ({ value: c.value, label: `${c.label} ${c.symbol}` }))} />
                  </FormField>
                  <FormField label="than..." constraintText="Must be a number.">
                    <Input type="number" value={Number.isFinite(form.threshold) ? String(form.threshold) : ""} onChange={({ detail }) => set({ threshold: detail.value === "" ? NaN : Number(detail.value) })} />
                  </FormField>
                  <ExpandableSection headerText="Additional configuration">
                    <SpaceBetween size="l">
                      <FormField label="Query results to alarm" description="How many of the last query results must breach the threshold to go to ALARM.">
                        <SpaceBetween direction="horizontal" size="xs" alignItems="center">
                          <Input type="number" ariaLabel="Query results to alarm" value={String(form.toAlarm)} onChange={({ detail }) => set({ toAlarm: Number(detail.value) })} />
                          <Box>out of</Box>
                          <Input type="number" ariaLabel="Query results to evaluate" value={String(form.evaluate)} onChange={({ detail }) => set({ evaluate: Number(detail.value) })} />
                        </SpaceBetween>
                      </FormField>
                      <FormField label="Missing data treatment">
                        <Select selectedOption={MISSING_DATA.find((m) => m.value === form.missing)!} options={MISSING_DATA} onChange={({ detail }) => set({ missing: detail.selectedOption.value! })} />
                      </FormField>
                    </SpaceBetween>
                  </ExpandableSection>
                </SpaceBetween>
              </Container>
            </SpaceBetween>
          ),
        },
        {
          title: "Configure actions",
          isOptional: true,
          errorText: tried.has(1) ? (errors[1]() ?? undefined) : undefined,
          content: <ActionsEditor actions={form.actions} onChange={(actions) => set({ actions })} kinds={["sns", "lambda"]} />,
        },
        {
          title: "Add name and description",
          errorText: tried.has(2) ? (errors[2]() ?? undefined) : undefined,
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Name and description</Header>}>
                <SpaceBetween size="l">
                  <FormField label="Alarm name" constraintText={editName ? "You can't change the name of an existing alarm." : "Up to 255 characters."}>
                    <Input value={form.name} disabled={Boolean(editName)} onChange={({ detail }) => set({ name: detail.value })} />
                  </FormField>
                  <FormField label="Alarm description - optional" constraintText={`Up to 1024 characters (${form.description.length}/1024).`}>
                    <Textarea value={form.description} rows={4} onChange={({ detail }) => set({ description: detail.value })} />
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
              <Container header={<Header variant="h2" actions={<Button onClick={() => setStep(0)}>Edit</Button>}>Step 1: Specify query and conditions</Header>}>
                <KeyValuePairs
                  columns={3}
                  items={[
                    { label: "Log groups", value: form.logGroups.join(", ") },
                    { label: "Query", value: <Box variant="code"><span style={{ whiteSpace: "pre-wrap" }}>{form.query}</span></Box> },
                    { label: "Condition", value: `${form.aggregation} ${symbol} ${form.threshold} for ${form.toAlarm} out of ${form.evaluate} query results` },
                    { label: "Schedule", value: `Every ${form.rateMinutes} minutes, looking back ${form.lookbackMinutes} minutes` },
                    { label: "Role", value: role?.name ?? form.roleArn },
                    { label: "Missing data treatment", value: MISSING_DATA.find((m) => m.value === form.missing)?.label },
                  ]}
                />
              </Container>
              <Container header={<Header variant="h2" actions={<Button onClick={() => setStep(1)}>Edit</Button>}>Step 2: Configure actions</Header>}>
                <ActionsSummary actions={form.actions} enabled={form.actionsEnabled} />
              </Container>
              <Container header={<Header variant="h2" actions={<Button onClick={() => setStep(2)}>Edit</Button>}>Step 3: Add name and description</Header>}>
                <KeyValuePairs columns={2} items={[{ label: "Name", value: form.name }, { label: "Description", value: form.description || "-" }]} />
              </Container>
              <ActionErrorAlert error={error} />
            </SpaceBetween>
          ),
        },
      ]}
    />
  );
}

export default function CreateLogAlarmPage() {
  return (
    <Suspense>
      <CreateLogAlarm />
    </Suspense>
  );
}
