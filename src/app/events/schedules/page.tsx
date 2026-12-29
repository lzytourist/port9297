"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Pagination from "@cloudscape-design/components/pagination";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Textarea from "@cloudscape-design/components/textarea";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { eventsCrumbs } from "@/components/events";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { FormModal } from "@/components/secrets";
import {
  refreshSchedulerPipes,
  scheduleHref,
  SchedulerStateBadge,
  TargetArnLink,
  targetSelectOptions,
} from "@/components/scheduler-pipes";
import { api } from "@/lib/api";
import {
  buildScheduleExpression,
  COMMON_TIMEZONES,
  formatAtTimestamp,
  parseScheduleExpressionKind,
  scheduleFormError,
  type ActionAfterCompletion,
  type ConnectableResourceGroup,
  type FlexibleWindowMode,
  type ScheduleItem,
} from "@/lib/scheduler-pipes";

interface ScheduleOptions {
  groups: { name: string }[];
  resources: ConnectableResourceGroup;
}

function SchedulesListView() {
  useBreadcrumbs(eventsCrumbs({ text: "Schedules", href: "/events/schedules" }));
  const searchParams = useSearchParams();
  const initialGroup = searchParams.get("group") ?? "";
  const run = useAction();
  const [busy, setBusy] = useState(false);

  const [groupFilter, setGroupFilter] = useState(initialGroup);
  const url = groupFilter
    ? `/api/events/schedules?group=${encodeURIComponent(groupFilter)}`
    : "/api/events/schedules";
  const { data: schedules = [], isLoading, mutate } = useApi<ScheduleItem[]>(url);
  const { data: opts } = useApi<ScheduleOptions>("/api/events/schedules?options=1");

  const [selected, setSelected] = useState<ScheduleItem[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Create form state
  const [name, setName] = useState("");
  const [groupName, setGroupName] = useState("default");
  const [description, setDescription] = useState("");
  const [exprKind, setExprKind] = useState<"at" | "rate" | "cron">("at");
  const [atIso, setAtIso] = useState("");
  const [rateValue, setRateValue] = useState("5");
  const [rateUnit, setRateUnit] = useState<"minutes" | "hours" | "days">("minutes");
  const [cronExpr, setCronExpr] = useState("0 12 * * ? *");
  const [timezone, setTimezone] = useState("UTC");
  const [flexMode, setFlexMode] = useState<FlexibleWindowMode>("OFF");
  const [flexMinutes, setFlexMinutes] = useState("15");
  const [afterCompletion, setAfterCompletion] = useState<ActionAfterCompletion>("NONE");
  const [targetArn, setTargetArn] = useState("");
  const [targetRoleArn, setTargetRoleArn] = useState("");
  const [targetInput, setTargetInput] = useState('{\n  "source": "eventbridge-scheduler"\n}');
  const [deadLetterArn, setDeadLetterArn] = useState("");

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(schedules, {
    filtering: {
      filteringFunction: (s, q) =>
        s.name.toLowerCase().includes(q.toLowerCase()) ||
        s.groupName.toLowerCase().includes(q.toLowerCase()) ||
        s.scheduleExpression.toLowerCase().includes(q.toLowerCase()),
    },
    pagination: { pageSize: 20 },
  });

  const active = selected[0];
  const computedExpr = buildScheduleExpression({
    kind: exprKind,
    atIso,
    rateValue,
    rateUnit,
    cronExpr,
  });

  const openCreate = () => {
    setName("");
    setGroupName(groupFilter || "default");
    setDescription("");
    setExprKind("at");
    setAtIso(formatAtTimestamp(new Date(Date.now() + 10_000)));
    setRateValue("5");
    setRateUnit("minutes");
    setCronExpr("0 12 * * ? *");
    setTimezone("UTC");
    setFlexMode("OFF");
    setFlexMinutes("15");
    setAfterCompletion("NONE");
    setTargetArn(opts?.resources.queues[0]?.arn ?? opts?.resources.functions[0]?.arn ?? "");
    setTargetRoleArn("");
    setTargetInput('{\n  "source": "eventbridge-scheduler",\n  "message": "Hello from Schedule"\n}');
    setDeadLetterArn("");
    setCreateOpen(true);
  };

  const toggleState = async () => {
    if (!active) return;
    const nextEnabled = active.state !== "ENABLED";
    setBusy(true);
    const res = await run(
      () =>
        api("/api/events/schedules", {
          method: "PATCH",
          body: JSON.stringify({
            kind: "toggle-state",
            name: active.name,
            groupName: active.groupName,
            enabled: nextEnabled,
          }),
        }),
      nextEnabled ? `Enabled schedule ${active.name}.` : `Disabled schedule ${active.name}.`,
    );
    setBusy(false);
    if (res.ok) {
      refreshSchedulerPipes();
      void mutate();
    }
  };

  const groupFilterOptions = [
    { value: "", label: "All schedule groups" },
    ...(opts?.groups ?? [{ name: "default" }]).map((g) => ({ value: g.name, label: g.name })),
  ];
  const groupSelectOptions = (opts?.groups ?? [{ name: "default" }]).map((g) => ({ value: g.name, label: g.name }));
  const targetGroups = targetSelectOptions(opts?.resources);
  const roleOptions = [
    { value: "", label: "Auto-create Port9297EventBridgeExecRole (recommended)" },
    ...(opts?.resources.roles ?? []).map((r) => ({ value: r.arn, label: r.name, description: r.arn })),
  ];
  const dlqOptions = [
    { value: "", label: "None" },
    ...(opts?.resources.queues ?? []).map((q) => ({ value: q.arn, label: q.name, description: q.arn })),
  ];

  const problem = scheduleFormError({
    name,
    scheduleExpression: computedExpr,
    targetArn,
    flexibleWindowMode: flexMode,
    flexibleWindowMinutes: flexMode === "FLEXIBLE" ? Number(flexMinutes) : undefined,
    targetInput,
  });

  return (
    <SpaceBetween size="l">
      <Table
        {...collectionProps}
        loading={isLoading}
        items={items}
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        trackBy={(s) => `${s.groupName}/${s.name}`}
        header={
          <Header
            variant="h1"
            counter={`(${schedules.length})`}
            description="Create one-time (at), rate-based, and cron schedules that deliver JSON payloads live to SQS, SNS, Lambda, Step Functions, and more."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Select
                  selectedOption={groupFilterOptions.find((o) => o.value === groupFilter) ?? groupFilterOptions[0]}
                  options={groupFilterOptions}
                  onChange={({ detail }) => {
                    setGroupFilter(detail.selectedOption.value ?? "");
                    setSelected([]);
                  }}
                />
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
                <Button disabled={!active} loading={busy} onClick={() => void toggleState()}>
                  {active?.state === "ENABLED" ? "Disable" : "Enable"}
                </Button>
                <Button disabled={!active} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={openCreate}>
                  Create schedule
                </Button>
              </SpaceBetween>
            }
          >
            Schedules
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find schedules"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        empty={
          <Box textAlign="center" color="inherit" padding="l">
            <b>No schedules</b>
            <Box variant="p" color="text-body-secondary">
              Create a one-time or recurring schedule to invoke targets automatically.
            </Box>
            <Button onClick={openCreate}>Create schedule</Button>
          </Box>
        }
        columnDefinitions={[
          {
            id: "name",
            header: "Schedule name",
            cell: (s) => <ConsoleLink href={scheduleHref(s.groupName, s.name)}>{s.name}</ConsoleLink>,
          },
          { id: "group", header: "Group", cell: (s) => s.groupName },
          { id: "state", header: "State", cell: (s) => <SchedulerStateBadge state={s.state} /> },
          { id: "kind", header: "Type", cell: (s) => parseScheduleExpressionKind(s.scheduleExpression) },
          {
            id: "expr",
            header: "Expression",
            cell: (s) => (
              <Box variant="code" fontSize="body-s">
                {s.scheduleExpression} ({s.scheduleExpressionTimezone})
              </Box>
            ),
          },
          { id: "target", header: "Target", cell: (s) => <TargetArnLink arn={s.targetArn} /> },
        ]}
      />

      {createOpen && (
        <FormModal
          title="Create schedule"
          submitLabel="Create schedule"
          size="large"
          problem={problem}
          onDismiss={() => setCreateOpen(false)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api("/api/events/schedules", {
                  method: "POST",
                  body: JSON.stringify({
                    name,
                    groupName,
                    description,
                    state: "ENABLED",
                    scheduleExpression: computedExpr,
                    scheduleExpressionTimezone: timezone,
                    flexibleWindowMode: flexMode,
                    flexibleWindowMinutes: flexMode === "FLEXIBLE" ? Number(flexMinutes) : undefined,
                    actionAfterCompletion: afterCompletion,
                    targetArn,
                    targetRoleArn: targetRoleArn || undefined,
                    targetInput,
                    deadLetterArn: deadLetterArn || undefined,
                  }),
                }),
              `Created schedule ${name.trim()} (${computedExpr}).`,
              { inlineError: true },
            );
            if (res.ok) {
              setCreateOpen(false);
              refreshSchedulerPipes();
              void mutate();
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            <ColumnLayout columns={2}>
              <FormField label="Schedule name">
                <Input value={name} placeholder="nightly-report" onChange={({ detail }) => setName(detail.value)} />
              </FormField>
              <FormField label="Schedule group">
                <Select
                  selectedOption={groupSelectOptions.find((o) => o.value === groupName) ?? { value: groupName, label: groupName }}
                  options={groupSelectOptions}
                  onChange={({ detail }) => {
                    if (detail.selectedOption.value) setGroupName(detail.selectedOption.value);
                  }}
                />
              </FormField>
            </ColumnLayout>

            <FormField label="Occurrence">
              <RadioGroup
                value={exprKind}
                onChange={({ detail }) => setExprKind(detail.value as "at" | "rate" | "cron")}
                items={[
                  { value: "at", label: "One-time schedule (at)", description: "Fires once at a specific UTC date and time." },
                  { value: "rate", label: "Rate-based schedule (rate)", description: "Runs at a regular interval (minutes, hours, or days)." },
                  { value: "cron", label: "Cron-based schedule (cron)", description: "Runs on a 6-field AWS cron expression." },
                ]}
              />
            </FormField>

            {exprKind === "at" && (
              <FormField
                label="Date and time (UTC, YYYY-MM-DDTHH:MM:SS)"
                secondaryControl={
                  <Button onClick={() => setAtIso(formatAtTimestamp(new Date(Date.now() + 10_000)))}>
                    Set to +10s (quick test)
                  </Button>
                }
              >
                <Input value={atIso} placeholder="2026-12-29T12:00:00" onChange={({ detail }) => setAtIso(detail.value)} />
              </FormField>
            )}

            {exprKind === "rate" && (
              <ColumnLayout columns={2}>
                <FormField label="Rate value">
                  <Input type="number" value={rateValue} onChange={({ detail }) => setRateValue(detail.value)} />
                </FormField>
                <FormField label="Unit">
                  <Select
                    selectedOption={{ value: rateUnit, label: rateUnit }}
                    options={[
                      { value: "minutes", label: "minutes" },
                      { value: "hours", label: "hours" },
                      { value: "days", label: "days" },
                    ]}
                    onChange={({ detail }) =>
                      setRateUnit((detail.selectedOption.value as "minutes" | "hours" | "days") ?? "minutes")
                    }
                  />
                </FormField>
              </ColumnLayout>
            )}

            {exprKind === "cron" && (
              <FormField label="Cron expression (minutes hours day-of-month month day-of-week year)">
                <Input value={cronExpr} placeholder="0 12 * * ? *" onChange={({ detail }) => setCronExpr(detail.value)} />
              </FormField>
            )}

            <ColumnLayout columns={3}>
              <FormField label="Timezone">
                <Select
                  selectedOption={{ value: timezone, label: timezone }}
                  options={COMMON_TIMEZONES.map((tz) => ({ value: tz, label: tz }))}
                  onChange={({ detail }) => {
                    if (detail.selectedOption.value) setTimezone(detail.selectedOption.value);
                  }}
                />
              </FormField>
              <FormField label="Flexible time window">
                <Select
                  selectedOption={{ value: flexMode, label: flexMode }}
                  options={[
                    { value: "OFF", label: "OFF" },
                    { value: "FLEXIBLE", label: "FLEXIBLE" },
                  ]}
                  onChange={({ detail }) =>
                    setFlexMode(detail.selectedOption.value === "FLEXIBLE" ? "FLEXIBLE" : "OFF")
                  }
                />
              </FormField>
              {flexMode === "FLEXIBLE" ? (
                <FormField label="Window (minutes)">
                  <Input type="number" value={flexMinutes} onChange={({ detail }) => setFlexMinutes(detail.value)} />
                </FormField>
              ) : (
                <FormField label="Action after completion">
                  <Select
                    selectedOption={{ value: afterCompletion, label: afterCompletion }}
                    options={[
                      { value: "NONE", label: "NONE" },
                      { value: "DELETE", label: "DELETE" },
                    ]}
                    onChange={({ detail }) =>
                      setAfterCompletion(detail.selectedOption.value === "DELETE" ? "DELETE" : "NONE")
                    }
                  />
                </FormField>
              )}
            </ColumnLayout>

            <FormField label="Target resource">
              <Select
                placeholder="Choose an SQS queue, SNS topic, Lambda function, etc."
                empty="No targets found. Create an SQS queue or Lambda function first."
                filteringType="auto"
                selectedOption={
                  targetGroups
                    .flatMap((g) => g.options)
                    .find((o) => o.value === targetArn) ?? (targetArn ? { value: targetArn, label: targetArn } : null)
                }
                options={targetGroups}
                onChange={({ detail }) => setTargetArn(detail.selectedOption.value ?? "")}
              />
            </FormField>

            <FormField label="Payload (JSON) - optional">
              <Textarea rows={4} value={targetInput} onChange={({ detail }) => setTargetInput(detail.value)} />
            </FormField>

            <ColumnLayout columns={2}>
              <FormField label="Execution role">
                <Select
                  selectedOption={roleOptions.find((o) => o.value === targetRoleArn) ?? roleOptions[0]}
                  options={roleOptions}
                  onChange={({ detail }) => setTargetRoleArn(detail.selectedOption.value ?? "")}
                />
              </FormField>
              <FormField label="Dead-letter queue (SQS) - optional">
                <Select
                  selectedOption={dlqOptions.find((o) => o.value === deadLetterArn) ?? dlqOptions[0]}
                  options={dlqOptions}
                  onChange={({ detail }) => setDeadLetterArn(detail.selectedOption.value ?? "")}
                />
              </FormField>
            </ColumnLayout>

            <FormField label="Description - optional">
              <Input value={description} onChange={({ detail }) => setDescription(detail.value)} />
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}

      {confirmDelete && active && (
        <ConfirmModal
          visible
          title="Delete schedule"
          confirmLabel="Delete"
          onDismiss={() => setConfirmDelete(false)}
          onConfirm={async () => {
            const res = await run(
              () =>
                api(
                  `/api/events/schedules?name=${encodeURIComponent(active.name)}&group=${encodeURIComponent(active.groupName)}`,
                  { method: "DELETE" },
                ),
              `Deleted schedule ${active.name}.`,
            );
            if (res.ok) {
              setSelected([]);
              setConfirmDelete(false);
              refreshSchedulerPipes();
              void mutate();
            }
          }}
        >
          Delete schedule <b>{active.name}</b> from group <b>{active.groupName}</b>?
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}

export default function SchedulesPage() {
  return (
    <Suspense fallback={<StatusIndicator type="loading">Loading schedules</StatusIndicator>}>
      <SchedulesListView />
    </Suspense>
  );
}
