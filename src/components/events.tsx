"use client";

import { useState } from "react";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Tiles from "@cloudscape-design/components/tiles";
import Toggle from "@cloudscape-design/components/toggle";
import CodeEditor from "@/components/CodeEditor";
import { invalidate, useApi, useInstance } from "@/components/InstanceProvider";
import { api } from "@/lib/api";
import {
  busArn,
  DEFAULT_BUS,
  needsGroupId,
  needsRole,
  patternFromForm,
  SAMPLE_EVENT,
  scheduleExpression,
  TARGET_SERVICES,
  type BusSummary,
  type InputMode,
  type PatternForm,
  type RateUnit,
  type ScheduleForm,
  type TargetForm,
  type TargetService,
} from "@/lib/events";

export function eventsCrumbs(...pages: { text: string; href: string }[]) {
  return [{ text: "Amazon EventBridge", href: "/events" }, ...pages];
}

/** Marks every EventBridge list and detail as stale after a change. */
export async function refreshEvents() {
  await Promise.all(
    ["/api/events/buses", "/api/events/bus", "/api/events/rules", "/api/events/rule", "/api/events/archives", "/api/events/archive", "/api/events/replays", "/api/events/replay"].map((p) => invalidate(p)),
  );
}

export const ruleApi = (bus: string, name: string, part = "") => `/api/events/rule${part}?bus=${encodeURIComponent(bus)}&name=${encodeURIComponent(name)}`;

export function useBuses() {
  return useApi<{ buses: BusSummary[] }>("/api/events/buses");
}

export function BusSelect({ value, onChange, ariaLabel, byArn = false }: { value: string; onChange: (v: string) => void; ariaLabel?: string; byArn?: boolean }) {
  const { data, isLoading } = useBuses();
  const options = (data?.buses ?? []).map((b) => ({ value: byArn ? b.arn : b.name, label: b.name, description: b.description || undefined }));
  return (
    <Select
      ariaLabel={ariaLabel}
      placeholder="Choose an event bus"
      statusType={isLoading ? "loading" : "finished"}
      selectedOption={options.find((o) => o.value === value) ?? (value ? { value, label: byArn ? value.split("/").pop() : value } : null)}
      options={options}
      onChange={({ detail }) => onChange(detail.selectedOption.value!)}
    />
  );
}

// ---------- Event pattern ----------

/** Sample event and Test pattern: checks a pattern against an event with TestEventPattern. */
export function PatternTester({ pattern }: { pattern: string }) {
  const [event, setEvent] = useState(SAMPLE_EVENT);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const test = async () => {
    setBusy(true);
    try {
      const r = await api<{ matched: boolean }>("/api/events/test-pattern", { method: "POST", body: JSON.stringify({ pattern, event }) });
      setResult(r.matched ? { ok: true, text: "Sample event matched the event pattern." } : { ok: false, text: "Sample event didn't match the event pattern." });
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message });
    }
    setBusy(false);
  };
  return (
    <ExpandableSection variant="container" headerText="Sample event - optional" headerDescription="Enter an event to test your pattern against. Its fields match the events EventBridge delivers.">
      <SpaceBetween size="s">
        <CodeEditor ariaLabel="Sample event" value={event} onChange={setEvent} rows={14} />
        <SpaceBetween direction="horizontal" size="s" alignItems="center">
          <Button loading={busy} onClick={test}>
            Test pattern
          </Button>
          {result && <StatusIndicator type={result.ok ? "success" : "error"}>{result.text}</StatusIndicator>}
        </SpaceBetween>
      </SpaceBetween>
    </ExpandableSection>
  );
}

