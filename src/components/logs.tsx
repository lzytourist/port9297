"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ContentLayout from "@cloudscape-design/components/content-layout";
import DateRangePicker, { type DateRangePickerProps } from "@cloudscape-design/components/date-range-picker";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import RadioGroup from "@cloudscape-design/components/radio-group";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import { ConsoleLink } from "@/components/ConsoleLink";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import RetentionSelect from "@/components/RetentionSelect";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { groupHref, streamHref, type LogEvent, type LogGroupSummary } from "@/lib/logs";

// ---------- Data ----------

export const groupPath = (name: string, part?: string) => `/api/logs/group?${new URLSearchParams({ name, ...(part ? { part } : {}) })}`;
export const useLogGroup = (name: string | null) => useApi<LogGroupSummary>(name ? groupPath(name) : null);

/** Marks what the log group pages show as stale (the group, its tabs and the list), after a change. */
export async function refreshGroup(name: string) {
  void name;
  await Promise.all([invalidate("/api/logs/group"), invalidate("/api/logs/groups"), invalidate("/api/logs/streams")]);
}

export const detailsHref = (name: string, tab?: string) => `${groupHref(name)}${tab ? `&tab=${tab}` : ""}`;

export function groupCrumbs(name?: string, page?: { text: string; href: string }) {
  return [
    { text: "CloudWatch", href: "/logs/groups" },
    { text: "Log groups", href: "/logs/groups" },
    ...(name ? [{ text: name, href: groupHref(name) }] : []),
    ...(page ? [page] : []),
  ];
}

/** Changes one log group setting through PUT /api/logs/group. */
export const putSetting = (name: string, setting: string, value: unknown) =>
  api(`/api/logs/group`, { method: "PUT", body: JSON.stringify({ name, setting, value }) });

// ---------- Edit pages ----------

interface EditProps<T> {
  title: string;
  description?: string;
  /** The details tab to go back to. */
  tab: string;
  /** Extra data the form needs before it can start (for example the current policy). */
  load?: string;
  initial: (group: LogGroupSummary, loaded: unknown) => T;
  render: (value: T, setValue: (v: T) => void, group: LogGroupSummary) => React.ReactNode;
  submit: (name: string, value: T) => Promise<unknown>;
  error?: (v: T, group: LogGroupSummary) => string | null;
  success: string;
  saveLabel?: string;
  /** Extra paths to mark stale after saving. */
  refresh?: string[];
}

/** A log group's edit page (`?name=`): loads the group, shows a form, saves, returns to a tab. */
export function GroupEditPage<T>(props: EditProps<T>) {
  return (
    <Suspense>
      <GroupEditLoader {...props} />
    </Suspense>
  );
}

function GroupEditLoader<T>(props: EditProps<T>) {
  const name = useSearchParams().get("name") ?? "";
  const { data: group, error } = useLogGroup(name);
  const extra = useApi<unknown>(props.load ? groupPath(name, props.load) : null, { revalidateOnMount: true, dedupingInterval: 0 });
  useBreadcrumbs(groupCrumbs(name, { text: props.title, href: "#" }));
  const failure = error ?? extra.error;
  if (failure) return <Alert type="error" header="Couldn't load the log group">{failure.message}</Alert>;
  if (!group || (props.load && extra.data === undefined)) return <StatusIndicator type="loading">Loading log group</StatusIndicator>;
  return <GroupEditForm {...props} name={name} group={group} loaded={extra.data} />;
}

function GroupEditForm<T>(props: EditProps<T> & { name: string; group: LogGroupSummary; loaded: unknown }) {
  const router = useRouter();
  const run = useAction();
  const [value, setValue] = useState<T>(() => props.initial(props.group, props.loaded));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const back = detailsHref(props.name, props.tab);
  const problem = props.error?.(value, props.group) ?? null;
  return (
    <ContentLayout header={<Header variant="h1" description={props.description}>{props.title}</Header>}>
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(back)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                setBusy(true);
                const done = await run(() => props.submit(props.name, value), props.success, { successPath: "/logs/groups/details", inlineError: true });
                setBusy(false);
                if (done.ok) {
                  await Promise.all([refreshGroup(props.name), ...(props.refresh ?? []).map((p) => invalidate(p))]);
                  router.push(back);
                } else setError(done.error);
              }}
            >
              {props.saveLabel ?? "Save changes"}
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          {props.render(value, setValue, props.group)}
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}

