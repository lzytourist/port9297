"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Multiselect from "@cloudscape-design/components/multiselect";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Spinner from "@cloudscape-design/components/spinner";
import Textarea from "@cloudscape-design/components/textarea";
import Tiles from "@cloudscape-design/components/tiles";
import { TagsStep } from "@/components/cloudwatch-alarms";
import { cwCrumbs, decodeState, refreshAlarms } from "@/components/cloudwatch";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { muteRuleFormError, parseMuteDuration, type MuteRuleForm } from "@/lib/cloudwatch";
import type { AlarmSummary, MuteRule } from "@/server/services/cloudwatch";

const blank = (alarms: string[] = []): MuteRuleForm => ({ name: "", description: "", type: "recurring", cron: "0 2 * * *", at: "", durationValue: 2, durationUnit: "hours", timezone: "UTC", startDate: "", expireDate: "", alarms, tags: [] });
const ZONES = ["UTC", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Sao_Paulo", "Europe/London", "Europe/Paris", "Europe/Berlin", "Asia/Dhaka", "Asia/Kolkata", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney"];
const local = (iso?: string) => (iso ? iso.slice(0, 16) : "");

function CreateMuteRule() {
  const params = useSearchParams();
  const editName = params.get("edit");
  useBreadcrumbs(cwCrumbs("mute-rules", { text: editName ? `Edit ${editName}` : "Create mute rule", href: "#" }));
  const { data: rule, error } = useApi<MuteRule>(editName ? `/api/cloudwatch/mute-rule?name=${encodeURIComponent(editName)}` : null);
  if (editName && error) return <Alert type="error" header="Couldn't load the mute rule">{error.message}</Alert>;
  if (editName && !rule) return <Spinner size="large" />;
  let initial = blank(decodeState<string[]>(params.get("alarms")) ?? []);
  if (rule) {
    const d = parseMuteDuration(rule.duration);
    const at = /^at\((.+)\)$/.exec(rule.expression)?.[1] ?? "";
    const cron = /^cron\((.+)\)$/.exec(rule.expression)?.[1] ?? "";
    initial = { ...initial, name: rule.name, description: rule.description, type: at ? "one-time" : "recurring", cron: cron || initial.cron, at: at.slice(0, 16), durationValue: d.value, durationUnit: d.unit, timezone: rule.timezone || "UTC", startDate: local(rule.startDate), expireDate: local(rule.expireDate), alarms: rule.alarms };
  }
  return <MuteRuleFormView initial={initial} editName={editName} />;
}