export function PatternFields({ p, set }: { p: PatternForm; set: (p: PatternForm) => void }) {
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Creation method</Header>}>
        <FormField label="Method">
          <Tiles
            value={p.method}
            onChange={({ detail }) => set({ ...p, method: detail.value as PatternForm["method"], json: detail.value === "json" ? patternFromForm(p) : p.json })}
            items={[
              { value: "form", label: "Use pattern form", description: "Match events by their source and detail type." },
              { value: "json", label: "Custom pattern (JSON editor)", description: "Write the pattern in JSON, with any of the filters EventBridge supports." },
            ]}
          />
        </FormField>
      </Container>
      <Container header={<Header variant="h2" description="The events this rule matches. Only events with all the fields and values in the pattern match.">Event pattern</Header>}>
        {p.method === "form" ? (
          <SpaceBetween size="l">
            <ColumnLayout columns={2}>
              <FormField label="Event source" description="The source field of the events, such as com.example.shop." constraintText="Separate values with commas.">
                <Input value={p.sources} placeholder="com.example.shop" onChange={({ detail }) => set({ ...p, sources: detail.value })} />
              </FormField>
              <FormField label="Detail type - optional" description="The detail-type field, such as OrderPlaced." constraintText="Separate values with commas.">
                <Input value={p.detailTypes} placeholder="OrderPlaced" onChange={({ detail }) => set({ ...p, detailTypes: detail.value })} />
              </FormField>
            </ColumnLayout>
            <FormField label="Event pattern" description="The pattern the form makes. Choose Custom pattern (JSON editor) to change it by hand.">
              <CodeEditor ariaLabel="Event pattern preview" value={patternFromForm(p)} readOnly rows={6} />
            </FormField>
          </SpaceBetween>
        ) : (
          <FormField label="Event pattern">
            <CodeEditor ariaLabel="Event pattern" value={p.json} onChange={(json) => set({ ...p, json })} rows={12} />
          </FormField>
        )}
      </Container>
      <PatternTester pattern={patternFromForm(p)} />
    </SpaceBetween>
  );
}

// ---------- Schedule ----------

const UNITS: { value: RateUnit; label: string }[] = [
  { value: "minutes", label: "minutes" },
  { value: "hours", label: "hours" },
  { value: "days", label: "days" },
];

export function ScheduleFields({ s, set }: { s: ScheduleForm; set: (s: ScheduleForm) => void }) {
  return (
    <Container header={<Header variant="h2" description="Times are in UTC. The shortest interval is one minute.">Schedule pattern</Header>}>
      <SpaceBetween size="l">
        <RadioGroup
          value={s.mode}
          onChange={({ detail }) => set({ ...s, mode: detail.value as ScheduleForm["mode"] })}
          items={[
            { value: "cron", label: "A fine-grained schedule that runs at a specific time, such as 8:00 a.m. UTC on the first Monday of every month." },
            { value: "rate", label: "A schedule that runs at a regular rate, such as every 10 minutes." },
          ]}
        />
        {s.mode === "rate" ? (
          <FormField label="Rate expression" description="How often the rule runs.">
            <SpaceBetween direction="horizontal" size="xs">
              <Input type="number" ariaLabel="Value" value={s.value} onChange={({ detail }) => set({ ...s, value: detail.value })} />
              <Select ariaLabel="Unit" selectedOption={UNITS.find((u) => u.value === s.unit)!} options={UNITS} onChange={({ detail }) => set({ ...s, unit: detail.selectedOption.value as RateUnit })} />
            </SpaceBetween>
          </FormField>
        ) : (
          <FormField label="Cron expression" description="Six fields: minutes, hours, day of month, month, day of week and year." constraintText="Use ? in either the day-of-month or the day-of-week field.">
            <Input value={s.cron} placeholder="0 12 * * ? *" onChange={({ detail }) => set({ ...s, cron: detail.value })} />
          </FormField>
        )}
        <Box variant="small">
          Expression: <Box variant="code">{scheduleExpression(s)}</Box>
        </Box>
      </SpaceBetween>
    </Container>
  );
}

// ---------- Targets ----------

interface Resource {
  arn: string;
  name: string;
}

function useResources(service: TargetService | "queues", enabled: boolean): { items: Resource[]; loading: boolean } {
  const path = !enabled
    ? null
    : service === "lambda"
      ? "/api/lambda/functions"
      : service === "sqs" || service === "queues"
        ? "/api/sqs/queues"
        : service === "sns"
          ? "/api/sns/topics"
          : "/api/stepfunctions/state-machines";
  const { data, isLoading } = useApi<{ functions?: Resource[]; queues?: Resource[]; topics?: Resource[]; stateMachines?: Resource[] }>(path);
  return { items: data?.functions ?? data?.queues ?? data?.topics ?? data?.stateMachines ?? [], loading: isLoading };
}

