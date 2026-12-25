"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import DatePicker from "@cloudscape-design/components/date-picker";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Multiselect from "@cloudscape-design/components/multiselect";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import TimeInput from "@cloudscape-design/components/time-input";
import { eventsCrumbs, refreshEvents } from "@/components/events";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { busOfArn, defaultReplayForm, replayFormError, replayHref, type ArchiveSummary, type ReplayForm, type RuleSummary } from "@/lib/events";

export default function StartReplayPage() {
  return (
    <Suspense>
      <StartReplay />
    </Suspense>
  );
}

function When({ label, value, set }: { label: string; value: ReplayForm["start"]; set: (v: ReplayForm["start"]) => void }) {
  return (
    <FormField label={label} description="In UTC.">
      <SpaceBetween direction="horizontal" size="xs">
        <DatePicker ariaLabel={`${label} date`} value={value.date.replaceAll("-", "/")} placeholder="YYYY/MM/DD" onChange={({ detail }) => set({ ...value, date: detail.value.replaceAll("/", "-") })} />
        <TimeInput ariaLabel={`${label} time`} value={value.time} format="hh:mm" placeholder="hh:mm" onChange={({ detail }) => set({ ...value, time: detail.value })} />
      </SpaceBetween>
    </FormField>
  );
}

function StartReplay() {
  useBreadcrumbs(eventsCrumbs({ text: "Replays", href: "/events/replays" }, { text: "Start new replay", href: "#" }));
  const router = useRouter();
  const run = useAction();
  const initialArchive = useSearchParams().get("archive") ?? "";
  const [now] = useState(() => new Date());
  const [f, setF] = useState<ReplayForm>(() => defaultReplayForm(now, initialArchive));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const archives = useApi<{ archives: ArchiveSummary[] }>("/api/events/archives");
  const archive = archives.data?.archives.find((a) => a.name === f.archive);
  const bus = archive ? busOfArn(archive.sourceArn) : "";
  const rules = useApi<{ rules: RuleSummary[] }>(bus ? `/api/events/rules?bus=${encodeURIComponent(bus)}` : null);
  const problem = replayFormError(f, now);
  return (
    <ContentLayout header={<Header variant="h1">Start new replay</Header>}>
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push("/events/replays")}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                setBusy(true);
                const done = await run(() => api("/api/events/replays", { method: "POST", body: JSON.stringify({ form: f }) }), `Replay ${f.name} was started.`, { successPath: "/events/replay", inlineError: true });
                setBusy(false);
                if (done.ok) {
                  await refreshEvents();
                  router.push(replayHref(f.name));
                } else setError(done.error);
              }}
            >
              Start replay
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Replay details</Header>}>
            <SpaceBetween size="l">
              <FormField label="Name" constraintText="Up to 64 characters: letters, numbers and . - _">
                <Input value={f.name} placeholder="Enter a name for the replay" onChange={({ detail }) => setF({ ...f, name: detail.value })} />
              </FormField>
              <FormField label="Description - optional">
                <Input value={f.description} onChange={({ detail }) => setF({ ...f, description: detail.value })} />
              </FormField>
              <FormField label="Source" description="The archive to replay events from.">
                <Select
                  ariaLabel="Source"
                  placeholder="Choose an archive"
                  statusType={archives.isLoading ? "loading" : "finished"}
                  empty="No archives"
                  selectedOption={f.archive ? { value: f.archive, label: f.archive } : null}
                  options={(archives.data?.archives ?? []).map((a) => ({ value: a.name, label: a.name, description: `Event bus: ${busOfArn(a.sourceArn)}` }))}
                  onChange={({ detail }) => setF({ ...f, archive: detail.selectedOption.value!, rules: [] })}
                />
              </FormField>
              <FormField label="Destination" description="Archived events can only be replayed to the event bus they came from.">
                <Box>{bus || "-"}</Box>
              </FormField>
              <FormField label="Specify rules">
                <SpaceBetween size="s">
                  <RadioGroup
                    value={f.allRules ? "all" : "some"}
                    onChange={({ detail }) => setF({ ...f, allRules: detail.value === "all" })}
                    items={[
                      { value: "all", label: "All rules", description: "Every rule on the bus gets the replayed events." },
                      { value: "some", label: "Specify rules", description: "Only the rules you choose get them." },
                    ]}
                  />
                  {!f.allRules && (
                    <Multiselect
                      ariaLabel="Rules"
                      placeholder="Choose rules"
                      statusType={rules.isLoading ? "loading" : "finished"}
                      selectedOptions={f.rules.map((arn) => ({ value: arn, label: arn.split("/").pop() }))}
                      options={(rules.data?.rules ?? []).filter((r) => !r.scheduleExpression).map((r) => ({ value: r.arn, label: r.name }))}
                      onChange={({ detail }) => setF({ ...f, rules: detail.selectedOptions.map((o) => o.value!) })}
                    />
                  )}
                </SpaceBetween>
              </FormField>
            </SpaceBetween>
          </Container>
          <Container header={<Header variant="h2" description="Only events archived in this time frame are replayed.">Replay time frame</Header>}>
            <ColumnLayout columns={2}>
              <When label="Start time" value={f.start} set={(start) => setF({ ...f, start })} />
              <When label="End time" value={f.end} set={(end) => setF({ ...f, end })} />
            </ColumnLayout>
          </Container>
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
