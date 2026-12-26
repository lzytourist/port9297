"use client";

import { useState } from "react";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Textarea from "@cloudscape-design/components/textarea";
import Toggle from "@cloudscape-design/components/toggle";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { FormModal } from "@/components/secrets";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { EC2_ACTIONS, MAX_TAGS, STATE_LABELS, tagsError, type ActionKind, type AlarmAction, type AlarmState, type TagPair } from "@/lib/cloudwatch";
import type { FunctionSummary } from "@/lib/lambda";
import type { TopicSummary } from "@/lib/sns";

const STATES: AlarmState[] = ["ALARM", "OK", "INSUFFICIENT_DATA"];

// ---------- Configure actions ----------

/**
 * Configure actions: Notification (SNS), Lambda action and EC2 action sections, each with
 * an alarm state trigger. EC2 actions only apply to metric alarms on an instance.
 */
export function ActionsEditor({ actions, onChange, kinds = ["sns", "lambda", "ec2"], ec2Hint }: { actions: AlarmAction[]; onChange: (a: AlarmAction[]) => void; kinds?: ActionKind[]; ec2Hint?: string }) {
  const add = (kind: ActionKind) => onChange([...actions, { state: "ALARM", kind, target: kind === "ec2" ? "stop" : "" }]);
  const section = (kind: ActionKind, title: string, addLabel: string, description: string) => (
    <Container header={<Header variant="h2" description={description}>{title}</Header>}>
      <SpaceBetween size="m">
        {actions.map((a, i) =>
          a.kind === kind ? (
            <ActionCard key={i} action={a} ec2Hint={ec2Hint} onChange={(next) => onChange(actions.map((x, j) => (j === i ? next : x)))} onRemove={() => onChange(actions.filter((_, j) => j !== i))} />
          ) : null,
        )}
        <Box>
          <Button onClick={() => add(kind)}>{addLabel}</Button>
        </Box>
      </SpaceBetween>
    </Container>
  );
  return (
    <SpaceBetween size="l">
      {kinds.includes("sns") && section("sns", "Notification", "Add notification", "Send a message to an SNS topic when the alarm enters a state.")}
      {kinds.includes("lambda") && section("lambda", "Lambda action", "Add Lambda action", "Invoke a Lambda function when the alarm enters a state.")}
      {kinds.includes("ec2") && section("ec2", "EC2 action", "Add EC2 action", "Stop, terminate, reboot or recover the instance the metric is for.")}
    </SpaceBetween>
  );
}

function ActionCard({ action, onChange, onRemove, ec2Hint }: { action: AlarmAction; onChange: (a: AlarmAction) => void; onRemove: () => void; ec2Hint?: string }) {
  return (
    <Container>
      <SpaceBetween size="m">
        <FormField label="Alarm state trigger" description="Define the alarm state that will trigger this action.">
          <RadioGroup value={action.state} onChange={({ detail }) => onChange({ ...action, state: detail.value as AlarmState })} items={STATES.map((s) => ({ value: s, label: STATE_LABELS[s], description: s === "ALARM" ? "The metric or expression is outside of the defined threshold." : s === "OK" ? "The metric or expression is within the defined threshold." : "The alarm has just started or not enough data is available." }))} />
        </FormField>
        {action.kind === "sns" && <SnsTarget value={action.target} onChange={(target) => onChange({ ...action, target })} />}
        {action.kind === "lambda" && <LambdaTarget value={action.target} onChange={(target) => onChange({ ...action, target })} />}
        {action.kind === "ec2" && (
          <FormField label="Take the following action..." description={ec2Hint}>
            <RadioGroup value={action.target} onChange={({ detail }) => onChange({ ...action, target: detail.value })} items={EC2_ACTIONS} />
          </FormField>
        )}
        <Box float="right">
          <Button onClick={onRemove}>Remove</Button>
        </Box>
      </SpaceBetween>
    </Container>
  );
}