const RESOURCE_NOUN: Record<TargetService, string> = { lambda: "function", sqs: "queue", sns: "topic", sfn: "state machine" };

function ResourceSelect({ service, value, onChange, label, standardOnly }: { service: TargetService | "queues"; value: string; onChange: (arn: string) => void; label: string; standardOnly?: boolean }) {
  const { items, loading } = useResources(service, true);
  const options = items.filter((r) => !standardOnly || !r.arn.endsWith(".fifo")).map((r) => ({ value: r.arn, label: r.name, description: r.arn }));
  return (
    <Select
      ariaLabel={label}
      placeholder={`Choose a ${label}`}
      filteringType="auto"
      statusType={loading ? "loading" : "finished"}
      empty={`No ${label}s in this Region`}
      selectedOption={options.find((o) => o.value === value) ?? (value ? { value, label: value.split(/[:/]/).pop() } : null)}
      options={options}
      onChange={({ detail }) => onChange(detail.selectedOption.value!)}
    />
  );
}

function RoleSelect({ value, onChange }: { value: string; onChange: (arn: string) => void }) {
  const { data, isLoading } = useApi<{ roles: { name: string; arn: string }[] }>("/api/iam/roles");
  const options = (data?.roles ?? []).map((r) => ({ value: r.arn, label: r.name }));
  return (
    <Select
      ariaLabel="Existing role"
      placeholder="Choose a role"
      filteringType="auto"
      statusType={isLoading ? "loading" : "finished"}
      selectedOption={options.find((o) => o.value === value) ?? null}
      options={options}
      onChange={({ detail }) => onChange(detail.selectedOption.value!)}
    />
  );
}

const INPUT_MODES: { value: InputMode; label: string; description: string }[] = [
  { value: "matched", label: "Matched events", description: "Send the whole event." },
  { value: "path", label: "Part of the matched event", description: "Send one part of the event, chosen with a JSON path." },
  { value: "constant", label: "Constant (JSON text)", description: "Send the same JSON every time, instead of the event." },
  { value: "transformer", label: "Input transformer", description: "Pick values from the event and put them into a template." },
];

