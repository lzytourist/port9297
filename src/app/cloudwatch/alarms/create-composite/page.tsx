"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import KeyValuePairs from "@cloudscape-design/components/key-value-pairs";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Spinner from "@cloudscape-design/components/spinner";
import Textarea from "@cloudscape-design/components/textarea";
import Wizard from "@cloudscape-design/components/wizard";
import { ActionsEditor, ActionsSummary, TagsStep } from "@/components/cloudwatch-alarms";
import { alarmHref, AlarmStateIndicator, cwCrumbs, decodeState, refreshAlarms } from "@/components/cloudwatch";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { actionsError, alarmNameError, compositeRuleError, descriptionError, ruleAlarms, tagsError, type CompositeAlarmForm } from "@/lib/cloudwatch";
import type { AlarmDetails, AlarmSummary } from "@/server/services/cloudwatch";

const blank = (rule = ""): CompositeAlarmForm => ({ name: "", description: "", rule, actions: [], actionsEnabled: true, suppressor: "", waitPeriod: 60, extensionPeriod: 60, tags: [] });

function CreateComposite() {
  const params = useSearchParams();
  const editName = params.get("edit");
  const copyName = params.get("copy");
  const source = editName ?? copyName;
  useBreadcrumbs(cwCrumbs("alarms", { text: editName ? "Edit composite alarm" : "Create composite alarm", href: "#" }));
  const { data: existing, error } = useApi<AlarmDetails>(source ? `/api/cloudwatch/alarm?name=${encodeURIComponent(source)}` : null);
  const { data: all } = useApi<{ alarms: AlarmSummary[] }>("/api/cloudwatch/alarms");
  if (source && error) return <Alert type="error" header="Couldn't load the alarm">{error.message}</Alert>;
  if ((source && !existing) || !all) return <Spinner size="large" />;
  if (existing && !existing.composite) return <Alert type="error">{source} isn&apos;t a composite alarm.</Alert>;
  let initial: CompositeAlarmForm;
  if (existing?.composite) {
    const c = existing.composite;
    initial = { ...blank(c.rule), name: copyName ? `Copy of ${existing.name}` : existing.name, description: existing.description, actions: existing.actions, actionsEnabled: existing.actionsEnabled, suppressor: c.suppressor ?? "", waitPeriod: c.waitPeriod ?? 60, extensionPeriod: c.extensionPeriod ?? 60, tags: copyName ? existing.tags : [] };
  } else {
    const picked = decodeState<string[]>(params.get("alarms")) ?? [];
    initial = blank(picked.map((n) => `ALARM("${n}")`).join(" OR "));
  }
  return <CompositeWizard initial={initial} editName={editName} alarms={all.alarms} />;
}