// ---------- Dialogs ----------

/** "Edit retention setting": "Expire events after", for one or more log groups. */
export function RetentionModal({ groups, onDismiss, onDone }: { groups: LogGroupSummary[]; onDismiss: () => void; onDone: () => void }) {
  const run = useAction();
  const [days, setDays] = useState(groups.length === 1 ? (groups[0].retentionDays ?? 0) : 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  return (
    <Modal
      visible
      onDismiss={onDismiss}
      header="Edit retention setting"
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setBusy(true);
                const done = await run(
                  async () => {
                    for (const g of groups) await putSetting(g.name, "retention", days || null);
                  },
                  groups.length === 1 ? `The retention setting for ${groups[0].name} was updated.` : `The retention setting for ${groups.length} log groups was updated.`,
                  { inlineError: true },
                );
                setBusy(false);
                if (done.ok) {
                  await Promise.all(groups.map((g) => refreshGroup(g.name)));
                  onDone();
                } else setError(done.error);
              }}
            >
              Save
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box>{groups.length === 1 ? groups[0].name : `${groups.length} log groups`}</Box>
        <FormField label="Expire events after" description="Events older than this are deleted. Deletion can take up to 72 hours after an event expires.">
          <RetentionSelect value={days} onChange={setDays} />
        </FormField>
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Modal>
  );
}

/** "Edit deletion protection". */
export function DeletionProtectionModal({ group, onDismiss, onDone }: { group: LogGroupSummary; onDismiss: () => void; onDone: () => void }) {
  const run = useAction();
  const [on, setOn] = useState(group.deletionProtection);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  return (
    <Modal
      visible
      onDismiss={onDismiss}
      header="Edit deletion protection"
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setBusy(true);
                const done = await run(() => putSetting(group.name, "deletionProtection", on), `Deletion protection for ${group.name} was turned ${on ? "on" : "off"}.`, { inlineError: true });
                setBusy(false);
                if (done.ok) {
                  await refreshGroup(group.name);
                  onDone();
                } else setError(done.error);
              }}
            >
              Save changes
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <FormField label="Deletion protection" description="While deletion protection is on, the log group can't be deleted.">
          <RadioGroup
            value={on ? "on" : "off"}
            onChange={({ detail }) => setOn(detail.value === "on")}
            items={[
              { value: "on", label: "Enabled" },
              { value: "off", label: "Disabled" },
            ]}
          />
        </FormField>
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Modal>
  );
}

/** "Delete log group(s)": typing "delete" confirms. */
export function DeleteGroupsModal({ groups, onDismiss, onDeleted }: { groups: LogGroupSummary[]; onDismiss: () => void; onDeleted: () => void }) {
  const run = useAction();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const one = groups.length === 1;
  return (
    <Modal
      visible
      onDismiss={onDismiss}
      header={one ? "Delete log group" : `Delete ${groups.length} log groups`}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={typed !== "delete"}
              onClick={async () => {
                setBusy(true);
                const done = await run(
                  async () => {
                    for (const g of groups) await api(`/api/logs/groups?name=${encodeURIComponent(g.name)}`, { method: "DELETE" });
                  },
                  one ? `The log group ${groups[0].name} was deleted.` : `${groups.length} log groups were deleted.`,
                  { successPath: "/logs/groups", inlineError: true },
                );
                setBusy(false);
                await invalidate("/api/logs/groups");
                if (done.ok) onDeleted();
                else setError(done.error);
              }}
            >
              Delete
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box>
          {one ? <>The log group {groups[0].name} and all of its log streams and events will be deleted.</> : "These log groups and all of their log streams and events will be deleted."} You
          can&apos;t undo this.
        </Box>
        {!one && (
          <ul>
            {groups.map((g) => (
              <li key={g.name}>{g.name}</li>
            ))}
          </ul>
        )}
        <FormField label={<>To confirm deletion, enter <i>delete</i> in the text input field.</>}>
          <Input value={typed} placeholder="delete" onChange={({ detail }) => setTyped(detail.value)} />
        </FormField>
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Modal>
  );
}

// ---------- Time range ----------

export type TimeRange = DateRangePickerProps.Value | null;

const UNIT_MS: Record<string, number> = { second: 1000, minute: 60_000, hour: 3_600_000, day: 86_400_000, week: 7 * 86_400_000, month: 30 * 86_400_000, year: 365 * 86_400_000 };