export function TargetEditor({ t, set, index, onRemove, ownBus }: { t: TargetForm; set: (t: TargetForm) => void; index: number; onRemove?: () => void; ownBus: string }) {
  const { region } = useInstance();
  const service = TARGET_SERVICES.find((s) => s.value === t.service)!;
  return (
    <Container
      header={
        <Header variant="h2" actions={onRemove && <Button onClick={onRemove}>Remove</Button>}>
          Target {index + 1}
        </Header>
      }
    >
      <SpaceBetween size="l">
        <FormField label="Target types" description="Where EventBridge sends the events that match.">
          <RadioGroup
            value={t.kind}
            onChange={({ detail }) => set({ ...t, kind: detail.value as TargetForm["kind"], arn: "" })}
            items={[
              { value: "bus", label: "EventBridge event bus", description: "Send the events to another event bus." },
              { value: "service", label: "AWS service", description: "Send the events to a function, queue, topic or state machine." },
            ]}
          />
        </FormField>
        {t.kind === "bus" ? (
          <FormField label="Event bus for target" description="Another event bus in this account and Region.">
            <BusSelect ariaLabel="Event bus for target" byArn value={t.arn} onChange={(arn) => set({ ...t, arn })} />
            {t.arn === busArn(ownBus, region) && <Box color="text-status-warning">This is the rule&apos;s own event bus: events would loop.</Box>}
          </FormField>
        ) : (
          <SpaceBetween size="l">
            <FormField label="Select a target">
              <Select
                ariaLabel="Select a target"
                selectedOption={{ value: service.value, label: service.label }}
                options={TARGET_SERVICES}
                onChange={({ detail }) => set({ ...t, service: detail.selectedOption.value as TargetService, arn: "" })}
              />
            </FormField>
            <FormField label={service.label}>
              <ResourceSelect service={t.service} label={RESOURCE_NOUN[t.service]} value={t.arn} onChange={(arn) => set({ ...t, arn })} />
            </FormField>
            {needsGroupId(t) && (
              <FormField label="Message group ID" description="A FIFO queue keeps the order of messages within a group.">
                <Input value={t.messageGroupId} onChange={({ detail }) => set({ ...t, messageGroupId: detail.value })} />
              </FormField>
            )}
          </SpaceBetween>
        )}
        {needsRole(t) ? (
          <FormField label="Execution role" description={`EventBridge assumes this role to ${t.kind === "bus" ? "put events on the event bus" : "start executions of the state machine"}.`}>
            <SpaceBetween size="s">
              <RadioGroup
                value={t.role.mode}
                onChange={({ detail }) => set({ ...t, role: { ...t.role, mode: detail.value as TargetForm["role"]["mode"] } })}
                items={[
                  { value: "create", label: "Create a new role for this specific resource" },
                  { value: "existing", label: "Use existing role" },
                ]}
              />
              {t.role.mode === "existing" && <RoleSelect value={t.role.arn} onChange={(arn) => set({ ...t, role: { ...t.role, arn } })} />}
            </SpaceBetween>
          </FormField>
        ) : (
          t.arn && (
            <Alert type="info">
              Saving the rule also lets EventBridge {t.service === "lambda" ? "invoke this function" : t.service === "sqs" ? "send messages to this queue" : "publish to this topic"}: it adds a statement to the {t.service === "lambda" ? "function's resource-based policy" : t.service === "sqs" ? "queue's access policy" : "topic's access policy"}.
            </Alert>
          )
        )}
        {t.kind === "service" && (
          <ExpandableSection headerText="Additional settings">
            <SpaceBetween size="l">
              <FormField label="Configure target input" description="What EventBridge sends to the target.">
                <Select
                  ariaLabel="Configure target input"
                  selectedOption={INPUT_MODES.find((m) => m.value === t.input.mode)!}
                  options={INPUT_MODES}
                  onChange={({ detail }) => set({ ...t, input: { ...t.input, mode: detail.selectedOption.value as InputMode } })}
                />
              </FormField>
              {t.input.mode === "path" && (
                <FormField label="Specify the part of the matched event" description="A JSON path, such as $.detail.">
                  <Input value={t.input.path} onChange={({ detail }) => set({ ...t, input: { ...t.input, path: detail.value } })} />
                </FormField>
              )}
              {t.input.mode === "constant" && (
                <FormField label="Specify the constant in JSON">
                  <CodeEditor ariaLabel="Specify the constant in JSON" value={t.input.constant} onChange={(constant) => set({ ...t, input: { ...t.input, constant } })} rows={6} />
                </FormField>
              )}
              {t.input.mode === "transformer" && (
                <ColumnLayout columns={2}>
                  <FormField label="Input path" description="Names for values in the event, each with a JSON path.">
                    <CodeEditor ariaLabel="Input path" value={t.input.pathsMap} onChange={(pathsMap) => set({ ...t, input: { ...t.input, pathsMap } })} rows={6} />
                  </FormField>
                  <FormField label="Template" description="What to send. Put a name from the input path in angle brackets, such as <source>.">
                    <CodeEditor ariaLabel="Template" value={t.input.template} onChange={(template) => set({ ...t, input: { ...t.input, template } })} rows={6} />
                  </FormField>
                </ColumnLayout>
              )}
              <FormField label="Retry policy" description="How long, and how many times, EventBridge retries when the target fails.">
                <SpaceBetween size="s">
                  <SpaceBetween direction="horizontal" size="xs" alignItems="end">
                    <FormField label="Maximum age of event" description="Hours">
                      <Input type="number" ariaLabel="Hours" value={t.retry.hours} onChange={({ detail }) => set({ ...t, retry: { ...t.retry, hours: detail.value } })} />
                    </FormField>
                    <FormField label=" " description="Minutes">
                      <Input type="number" ariaLabel="Minutes" value={t.retry.minutes} onChange={({ detail }) => set({ ...t, retry: { ...t.retry, minutes: detail.value } })} />
                    </FormField>
                  </SpaceBetween>
                  <FormField label="Retry attempts" constraintText="0 to 185.">
                    <Input type="number" value={t.retry.attempts} onChange={({ detail }) => set({ ...t, retry: { ...t.retry, attempts: detail.value } })} />
                  </FormField>
                </SpaceBetween>
              </FormField>
              <FormField label="Dead-letter queue" description="Events the target couldn't take after the retries go to a standard SQS queue.">
                <SpaceBetween size="s">
                  <RadioGroup
                    value={t.dlq.enabled ? "queue" : "none"}
                    onChange={({ detail }) => set({ ...t, dlq: { ...t.dlq, enabled: detail.value === "queue" } })}
                    items={[
                      { value: "none", label: "None" },
                      { value: "queue", label: "Select an Amazon SQS queue in the current AWS account to use as the dead-letter queue" },
                    ]}
                  />
                  {t.dlq.enabled && <ResourceSelect service="queues" standardOnly label="queue" value={t.dlq.arn} onChange={(arn) => set({ ...t, dlq: { ...t.dlq, arn } })} />}
                </SpaceBetween>
              </FormField>
            </SpaceBetween>
          </ExpandableSection>
        )}
      </SpaceBetween>
    </Container>
  );
}