function CompositeWizard({ initial, editName, alarms }: { initial: CompositeAlarmForm; editName: string | null; alarms: AlarmSummary[] }) {
  const router = useRouter();
  const run = useAction();
  const [form, setForm] = useState(initial);
  const [step, setStep] = useState(0);
  const [tried, setTried] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const set = (patch: Partial<CompositeAlarmForm>) => setForm({ ...form, ...patch });
  // A composite alarm can use metric and composite alarms, not log alarms or itself.
  const usable = alarms.filter((a) => a.type !== "LogAlarm" && a.name !== editName);
  const known = alarms.map((a) => a.name);
  const suppressor = form.suppressor;
  const errors = [
    () => compositeRuleError(form.rule, known) ?? (ruleAlarms(form.rule).some((n) => n === (editName ?? form.name) && n) ? "A composite alarm can't use itself in its rule." : null),
    () => actionsError(form.actions) ?? (suppressor && !(form.waitPeriod >= 0 && form.extensionPeriod >= 0) ? "Enter a wait period and an extension period of 0 seconds or more." : null),
    () => alarmNameError(form.name) ?? descriptionError(form.description) ?? tagsError(form.tags),
    () => null,
  ];
  const insert = (text: string) => set({ rule: form.rule.trim() ? `${form.rule.trim()} OR ${text}` : text });
  const used = ruleAlarms(form.rule);
  const submit = async () => {
    for (let i = 0; i < 3; i++)
      if (errors[i]()) {
        setTried(new Set([0, 1, 2]));
        return setStep(i);
      }
    setBusy(true);
    const r = await run(() => api("/api/cloudwatch/alarms", { method: "POST", body: JSON.stringify({ type: "composite", form, update: Boolean(editName) }) }), editName ? `Successfully updated composite alarm ${form.name}.` : `Successfully created composite alarm ${form.name}.`, { inlineError: true, successPath: alarmHref(form.name) });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    await refreshAlarms();
    router.push(alarmHref(form.name));
  };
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
      submitButtonText={editName ? "Update composite alarm" : "Create composite alarm"}
      i18nStrings={{ stepNumberLabel: (n) => `Step ${n}`, collapsedStepsLabel: (n, t) => `Step ${n} of ${t}`, navigationAriaLabel: "Steps", cancelButton: "Cancel", previousButton: "Previous", nextButton: "Next", optional: "optional" }}
      steps={[
        {
          title: "Specify composite alarm conditions",
          errorText: tried.has(0) ? (errors[0]() ?? undefined) : undefined,
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2" description='Use ALARM("name"), OK("name") and INSUFFICIENT_DATA("name"), joined with AND, OR and NOT, and parentheses. TRUE and FALSE are also allowed.'>Conditions</Header>}>
                <SpaceBetween size="m">
                  <FormField label="Alarm rule" constraintText="Up to 10240 characters and 100 alarms.">
                    <Textarea value={form.rule} rows={6} spellcheck={false} onChange={({ detail }) => set({ rule: detail.value })} placeholder={'ALARM("CPUHigh") AND ALARM("LatencyHigh")'} />
                  </FormField>
                  <SpaceBetween direction="horizontal" size="xs">
                    {["AND", "OR", "NOT", "(", ")"].map((op) => (
                      <Button key={op} onClick={() => set({ rule: `${form.rule.trimEnd()} ${op} `.trimStart() })}>
                        {op}
                      </Button>
                    ))}
                  </SpaceBetween>
                </SpaceBetween>
              </Container>
              <Container header={<Header variant="h2" counter={`(${usable.length})`} description="Add an alarm to the rule with the state it should be in.">Alarms</Header>}>
                {usable.length ? (
                  <SpaceBetween size="xs">
                    {usable.map((a) => (
                      <SpaceBetween key={a.name} direction="horizontal" size="s" alignItems="center">
                        <ButtonDropdown
                          variant="inline-icon"
                          ariaLabel={`Add ${a.name} to the rule`}
                          items={[
                            { id: "ALARM", text: `ALARM("${a.name}")` },
                            { id: "OK", text: `OK("${a.name}")` },
                            { id: "INSUFFICIENT_DATA", text: `INSUFFICIENT_DATA("${a.name}")` },
                          ]}
                          onItemClick={({ detail }) => insert(`${detail.id}("${a.name}")`)}
                        />
                        <Box fontWeight={used.includes(a.name) ? "bold" : "normal"}>{a.name}</Box>
                        <AlarmStateIndicator state={a.state} />
                        <Box color="text-body-secondary" fontSize="body-s">
                          {a.type === "CompositeAlarm" ? "Composite" : a.conditions}
                        </Box>
                      </SpaceBetween>
                    ))}
                  </SpaceBetween>
                ) : (
                  <Box color="text-body-secondary">Create a metric alarm first: a composite alarm watches other alarms.</Box>
                )}
              </Container>
            </SpaceBetween>
          ),
        },
        {
          title: "Configure actions",
          isOptional: true,
          errorText: tried.has(1) ? (errors[1]() ?? undefined) : undefined,
          content: (
            <SpaceBetween size="l">
              <ActionsEditor actions={form.actions} onChange={(actions) => set({ actions })} kinds={["sns", "lambda"]} />
              <Container header={<Header variant="h2" description="Stop this alarm's actions while another alarm (the suppressor) is in ALARM, for example during a maintenance window or an upstream outage.">Actions suppression - optional</Header>}>
                <SpaceBetween size="m">
                  <Checkbox checked={Boolean(suppressor)} onChange={({ detail }) => set({ suppressor: detail.checked ? (usable[0]?.name ?? "") : "" })} disabled={!usable.length}>
                    Suppress actions with another alarm
                  </Checkbox>
                  {suppressor !== "" && (
                    <>
                      <FormField label="Suppressor alarm">
                        <Select selectedOption={{ value: suppressor, label: suppressor }} filteringType="auto" options={usable.map((a) => ({ value: a.name, label: a.name }))} onChange={({ detail }) => set({ suppressor: detail.selectedOption.value! })} />
                      </FormField>
                      <FormField label="Wait period" description="Seconds the composite alarm waits for the suppressor to go into ALARM after the composite goes into ALARM." constraintText="In seconds.">
                        <Input type="number" value={String(form.waitPeriod)} onChange={({ detail }) => set({ waitPeriod: Number(detail.value) })} />
                      </FormField>
                      <FormField label="Extension period" description="Seconds actions stay suppressed after the suppressor leaves ALARM." constraintText="In seconds.">
                        <Input type="number" value={String(form.extensionPeriod)} onChange={({ detail }) => set({ extensionPeriod: Number(detail.value) })} />
                      </FormField>
                    </>
                  )}
                </SpaceBetween>
              </Container>
            </SpaceBetween>
          ),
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
              <Container header={<Header variant="h2" actions={<Button onClick={() => setStep(0)}>Edit</Button>}>Step 1: Specify composite alarm conditions</Header>}>
                <Box variant="code"><span style={{ whiteSpace: "pre-wrap" }}>{form.rule}</span></Box>
              </Container>
              <Container header={<Header variant="h2" actions={<Button onClick={() => setStep(1)}>Edit</Button>}>Step 2: Configure actions</Header>}>
                <SpaceBetween size="s">
                  <ActionsSummary actions={form.actions} enabled={form.actionsEnabled} />
                  {suppressor && <Box>Actions suppressed while {suppressor} is in alarm (wait {form.waitPeriod}s, extension {form.extensionPeriod}s).</Box>}
                </SpaceBetween>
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

export default function CreateCompositePage() {
  return (
    <Suspense>
      <CreateComposite />
    </Suspense>
  );
}