/** A range as epoch milliseconds; null means all time. `now` is passed in so callers stay pure. */
export function rangeTimes(range: TimeRange, now: number): { start?: number; end?: number } {
  if (!range) return {};
  if (range.type === "relative") return { start: now - range.amount * (UNIT_MS[range.unit] ?? 60_000), end: now };
  return { start: Date.parse(range.startDate), end: Date.parse(range.endDate) };
}

const RELATIVE_OPTIONS: DateRangePickerProps.RelativeOption[] = [
  { key: "1m", amount: 1, unit: "minute", type: "relative" },
  { key: "30m", amount: 30, unit: "minute", type: "relative" },
  { key: "1h", amount: 1, unit: "hour", type: "relative" },
  { key: "12h", amount: 12, unit: "hour", type: "relative" },
  { key: "1d", amount: 1, unit: "day", type: "relative" },
  { key: "1w", amount: 1, unit: "week", type: "relative" },
];

/** The console's time range control: relative presets, or an absolute range. */
export function TimeRangePicker({ value, onChange, allowClear = true }: { value: TimeRange; onChange: (r: TimeRange) => void; allowClear?: boolean }) {
  return (
    <DateRangePicker
      value={value}
      onChange={({ detail }) => onChange(detail.value)}
      relativeOptions={RELATIVE_OPTIONS}
      isValidRange={(r) => {
        if (r?.type === "absolute" && (!r.startDate || !r.endDate || Date.parse(r.startDate) >= Date.parse(r.endDate))) {
          return { valid: false, errorMessage: "Choose a start before the end." };
        }
        return { valid: true };
      }}
      placeholder="Filter by a date and time range"
      showClearButton={allowClear}
      i18nStrings={{
        relativeModeTitle: "Relative",
        absoluteModeTitle: "Absolute",
        relativeRangeSelectionHeading: "Choose a range",
        cancelButtonLabel: "Cancel",
        clearButtonLabel: "Clear and dismiss",
        applyButtonLabel: "Apply",
        customRelativeRangeOptionLabel: "Custom range",
        customRelativeRangeOptionDescription: "Set a custom range in the past",
        customRelativeRangeUnitLabel: "Unit of time",
        customRelativeRangeDurationLabel: "Duration",
        formatRelativeRange: (r) => `Last ${r.amount} ${r.unit}${r.amount === 1 ? "" : "s"}`,
        formatUnit: (unit, n) => (n === 1 ? unit : `${unit}s`),
        startDateLabel: "Start date",
        endDateLabel: "End date",
        startTimeLabel: "Start time",
        endTimeLabel: "End time",
      }}
    />
  );
}

// ---------- Events ----------

/** Log events, newest last; with `group`, a Log stream column links to each stream. Plain text shows only the messages. */
export function LogEventsTable(props: {
  events: LogEvent[];
  group?: string;
  loading?: boolean;
  plain?: boolean;
  header: React.ReactNode;
  empty: React.ReactNode;
  footer?: React.ReactNode;
}) {
  if (props.plain) {
    return (
      <Table
        variant="container"
        loading={props.loading}
        items={[{ id: "text" }]}
        header={props.header}
        footer={props.footer}
        columnDefinitions={[
          {
            id: "text",
            header: "Message",
            cell: () => (props.events.length ? <pre className="log-message">{props.events.map((e) => e.message.trimEnd()).join("\n")}</pre> : <Box color="text-body-secondary">{props.empty}</Box>),
          },
        ]}
      />
    );
  }
  return (
    <Table
      variant="container"
      loading={props.loading}
      loadingText="Loading events"
      items={props.events}
      wrapLines
      header={props.header}
      footer={props.footer}
      columnDefinitions={[
        { id: "time", header: "Timestamp", width: 210, cell: (e) => formatDate(e.timestamp) },
        ...(props.group
          ? [
              {
                id: "stream",
                header: "Log stream",
                width: 240,
                cell: (e: LogEvent) => (e.stream ? <ConsoleLink href={streamHref(props.group!, e.stream)}>{e.stream}</ConsoleLink> : "-"),
              },
            ]
          : []),
        { id: "message", header: "Message", cell: (e) => <pre className="log-message">{e.message.trimEnd()}</pre> },
      ]}
      empty={
        <Box textAlign="center" color="inherit">
          {props.empty}
        </Box>
      }
    />
  );
}
