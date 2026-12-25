"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Textarea from "@cloudscape-design/components/textarea";
import Tiles from "@cloudscape-design/components/tiles";
import Toggle from "@cloudscape-design/components/toggle";
import Wizard from "@cloudscape-design/components/wizard";
import CodeBlock from "@/components/CodeBlock";
import { BusSelect, PatternFields, refreshEvents, ScheduleFields, TargetEditor } from "@/components/events";
import { WIZARD_STRINGS } from "@/components/iam";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { Field, S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import {
  DEFAULT_BUS,
  defaultTarget,
  MAX_TARGETS,
  patternFromForm,
  ruleHref,
  ruleStepError,
  scheduleExpression,
  scheduleLabel,
  TARGET_SERVICES,
  type RuleForm,
  type TargetForm,
} from "@/lib/events";

const targetSummary = (t: TargetForm) =>
  t.kind === "bus" ? `EventBridge event bus: ${t.arn.split("/").pop()}` : `${TARGET_SERVICES.find((s) => s.value === t.service)!.label}: ${t.arn.split(/[:/]/).pop()}`;

const inputSummary: Record<TargetForm["input"]["mode"], string> = {
  matched: "Matched events",
  path: "Part of the matched event",
  constant: "Constant (JSON text)",
  transformer: "Input transformer",
};

/** Create rule and Edit rule: the console's rule wizard. */
export function RuleWizard({ initial, creating }: { initial: RuleForm; creating: boolean }) {
  const router = useRouter();
  const run = useAction();
  const [f, setF] = useState<RuleForm>(initial);
  const [step, setStep] = useState(0);
  const [touched, setTouched] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const stepError = (i: number) => (touched.includes(i) ? (ruleStepError(f, i, creating) ?? undefined) : undefined);
  const go = (to: number) => {
    for (let i = 0; i < to; i++) {
      if (ruleStepError(f, i, creating)) {
        setTouched([...new Set([...touched, i])]);
        setStep(i);
        return;
      }
    }
    setStep(to);
  };
  const setTarget = (i: number, t: TargetForm) => setF({ ...f, targets: f.targets.map((x, j) => (j === i ? t : x)) });
  const save = async () => {
    setBusy(true);
    const href = ruleHref(f.bus, f.name);
    const done = creating
      ? await run(() => api("/api/events/rules", { method: "POST", body: JSON.stringify({ form: f }) }), `Rule ${f.name} was created successfully.`, { successPath: "/events/rule", inlineError: true })
      : await run(() => api(`/api/events/rule?bus=${encodeURIComponent(f.bus)}&name=${encodeURIComponent(f.name)}`, { method: "PUT", body: JSON.stringify({ form: f }) }), `Rule ${f.name} was updated successfully.`, {
          successPath: "/events/rule",
          inlineError: true,
        });
    setBusy(false);
    if (done.ok) {
      await refreshEvents();
      router.push(href);
    } else setError(done.error);
  };
  const schedule = f.type === "schedule";
  const editButton = (to: number) => <Button onClick={() => setStep(to)}>Edit</Button>;
  return (
    <Wizard
      i18nStrings={{ ...WIZARD_STRINGS, submitButton: creating ? "Create rule" : "Update rule" }}
      activeStepIndex={step}
      isLoadingNextStep={busy}
      onCancel={() => router.push(creating ? `/events/rules?bus=${encodeURIComponent(f.bus)}` : ruleHref(f.bus, f.name))}
      onNavigate={({ detail }) => go(detail.requestedStepIndex)}
      onSubmit={save}
      steps={[
        {
          title: "Define rule detail",
          errorText: stepError(0),
          content: (
            <Container header={<Header variant="h2">Rule detail</Header>}>
              <SpaceBetween size="l">
                <FormField label="Name" constraintText="Up to 64 characters: letters, numbers and . - _">
                  <Input value={f.name} disabled={!creating} placeholder="Enter a name for the rule" onChange={({ detail }) => setF({ ...f, name: detail.value })} />
                </FormField>
                <FormField label="Description - optional">
                  <Textarea value={f.description} rows={2} placeholder="Enter a description" onChange={({ detail }) => setF({ ...f, description: detail.value })} />
                </FormField>
                <FormField label="Event bus" description="The event bus whose events this rule matches.">
                  {creating ? <BusSelect ariaLabel="Event bus" value={f.bus} onChange={(bus) => setF({ ...f, bus })} /> : <Box>{f.bus}</Box>}
                </FormField>
                <Toggle checked={f.enabled} onChange={({ detail }) => setF({ ...f, enabled: detail.checked })}>
                  Enable the rule on the selected event bus
                </Toggle>
                <FormField label="Rule type">
                  <Tiles
                    value={f.type}
                    onChange={({ detail }) => setF({ ...f, type: detail.value as RuleForm["type"] })}
                    items={[
                      { value: "pattern", label: "Rule with an event pattern", description: "A rule that runs when an event matches the event pattern you define.", disabled: !creating },
                      {
                        value: "schedule",
                        label: "Schedule",
                        description: "A rule that runs on a schedule. Scheduled rules are a legacy feature; only the default event bus can have them.",
                        disabled: !creating || f.bus !== DEFAULT_BUS,
                      },
                    ]}
                  />
                </FormField>
              </SpaceBetween>
            </Container>
          ),
        },
        {
          title: schedule ? "Define schedule" : "Build event pattern",
          errorText: stepError(1),
          content: schedule ? <ScheduleFields s={f.schedule} set={(s) => setF({ ...f, schedule: s })} /> : <PatternFields p={f.pattern} set={(pattern) => setF({ ...f, pattern })} />,
        },
        {
          title: "Select target(s)",
          errorText: stepError(2),
          content: (
            <SpaceBetween size="l">
              {f.targets.map((t, i) => (
                <TargetEditor key={i} t={t} index={i} ownBus={f.bus} set={(x) => setTarget(i, x)} onRemove={f.targets.length > 1 ? () => setF({ ...f, targets: f.targets.filter((_, j) => j !== i) }) : undefined} />
              ))}
              <SpaceBetween size="xxs">
                <Button disabled={f.targets.length >= MAX_TARGETS} onClick={() => setF({ ...f, targets: [...f.targets, defaultTarget()] })}>
                  Add another target
                </Button>
                <Box variant="small" color="text-body-secondary">
                  A rule can have up to {MAX_TARGETS} targets.
                </Box>
              </SpaceBetween>
            </SpaceBetween>
          ),
        },
        {
          title: "Configure tags",
          isOptional: true,
          errorText: stepError(3),
          content: (
            <Container header={<Header variant="h2" description="A tag is a label with a key and an optional value.">Tags</Header>}>
              <S3TagsEditor tags={f.tags} onChange={(tags) => setF({ ...f, tags })} max={50} />
            </Container>
          ),
        },
        {
          title: creating ? "Review and create" : "Review and update",
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2" actions={editButton(0)}>Step 1: Define rule detail</Header>}>
                <ColumnLayout columns={3} variant="text-grid">
                  <Field label="Rule name">{f.name}</Field>
                  <Field label="Status">{f.enabled ? "Enabled" : "Disabled"}</Field>
                  <Field label="Event bus">{f.bus}</Field>
                  <Field label="Rule type">{schedule ? "Scheduled Standard" : "Standard"}</Field>
                  <Field label="Description">{f.description || "-"}</Field>
                </ColumnLayout>
              </Container>
              <Container header={<Header variant="h2" actions={editButton(1)}>{schedule ? "Step 2: Define schedule" : "Step 2: Build event pattern"}</Header>}>
                {schedule ? (
                  <ColumnLayout columns={2} variant="text-grid">
                    <Field label="Schedule">{scheduleLabel(scheduleExpression(f.schedule))}</Field>
                    <Field label="Expression">{scheduleExpression(f.schedule)}</Field>
                  </ColumnLayout>
                ) : (
                  <CodeBlock label="Event pattern" code={patternFromForm(f.pattern)} />
                )}
              </Container>
              <Container header={<Header variant="h2" actions={editButton(2)}>Step 3: Select target(s)</Header>}>
                <SpaceBetween size="m">
                  {f.targets.map((t, i) => (
                    <ColumnLayout key={i} columns={3} variant="text-grid">
                      <Field label={`Target ${i + 1}`}>{targetSummary(t)}</Field>
                      <Field label="Input">{t.kind === "bus" ? "Matched events" : inputSummary[t.input.mode]}</Field>
                      <Field label="Dead-letter queue">{t.kind === "service" && t.dlq.enabled ? t.dlq.arn.split(":").pop() : "None"}</Field>
                    </ColumnLayout>
                  ))}
                </SpaceBetween>
              </Container>
              <Container header={<Header variant="h2" actions={editButton(3)}>Step 4: Configure tags</Header>}>
                {f.tags.length ? (
                  <ColumnLayout columns={3} variant="text-grid">
                    {f.tags.map((t) => (
                      <Field key={t.key} label={t.key}>
                        {t.value || "-"}
                      </Field>
                    ))}
                  </ColumnLayout>
                ) : (
                  <Box color="text-body-secondary">No tags</Box>
                )}
              </Container>
              <ActionErrorAlert error={error} />
            </SpaceBetween>
          ),
        },
      ]}
    />
  );
}