export const busOptionLabel = (name: string) => (name === DEFAULT_BUS ? "default" : name);

// ---------- Archives ----------

export function ArchiveFields({ f, set, creating }: { f: import("@/lib/events").ArchiveForm; set: (f: import("@/lib/events").ArchiveForm) => void; creating: boolean }) {
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Archive detail</Header>}>
        <SpaceBetween size="l">
          <FormField label="Name" constraintText="Up to 48 characters: letters, numbers and . - _ You can't change it later.">
            <Input value={f.name} disabled={!creating} placeholder="Enter a name for the archive" onChange={({ detail }) => set({ ...f, name: detail.value })} />
          </FormField>
          <FormField label="Description - optional">
            <Input value={f.description} onChange={({ detail }) => set({ ...f, description: detail.value })} />
          </FormField>
          <FormField label="Source" description="The event bus whose events the archive keeps. You can't change it later.">
            {creating ? <BusSelect ariaLabel="Source" byArn value={f.source} onChange={(source) => set({ ...f, source })} /> : <Box>{f.source.split("/").pop()}</Box>}
          </FormField>
          <FormField label="Retention period">
            <SpaceBetween size="s">
              <RadioGroup
                value={f.retention}
                onChange={({ detail }) => set({ ...f, retention: detail.value as typeof f.retention })}
                items={[
                  { value: "indefinite", label: "Indefinite", description: "Keep the events until you delete the archive." },
                  { value: "days", label: "Days", description: "Delete events older than this." },
                ]}
              />
              {f.retention === "days" && <Input type="number" ariaLabel="Days" value={f.days} onChange={({ detail }) => set({ ...f, days: detail.value })} />}
            </SpaceBetween>
          </FormField>
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2" description="Archive only the events that match a pattern. Without one, the archive keeps every event on the bus.">Filter events - optional</Header>}>
        <SpaceBetween size="l">
          <Toggle checked={f.filter} onChange={({ detail }) => set({ ...f, filter: detail.checked })}>
            Filter events with an event pattern
          </Toggle>
          {f.filter && (
            <FormField label="Event pattern">
              <CodeEditor ariaLabel="Event pattern" value={f.pattern} onChange={(pattern) => set({ ...f, pattern })} rows={8} />
            </FormField>
          )}
        </SpaceBetween>
      </Container>
      {f.filter && <PatternTester pattern={f.pattern} />}
    </SpaceBetween>
  );
}

const REPLAY_STATUS: Record<string, { type: "success" | "error" | "in-progress" | "stopped" | "pending"; label: string }> = {
  STARTING: { type: "pending", label: "Starting" },
  RUNNING: { type: "in-progress", label: "Running" },
  CANCELLING: { type: "in-progress", label: "Cancelling" },
  COMPLETED: { type: "success", label: "Completed" },
  CANCELLED: { type: "stopped", label: "Cancelled" },
  FAILED: { type: "error", label: "Failed" },
};

export function ReplayStatus({ state }: { state: string }) {
  const s = REPLAY_STATUS[state] ?? { type: "pending" as const, label: state };
  return <StatusIndicator type={s.type}>{s.label}</StatusIndicator>;
}
