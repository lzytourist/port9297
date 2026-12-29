"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Multiselect, { type MultiselectProps } from "@cloudscape-design/components/multiselect";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import ConfirmModal from "@/components/ConfirmModal";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import {
  configSetHref,
  copyable,
  refreshSes,
  sesCrumbs,
  SesTagsTab,
} from "@/components/ses";
import { api } from "@/lib/api";
import {
  SES_EVENT_TYPES,
  type ConfigurationSetItem,
  type EventDestinationItem,
} from "@/lib/ses";

interface DestOptions {
  topics: { name: string; arn: string }[];
  eventBuses: { name: string; arn: string }[];
  firehoseStreams: { name: string; arn: string }[];
  roles: { name: string; arn: string }[];
}

const EVENT_TYPE_OPTIONS: MultiselectProps.Option[] = SES_EVENT_TYPES.map((e) => ({
  value: e,
  label: e,
}));

const DEFAULT_EVENTS: MultiselectProps.Option[] = [
  { value: "SEND", label: "SEND" },
  { value: "DELIVERY", label: "DELIVERY" },
  { value: "BOUNCE", label: "BOUNCE" },
  { value: "COMPLAINT", label: "COMPLAINT" },
];

function ConfigSetDetailView() {
  const searchParams = useSearchParams();
  const nameParam = searchParams.get("name") ?? "";
  const router = useRouter();
  const run = useAction();

  useBreadcrumbs(
    sesCrumbs(
      { text: "Configuration sets", href: "/ses/configuration-sets" },
      { text: nameParam || "Configuration set", href: configSetHref(nameParam) },
    ),
  );

  const { data: detail, isLoading, error, mutate } = useApi<ConfigurationSetItem>(
    nameParam ? `/api/ses/configuration-sets?name=${encodeURIComponent(nameParam)}` : null,
  );
  const { data: options } = useApi<DestOptions>("/api/ses/configuration-sets?options=1");

  const [addOpen, setAddOpen] = useState(false);
  const [selectedDest, setSelectedDest] = useState<EventDestinationItem[]>([]);
  const [confirmDeleteDest, setConfirmDeleteDest] = useState(false);
  const [confirmDeleteSet, setConfirmDeleteSet] = useState(false);

  // Add destination modal state
  const [destKind, setDestKind] = useState<"sns" | "eventbridge" | "firehose">("sns");
  const [destName, setDestName] = useState("");
  const [destEnabled, setDestEnabled] = useState(true);
  const [selectedEvents, setSelectedEvents] = useState<readonly MultiselectProps.Option[]>(DEFAULT_EVENTS);
  const [snsTopicArn, setSnsTopicArn] = useState("");
  const [eventBusArn, setEventBusArn] = useState("");
  const [firehoseStreamArn, setFirehoseStreamArn] = useState("");
  const [firehoseRoleArn, setFirehoseRoleArn] = useState("");

  if (!nameParam) {
    return <Alert type="error">No configuration set name specified.</Alert>;
  }
  if (error) {
    return <Alert type="error">{error.message}</Alert>;
  }

  const activeDest = selectedDest[0];

  const openAddDest = () => {
    setDestKind("sns");
    setDestName("");
    setDestEnabled(true);
    setSelectedEvents(DEFAULT_EVENTS);
    setSnsTopicArn(options?.topics[0]?.arn ?? "");
    setEventBusArn(options?.eventBuses[0]?.arn ?? "");
    setFirehoseStreamArn(options?.firehoseStreams[0]?.arn ?? "");
    setFirehoseRoleArn(options?.roles[0]?.arn ?? "");
    setAddOpen(true);
  };

  const destProblem = (() => {
    if (!destName.trim()) return "Enter an event destination name.";
    if (selectedEvents.length === 0) return "Select at least one SES event type.";
    if (destKind === "sns" && !snsTopicArn.trim()) return "Choose an Amazon SNS topic.";
    if (destKind === "eventbridge" && !eventBusArn.trim()) return "Choose an Amazon EventBridge event bus.";
    if (destKind === "firehose" && (!firehoseStreamArn.trim() || !firehoseRoleArn.trim())) {
      return "Choose both a Data Firehose delivery stream and an IAM role.";
    }
    return null;
  })();

  const destTargetSummary = (d: EventDestinationItem) => {
    if (d.snsTopicArn) return `SNS: ${d.snsTopicArn}`;
    if (d.eventBusArn) return `EventBridge: ${d.eventBusArn}`;
    if (d.firehoseDeliveryStreamArn) return `Firehose: ${d.firehoseDeliveryStreamArn}`;
    return d.kind;
  };

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
              <Button disabled={!detail} onClick={() => setConfirmDeleteSet(true)}>
                Delete
              </Button>
            </SpaceBetween>
          }
        >
          {nameParam}
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Overview</Header>}>
          {isLoading || !detail ? (
            <StatusIndicator type="loading">Loading configuration set</StatusIndicator>
          ) : (
            <ColumnLayout columns={4} variant="text-grid">
              <Field label="Sending">
                <StatusIndicator type={detail.sendingEnabled ? "success" : "stopped"}>
                  {detail.sendingEnabled ? "Enabled" : "Disabled"}
                </StatusIndicator>
              </Field>
              <Field label="Reputation metrics">
                {detail.reputationMetricsEnabled ? "Enabled" : "Disabled"}
              </Field>
              <Field label="Suppression list">
                {detail.suppressionReasons.length ? detail.suppressionReasons.join(", ") : "Account default"}
              </Field>
              <Field label="ARN">{copyable(detail.arn, "ARN")}</Field>
            </ColumnLayout>
          )}
        </Container>

        {detail && (
          <Tabs
            tabs={[
              {
                id: "destinations",
                label: `Event destinations (${detail.eventDestinations.length})`,
                content: (
                  <Table
                    variant="embedded"
                    items={detail.eventDestinations}
                    selectionType="single"
                    selectedItems={selectedDest}
                    onSelectionChange={({ detail: ev }) => setSelectedDest(ev.selectedItems)}
                    trackBy="name"
                    header={
                      <Header
                        variant="h3"
                        counter={`(${detail.eventDestinations.length})`}
                        actions={
                          <SpaceBetween direction="horizontal" size="xs">
                            <Button disabled={!activeDest} onClick={() => setConfirmDeleteDest(true)}>
                              Delete
                            </Button>
                            <Button variant="primary" onClick={openAddDest}>
                              Add destination
                            </Button>
                          </SpaceBetween>
                        }
                      >
                        Event destinations
                      </Header>
                    }
                    empty={
                      <Box textAlign="center" color="inherit" padding="m">
                        <b>No event destinations</b>
                        <Box variant="p" color="text-body-secondary">
                          Publish SES sending, bounce, complaint, and delivery events to SNS, EventBridge, or Firehose.
                        </Box>
                        <Button onClick={openAddDest}>Add destination</Button>
                      </Box>
                    }
                    columnDefinitions={[
                      { id: "name", header: "Destination name", cell: (d) => <b>{d.name}</b> },
                      {
                        id: "status",
                        header: "Status",
                        cell: (d) => (
                          <StatusIndicator type={d.enabled ? "success" : "stopped"}>
                            {d.enabled ? "Enabled" : "Disabled"}
                          </StatusIndicator>
                        ),
                      },
                      { id: "target", header: "Target", cell: (d) => destTargetSummary(d) },
                      {
                        id: "events",
                        header: "Event types",
                        cell: (d) => d.matchingEventTypes.join(", ") || "-",
                      },
                    ]}
                  />
                ),
              },
              {
                id: "tags",
                label: `Tags (${detail.tags.length})`,
                content: (
                  <SesTagsTab
                    kind="config-set"
                    targetName={detail.name}
                    tags={detail.tags}
                    onSaved={() => void mutate()}
                  />
                ),
              },
            ]}
          />
        )}

        {addOpen && detail && (
          <FormModal
            title="Add event destination"
            submitLabel="Add destination"
            size="large"
            problem={destProblem}
            onDismiss={() => setAddOpen(false)}
            onSubmit={async (runModal) => {
              const res = await runModal(
                () =>
                  api("/api/ses/configuration-sets", {
                    method: "POST",
                    body: JSON.stringify({
                      kind: "add-destination",
                      name: detail.name,
                      destinationName: destName,
                      destinationKind: destKind,
                      enabled: destEnabled,
                      matchingEventTypes: selectedEvents.map((e) => e.value).filter(Boolean),
                      snsTopicArn,
                      eventBusArn,
                      firehoseDeliveryStreamArn: firehoseStreamArn,
                      firehoseIamRoleArn: firehoseRoleArn,
                    }),
                  }),
                `Added event destination ${destName.trim()}.`,
                { inlineError: true },
              );
              if (res.ok) {
                setAddOpen(false);
                refreshSes();
                void mutate();
              }
              return res;
            }}
          >
            <SpaceBetween size="m">
              <FormField label="Destination name">
                <Input
                  value={destName}
                  placeholder="bounce-alerts"
                  onChange={({ detail: ev }) => setDestName(ev.value)}
                />
              </FormField>

              <Checkbox checked={destEnabled} onChange={({ detail: ev }) => setDestEnabled(ev.checked)}>
                Enable event destination
              </Checkbox>

              <FormField label="Event types">
                <Multiselect
                  selectedOptions={selectedEvents}
                  options={EVENT_TYPE_OPTIONS}
                  placeholder="Select SES event types"
                  onChange={({ detail: ev }) => setSelectedEvents(ev.selectedOptions)}
                />
              </FormField>

              <FormField label="Destination type">
                <RadioGroup
                  value={destKind}
                  onChange={({ detail: ev }) => setDestKind(ev.value as "sns" | "eventbridge" | "firehose")}
                  items={[
                    { value: "sns", label: "Amazon SNS", description: "Publish email events to an SNS topic." },
                    {
                      value: "eventbridge",
                      label: "Amazon EventBridge",
                      description: "Route email events onto an EventBridge event bus.",
                    },
                    {
                      value: "firehose",
                      label: "Amazon Data Firehose",
                      description: "Stream email events to a Firehose delivery stream.",
                    },
                  ]}
                />
              </FormField>

              {destKind === "sns" && (
                <FormField label="Amazon SNS topic">
                  <Select
                    placeholder="Choose an SNS topic"
                    empty="No SNS topics found."
                    selectedOption={
                      (options?.topics ?? [])
                        .map((t) => ({ value: t.arn, label: t.name, description: t.arn }))
                        .find((o) => o.value === snsTopicArn) ?? null
                    }
                    options={(options?.topics ?? []).map((t) => ({
                      value: t.arn,
                      label: t.name,
                      description: t.arn,
                    }))}
                    onChange={({ detail: ev }) => setSnsTopicArn(ev.selectedOption.value ?? "")}
                  />
                </FormField>
              )}

              {destKind === "eventbridge" && (
                <FormField label="EventBridge event bus">
                  <Select
                    placeholder="Choose an event bus"
                    empty="No event buses found."
                    selectedOption={
                      (options?.eventBuses ?? [])
                        .map((b) => ({ value: b.arn, label: b.name, description: b.arn }))
                        .find((o) => o.value === eventBusArn) ?? null
                    }
                    options={(options?.eventBuses ?? []).map((b) => ({
                      value: b.arn,
                      label: b.name,
                      description: b.arn,
                    }))}
                    onChange={({ detail: ev }) => setEventBusArn(ev.selectedOption.value ?? "")}
                  />
                </FormField>
              )}

              {destKind === "firehose" && (
                <SpaceBetween size="m">
                  <FormField label="Firehose delivery stream">
                    <Select
                      placeholder="Choose a delivery stream"
                      empty="No Firehose delivery streams found."
                      selectedOption={
                        (options?.firehoseStreams ?? [])
                          .map((f) => ({ value: f.arn, label: f.name, description: f.arn }))
                          .find((o) => o.value === firehoseStreamArn) ?? null
                      }
                      options={(options?.firehoseStreams ?? []).map((f) => ({
                        value: f.arn,
                        label: f.name,
                        description: f.arn,
                      }))}
                      onChange={({ detail: ev }) => setFirehoseStreamArn(ev.selectedOption.value ?? "")}
                    />
                  </FormField>
                  <FormField label="IAM role">
                    <Select
                      placeholder="Choose an IAM role"
                      empty="No IAM roles found."
                      selectedOption={
                        (options?.roles ?? [])
                          .map((r) => ({ value: r.arn, label: r.name, description: r.arn }))
                          .find((o) => o.value === firehoseRoleArn) ?? null
                      }
                      options={(options?.roles ?? []).map((r) => ({
                        value: r.arn,
                        label: r.name,
                        description: r.arn,
                      }))}
                      onChange={({ detail: ev }) => setFirehoseRoleArn(ev.selectedOption.value ?? "")}
                    />
                  </FormField>
                </SpaceBetween>
              )}
            </SpaceBetween>
          </FormModal>
        )}

        {confirmDeleteDest && activeDest && detail && (
          <ConfirmModal
            visible
            title="Delete event destination"
            confirmLabel="Delete"
            onDismiss={() => setConfirmDeleteDest(false)}
            onConfirm={async () => {
              const res = await run(
                () =>
                  api(
                    `/api/ses/configuration-sets?name=${encodeURIComponent(detail.name)}&destination=${encodeURIComponent(activeDest.name)}`,
                    { method: "DELETE" },
                  ),
                `Deleted event destination ${activeDest.name}.`,
              );
              if (res.ok) {
                setSelectedDest([]);
                setConfirmDeleteDest(false);
                refreshSes();
                void mutate();
              }
            }}
          >
            Delete event destination <b>{activeDest.name}</b>?
          </ConfirmModal>
        )}

        {confirmDeleteSet && detail && (
          <ConfirmModal
            visible
            title="Delete configuration set"
            confirmLabel="Delete"
            onDismiss={() => setConfirmDeleteSet(false)}
            onConfirm={async () => {
              const res = await run(
                () =>
                  api(`/api/ses/configuration-sets?name=${encodeURIComponent(detail.name)}`, {
                    method: "DELETE",
                  }),
                `Deleted configuration set ${detail.name}.`,
              );
              if (res.ok) {
                refreshSes();
                router.push("/ses/configuration-sets");
              }
            }}
          >
            Delete configuration set <b>{detail.name}</b>?
          </ConfirmModal>
        )}
      </SpaceBetween>
    </ContentLayout>
  );
}

export default function SesConfigurationSetDetailPage() {
  return (
    <Suspense fallback={<StatusIndicator type="loading">Loading configuration set</StatusIndicator>}>
      <ConfigSetDetailView />
    </Suspense>
  );
}
