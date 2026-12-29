"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Textarea from "@cloudscape-design/components/textarea";
import ConfirmModal from "@/components/ConfirmModal";
import { eventsCrumbs } from "@/components/events";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import {
  copyable,
  refreshSchedulerPipes,
  scheduleHref,
  SchedulerStateBadge,
  TargetArnLink,
} from "@/components/scheduler-pipes";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import {
  COMMON_TIMEZONES,
  parseScheduleExpressionKind,
  scheduleFormError,
  type ScheduleItem,
} from "@/lib/scheduler-pipes";

function ScheduleDetailView() {
  const searchParams = useSearchParams();
  const group = searchParams.get("group") ?? "default";
  const name = searchParams.get("name") ?? "";
  const router = useRouter();
  const run = useAction();

  useBreadcrumbs(
    eventsCrumbs(
      { text: "Schedules", href: "/events/schedules" },
      { text: name || "Schedule", href: scheduleHref(group, name) },
    ),
  );

  const { data: detail, isLoading, error, mutate } = useApi<ScheduleItem>(
    name ? `/api/events/schedules?name=${encodeURIComponent(name)}&group=${encodeURIComponent(group)}` : null,
  );

  const [busy, setBusy] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [expr, setExpr] = useState("");
  const [timezone, setTimezone] = useState("UTC");
  const [description, setDescription] = useState("");
  const [targetInput, setTargetInput] = useState("");

  if (!name) return <Alert type="error">No schedule name specified.</Alert>;
  if (error) return <Alert type="error">{error.message}</Alert>;

  const openEdit = () => {
    if (!detail) return;
    setExpr(detail.scheduleExpression);
    setTimezone(detail.scheduleExpressionTimezone);
    setDescription(detail.description ?? "");
    setTargetInput(detail.targetInput ?? "");
    setEditOpen(true);
  };

  const toggleState = async () => {
    if (!detail) return;
    const nextEnabled = detail.state !== "ENABLED";
    setBusy(true);
    const res = await run(
      () =>
        api("/api/events/schedules", {
          method: "PATCH",
          body: JSON.stringify({
            kind: "toggle-state",
            name: detail.name,
            groupName: detail.groupName,
            enabled: nextEnabled,
          }),
        }),
      nextEnabled ? `Enabled schedule ${detail.name}.` : `Disabled schedule ${detail.name}.`,
    );
    setBusy(false);
    if (res.ok) {
      refreshSchedulerPipes();
      void mutate();
    }
  };

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
              <Button disabled={!detail} loading={busy} onClick={() => void toggleState()}>
                {detail?.state === "ENABLED" ? "Disable" : "Enable"}
              </Button>
              <Button disabled={!detail} onClick={openEdit}>
                Edit
              </Button>
              <Button disabled={!detail} onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            </SpaceBetween>
          }
        >
          {name}
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Schedule details</Header>}>
          {isLoading || !detail ? (
            <StatusIndicator type="loading">Loading schedule</StatusIndicator>
          ) : (
            <ColumnLayout columns={4} variant="text-grid">
              <Field label="State">
                <SchedulerStateBadge state={detail.state} />
              </Field>
              <Field label="Schedule group">{detail.groupName}</Field>
              <Field label="Schedule type">{parseScheduleExpressionKind(detail.scheduleExpression)}</Field>
              <Field label="Expression">
                <Box variant="code">{detail.scheduleExpression}</Box>
              </Field>
              <Field label="Timezone">{detail.scheduleExpressionTimezone}</Field>
              <Field label="Flexible time window">
                {detail.flexibleWindowMode === "FLEXIBLE"
                  ? `FLEXIBLE (${detail.flexibleWindowMinutes ?? 15} min)`
                  : "OFF"}
              </Field>
              <Field label="Action after completion">{detail.actionAfterCompletion}</Field>
              <Field label="Last modified">{detail.lastModifiedAt ? formatDate(detail.lastModifiedAt) : "-"}</Field>
              <Field label="ARN">{detail.arn ? copyable(detail.arn, "ARN") : "-"}</Field>
              <Field label="Description">{detail.description || "-"}</Field>
            </ColumnLayout>
          )}
        </Container>

        {detail && (
          <Container header={<Header variant="h2">Target &amp; delivery</Header>}>
            <SpaceBetween size="m">
              <ColumnLayout columns={3} variant="text-grid">
                <Field label="Target">
                  <TargetArnLink arn={detail.targetArn} />
                </Field>
                <Field label="Execution role">{detail.targetRoleArn ? copyable(detail.targetRoleArn, "Role ARN") : "-"}</Field>
                <Field label="Dead-letter queue">
                  {detail.deadLetterArn ? <TargetArnLink arn={detail.deadLetterArn} /> : "None"}
                </Field>
              </ColumnLayout>

              <Field label="Target payload (Input)">
                {detail.targetInput ? (
                  <Box variant="code">
                    <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 12 }}>{detail.targetInput}</pre>
                  </Box>
                ) : (
                  <Box color="text-body-secondary">Default empty payload</Box>
                )}
              </Field>
            </SpaceBetween>
          </Container>
        )}

        {editOpen && detail && (
          <FormModal
            title={`Edit schedule: ${detail.name}`}
            submitLabel="Save changes"
            size="large"
            problem={scheduleFormError({
              name: detail.name,
              scheduleExpression: expr,
              targetArn: detail.targetArn,
              flexibleWindowMode: detail.flexibleWindowMode,
              flexibleWindowMinutes: detail.flexibleWindowMinutes,
              targetInput,
            })}
            onDismiss={() => setEditOpen(false)}
            onSubmit={async (runModal) => {
              const res = await runModal(
                () =>
                  api("/api/events/schedules", {
                    method: "PATCH",
                    body: JSON.stringify({
                      name: detail.name,
                      groupName: detail.groupName,
                      description,
                      state: detail.state,
                      scheduleExpression: expr,
                      scheduleExpressionTimezone: timezone,
                      flexibleWindowMode: detail.flexibleWindowMode,
                      flexibleWindowMinutes: detail.flexibleWindowMinutes,
                      actionAfterCompletion: detail.actionAfterCompletion,
                      targetArn: detail.targetArn,
                      targetRoleArn: detail.targetRoleArn,
                      targetInput,
                      deadLetterArn: detail.deadLetterArn,
                    }),
                  }),
                `Updated schedule ${detail.name}.`,
                { inlineError: true },
              );
              if (res.ok) {
                setEditOpen(false);
                refreshSchedulerPipes();
                void mutate();
              }
              return res;
            }}
          >
            <SpaceBetween size="m">
              <FormField label="Schedule expression">
                <Input value={expr} onChange={({ detail: ev }) => setExpr(ev.value)} />
              </FormField>
              <FormField label="Timezone">
                <Select
                  selectedOption={{ value: timezone, label: timezone }}
                  options={COMMON_TIMEZONES.map((tz) => ({ value: tz, label: tz }))}
                  onChange={({ detail: ev }) => {
                    if (ev.selectedOption.value) setTimezone(ev.selectedOption.value);
                  }}
                />
              </FormField>
              <FormField label="Description - optional">
                <Input value={description} onChange={({ detail: ev }) => setDescription(ev.value)} />
              </FormField>
              <FormField label="Payload (JSON) - optional">
                <Textarea rows={5} value={targetInput} onChange={({ detail: ev }) => setTargetInput(ev.value)} />
              </FormField>
            </SpaceBetween>
          </FormModal>
        )}

        {confirmDelete && detail && (
          <ConfirmModal
            visible
            title="Delete schedule"
            confirmLabel="Delete"
            onDismiss={() => setConfirmDelete(false)}
            onConfirm={async () => {
              const res = await run(
                () =>
                  api(
                    `/api/events/schedules?name=${encodeURIComponent(detail.name)}&group=${encodeURIComponent(detail.groupName)}`,
                    { method: "DELETE" },
                  ),
                `Deleted schedule ${detail.name}.`,
              );
              if (res.ok) {
                refreshSchedulerPipes();
                router.push("/events/schedules");
              }
            }}
          >
            Delete schedule <b>{detail.name}</b>?
          </ConfirmModal>
        )}
      </SpaceBetween>
    </ContentLayout>
  );
}

export default function ScheduleDetailPage() {
  return (
    <Suspense fallback={<StatusIndicator type="loading">Loading schedule</StatusIndicator>}>
      <ScheduleDetailView />
    </Suspense>
  );
}