function MuteRuleFormView({ initial, editName }: { initial: MuteRuleForm; editName: string | null }) {
  const router = useRouter();
  const run = useAction();
  const { data: alarms } = useApi<{ alarms: AlarmSummary[] }>("/api/cloudwatch/alarms");
  const [form, setForm] = useState(initial);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const set = (patch: Partial<MuteRuleForm>) => setForm({ ...form, ...patch });
  const problem = muteRuleFormError(form);
  const submit = async () => {
    setTried(true);
    if (problem) return;
    setBusy(true);
    const body = { form: { ...form, startDate: form.startDate ? new Date(`${form.startDate}Z`).toISOString() : "", expireDate: form.expireDate ? new Date(`${form.expireDate}Z`).toISOString() : "" }, update: Boolean(editName) };
    const r = await run(() => api("/api/cloudwatch/mute-rules", { method: "POST", body: JSON.stringify(body) }), editName ? `Successfully updated mute rule ${form.name}.` : `Successfully created mute rule ${form.name}.`, { inlineError: true, successPath: "/cloudwatch/alarms/mute-rules" });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    await refreshAlarms();
    router.push("/cloudwatch/alarms/mute-rules");
  };
  return (
      <Form
        header={<Header variant="h1" description="Mute alarm actions during a recurring or one-time window. The alarms keep evaluating and changing state; only their actions are muted.">{editName ? `Edit mute rule ${editName}` : "Create mute rule"}</Header>}
        errorText={tried ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push("/cloudwatch/alarms/mute-rules")}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={submit}>
              {editName ? "Save changes" : "Create mute rule"}
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Details</Header>}>
            <SpaceBetween size="l">
              <FormField label="Name" constraintText={editName ? "You can't change the name." : "Up to 255 characters."}>
                <Input value={form.name} disabled={Boolean(editName)} onChange={({ detail }) => set({ name: detail.value })} />
              </FormField>
              <FormField label="Description - optional">
                <Textarea value={form.description} rows={2} onChange={({ detail }) => set({ description: detail.value })} />
              </FormField>
            </SpaceBetween>
          </Container>
          <Container header={<Header variant="h2">Schedule</Header>}>
            <SpaceBetween size="l">
              <FormField label="Mute type">
                <Tiles
                  value={form.type}
                  onChange={({ detail }) => set({ type: detail.value as MuteRuleForm["type"] })}
                  items={[
                    { value: "recurring", label: "Recurring", description: "Mute on a cron schedule, for example every night at 02:00." },
                    { value: "one-time", label: "One-time", description: "Mute once, starting at a date and time." },
                  ]}
                />
              </FormField>
              {form.type === "recurring" ? (
                <FormField label="Cron expression" description="Five fields: minute, hour, day of month, month, day of week." constraintText="For example 0 2 * * * (every day at 02:00) or 0 22 * * FRI (Fridays at 22:00).">
                  <Input value={form.cron} onChange={({ detail }) => set({ cron: detail.value })} />
                </FormField>
              ) : (
                <FormField label="Starts at">
                  <input type="datetime-local" aria-label="Starts at" value={form.at} onChange={(e) => set({ at: e.target.value })} />
                </FormField>
              )}
              <ColumnLayout columns={2}>
                <FormField label="Duration" description="How long each mute window lasts, up to 15 days.">
                  <SpaceBetween direction="horizontal" size="xs">
                    <Input type="number" ariaLabel="Duration" value={String(form.durationValue)} onChange={({ detail }) => set({ durationValue: Number(detail.value) })} />
                    <Select
                      selectedOption={{ value: form.durationUnit, label: form.durationUnit[0].toUpperCase() + form.durationUnit.slice(1) }}
                      options={["minutes", "hours", "days"].map((u) => ({ value: u, label: u[0].toUpperCase() + u.slice(1) }))}
                      onChange={({ detail }) => set({ durationUnit: detail.selectedOption.value as MuteRuleForm["durationUnit"] })}
                      ariaLabel="Duration unit"
                    />
                  </SpaceBetween>
                </FormField>
                <FormField label="Time zone">
                  <Select selectedOption={{ value: form.timezone, label: form.timezone }} filteringType="auto" options={[...new Set([form.timezone, ...ZONES])].map((z) => ({ value: z, label: z }))} onChange={({ detail }) => set({ timezone: detail.selectedOption.value! })} />
                </FormField>
              </ColumnLayout>
              {form.type === "recurring" && (
                <ColumnLayout columns={2}>
                  <FormField label="Start date - optional" description="The rule takes effect from this time (UTC).">
                    <input type="datetime-local" aria-label="Start date" value={form.startDate} onChange={(e) => set({ startDate: e.target.value })} />
                  </FormField>
                  <FormField label="End date - optional" description="The rule expires at this time (UTC).">
                    <input type="datetime-local" aria-label="End date" value={form.expireDate} onChange={(e) => set({ expireDate: e.target.value })} />
                  </FormField>
                </ColumnLayout>
              )}
            </SpaceBetween>
          </Container>
          <Container header={<Header variant="h2">Alarms to mute</Header>}>
            <FormField label="Alarms" description="Up to 100 alarms.">
              <Multiselect
                selectedOptions={form.alarms.map((a) => ({ value: a, label: a }))}
                options={[...new Set([...(alarms?.alarms ?? []).map((a) => a.name), ...form.alarms])].map((a) => ({ value: a, label: a }))}
                filteringType="auto"
                placeholder="Choose alarms"
                statusType={alarms ? "finished" : "loading"}
                onChange={({ detail }) => set({ alarms: detail.selectedOptions.map((o) => o.value!) })}
              />
            </FormField>
          </Container>
          {!editName && <TagsStep tags={form.tags} onChange={(tags) => set({ tags })} />}
          <ActionErrorAlert error={error} />
          {form.type === "recurring" && !problem && <Box color="text-body-secondary">Mutes cron({form.cron}) in {form.timezone} for {form.durationValue} {form.durationUnit}.</Box>}
        </SpaceBetween>
      </Form>
  );
}

export default function CreateMuteRulePage() {
  return (
    <Suspense>
      <CreateMuteRule />
    </Suspense>
  );
}