function SnsTarget({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const run = useAction();
  const { data, mutate } = useApi<{ topics: TopicSummary[] }>("/api/sns/topics");
  const topics = data?.topics ?? [];
  const [mode, setMode] = useState<"existing" | "new" | "arn">(value && !topics.some((t) => t.arn === value) && data ? "arn" : "existing");
  const [name, setName] = useState("");
  const [emails, setEmails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const create = async () => {
    setBusy(true);
    const r = await run(() => api<{ arn: string }>("/api/cloudwatch/topic", { method: "POST", body: JSON.stringify({ name, emails: emails.split(/[,\s]+/) }) }), (x) => `Created topic ${name}. Subscriptions are pending confirmation: ${x.arn}`, { inlineError: true });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setError(null);
    await mutate();
    await invalidate("/api/sns/topics");
    onChange(r.value.arn);
    setMode("existing");
  };
  const selected = topics.find((t) => t.arn === value);
  return (
    <SpaceBetween size="s">
      <FormField label="Send a notification to the following SNS topic" description="Define the SNS (Simple Notification Service) topic that will receive the notification.">
        <RadioGroup
          value={mode}
          onChange={({ detail }) => setMode(detail.value as typeof mode)}
          items={[
            { value: "existing", label: "Select an existing SNS topic" },
            { value: "new", label: "Create new topic" },
            { value: "arn", label: "Use topic ARN to notify other accounts" },
          ]}
        />
      </FormField>
      {mode === "existing" && (
        <FormField label="Send a notification to...">
          <Select
            selectedOption={selected ? { value: selected.arn, label: selected.name } : null}
            placeholder="Choose a topic"
            filteringType="auto"
            empty="No topics. Create one with Create new topic."
            options={topics.map((t) => ({ value: t.arn, label: t.name, description: t.arn }))}
            onChange={({ detail }) => onChange(detail.selectedOption.value!)}
          />
        </FormField>
      )}
      {mode === "new" && (
        <SpaceBetween size="s">
          <FormField label="Create a new topic..." constraintText="Topic names can contain only letters, numbers, hyphens (-) and underscores (_), up to 256 characters.">
            <Input value={name} placeholder="Default_CloudWatch_Alarms_Topic" onChange={({ detail }) => setName(detail.value)} />
          </FormField>
          <FormField label="Email endpoints that will receive the notification..." description="Add a comma-separated list of email addresses. Each address will be added as a subscription to the topic above.">
            <Textarea value={emails} placeholder="user1@example.com, user2@example.com" onChange={({ detail }) => setEmails(detail.value)} rows={2} />
          </FormField>
          <Box>
            <Button onClick={create} loading={busy}>
              Create topic
            </Button>
          </Box>
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      )}
      {mode === "arn" && (
        <FormField label="Topic ARN" constraintText="For example arn:aws:sns:us-east-1:111122223333:MyTopic">
          <Input value={value} onChange={({ detail }) => onChange(detail.value.trim())} />
        </FormField>
      )}
    </SpaceBetween>
  );
}

function LambdaTarget({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { data } = useApi<{ functions: FunctionSummary[] }>("/api/lambda/functions");
  const fns = data?.functions ?? [];
  const [arnMode, setArnMode] = useState(false);
  const selected = fns.find((f) => f.arn === value);
  return (
    <SpaceBetween size="s">
      <FormField label="Invoke a Lambda function">
        <RadioGroup
          value={arnMode ? "arn" : "existing"}
          onChange={({ detail }) => setArnMode(detail.value === "arn")}
          items={[
            { value: "existing", label: "Select a function" },
            { value: "arn", label: "Enter a function ARN" },
          ]}
        />
      </FormField>
      {arnMode ? (
        <FormField label="Function ARN">
          <Input value={value} onChange={({ detail }) => onChange(detail.value.trim())} />
        </FormField>
      ) : (
        <FormField label="Function" description="CloudWatch needs permission to invoke the function (a resource-based policy allowing lambda.alarms.cloudwatch.amazonaws.com).">
          <Select
            selectedOption={selected ? { value: selected.arn, label: selected.name } : null}
            placeholder="Choose a function"
            filteringType="auto"
            empty="No functions."
            options={fns.map((f) => ({ value: f.arn, label: f.name, description: f.runtime }))}
            onChange={({ detail }) => onChange(detail.selectedOption.value!)}
          />
        </FormField>
      )}
    </SpaceBetween>
  );
}

/** The actions an alarm has, grouped as the details page shows them. */
export function ActionsSummary({ actions, enabled }: { actions: AlarmAction[]; enabled: boolean }) {
  if (!actions.length) return <Box color="text-body-secondary">No actions.</Box>;
  return (
    <SpaceBetween size="xs">
      {!enabled && <Box color="text-status-warning">Actions are disabled: the alarm changes state but takes no actions.</Box>}
      {actions.map((a, i) => (
        <Box key={i}>
          When in <b>{STATE_LABELS[a.state]}</b>: {a.kind === "sns" ? "send a notification to" : a.kind === "lambda" ? "invoke" : ""} {a.kind === "ec2" ? EC2_ACTIONS.find((x) => x.value === a.target)?.label ?? a.target : <Box variant="code">{a.target}</Box>}
        </Box>
      ))}
    </SpaceBetween>
  );
}

// ---------- Tags ----------

export function TagsStep({ tags, onChange }: { tags: TagPair[]; onChange: (t: TagPair[]) => void }) {
  return (
    <Container header={<Header variant="h2" description="A tag is a label that you assign to a resource. Each tag has a key and an optional value.">Tags - optional</Header>}>
      <S3TagsEditor tags={tags} onChange={onChange} max={MAX_TAGS} />
    </Container>
  );
}

/** Manage tags for an alarm, mute rule, metric stream or rule (TagResource / UntagResource). */
export function CwTagsModal({ arn, tags, onDismiss, onSaved }: { arn: string; tags: TagPair[]; onDismiss: () => void; onSaved: () => Promise<unknown> }) {
  const [value, setValue] = useState(tags);
  return (
    <FormModal
      title="Manage tags"
      submitLabel="Save changes"
      size="large"
      onDismiss={onDismiss}
      problem={tagsError(value)}
      onSubmit={async (run) => {
        const r = await run(() => api("/api/cloudwatch/tags", { method: "PUT", body: JSON.stringify({ arn, tags: value }) }), "Successfully saved the tags.", { inlineError: true });
        if (r.ok) {
          await onSaved();
          onDismiss();
        }
        return r;
      }}
    >
      <S3TagsEditor tags={value} onChange={setValue} max={MAX_TAGS} />
    </FormModal>
  );
}

/** Actions enabled toggle (the console's "Alarm actions - enabled" setting). */
export function ActionsEnabledToggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Toggle checked={value} onChange={({ detail }) => onChange(detail.checked)} description="When disabled, the alarm still changes state but takes no actions.">
      Alarm actions enabled
    </Toggle>
  );
}
