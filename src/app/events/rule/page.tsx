"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import CodeBlock from "@/components/CodeBlock";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { eventsCrumbs, PatternTester, refreshEvents, ruleApi } from "@/components/events";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field, S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { functionHref } from "@/lib/lambda";
import { topicHref } from "@/lib/sns";
import { queueHref } from "@/lib/sqs";
import { busHref, DEFAULT_BUS, nameOfArn, pretty, ruleTypeLabel, scheduleLabel, tagsError, targetTypeLabel, type RuleDetails, type TargetDetails } from "@/lib/events";

export default function RulePage() {
  return (
    <Suspense>
      <Rule />
    </Suspense>
  );
}

const inputLabel = (t: TargetDetails) => (t.inputTransformer ? "Input transformer" : t.inputPath ? `Part of the matched event: ${t.inputPath}` : t.input !== undefined ? "Constant (JSON text)" : "Matched events");

const resourceHref = (arn: string) => {
  const name = nameOfArn(arn);
  if (arn.startsWith("arn:aws:lambda:")) return functionHref(name);
  if (arn.startsWith("arn:aws:sqs:")) return queueHref(name);
  if (arn.startsWith("arn:aws:sns:")) return topicHref(name);
  if (arn.includes(":event-bus/")) return busHref(arn.split(":event-bus/")[1]);
  return null;
};

function Rule() {
  const params = useSearchParams();
  const router = useRouter();
  const run = useAction();
  const bus = params.get("bus") || DEFAULT_BUS;
  const name = params.get("name") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "pattern");
  const [modal, setModal] = useState<"delete" | "tags" | null>(null);
  const [tags, setTags] = useState<RuleDetails["tags"]>([]);
  const { data: r, error } = useApi<RuleDetails>(name ? ruleApi(bus, name) : null);
  useBreadcrumbs(eventsCrumbs({ text: "Rules", href: `/events/rules?bus=${encodeURIComponent(bus)}` }, { text: name, href: "#" }));
  if (error) return <Alert type="error" header="Couldn't load the rule">{error.message}</Alert>;
  if (!r) return <StatusIndicator type="loading">Loading rule</StatusIndicator>;
  const enabled = r.state !== "DISABLED";
  const setState = async (on: boolean) => {
    const x = await run(() => api(ruleApi(bus, name, "/state"), { method: "PUT", body: JSON.stringify({ enabled: on }) }), `Rule ${name} was ${on ? "enabled" : "disabled"}.`);
    if (x.ok) await refreshEvents();
  };
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          !r.managedBy && (
            <SpaceBetween direction="horizontal" size="xs">
              <Button onClick={() => setModal("delete")}>Delete</Button>
              <Button onClick={() => setState(!enabled)}>{enabled ? "Disable" : "Enable"}</Button>
              <Button onClick={() => router.push(`/events/rules/edit?bus=${encodeURIComponent(bus)}&name=${encodeURIComponent(name)}`)}>Edit</Button>
            </SpaceBetween>
          )
        }
      >
        {r.name}
      </Header>
      {r.managedBy && (
        <Alert type="info" header="Managed rule">
          {r.managedBy} created this rule{r.name.startsWith("Events-Archive-") ? " for an archive" : ""}, and manages it. You can&apos;t edit, disable or delete it here{r.name.startsWith("Events-Archive-") ? ": deleting the archive deletes the rule" : ""}.
        </Alert>
      )}
      <Container header={<Header variant="h2">Rule details</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Rule name">{r.name}</Field>
          <Field label="Status">
            <StatusIndicator type={enabled ? "success" : "stopped"}>{enabled ? "Enabled" : "Disabled"}</StatusIndicator>
          </Field>
          <Field label="Type">{ruleTypeLabel(r)}</Field>
          <Field label="Description">{r.description || "-"}</Field>
          <Field label="Event bus name">
            <ConsoleLink href={busHref(r.bus)}>{r.bus}</ConsoleLink>
          </Field>
          <Field label="Rule ARN">
            <Box variant="code">{r.arn}</Box>
          </Field>
          {r.managedBy && <Field label="Managed by">{r.managedBy}</Field>}
        </ColumnLayout>
      </Container>
      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          r.scheduleExpression
            ? {
                id: "pattern",
                label: "Schedule",
                content: (
                  <Container header={<Header variant="h2">Schedule</Header>}>
                    <ColumnLayout columns={2} variant="text-grid">
                      <Field label="Schedule">{scheduleLabel(r.scheduleExpression)}</Field>
                      <Field label="Expression">{r.scheduleExpression}</Field>
                    </ColumnLayout>
                  </Container>
                ),
              }
            : {
                id: "pattern",
                label: "Event pattern",
                content: (
                  <SpaceBetween size="l">
                    <Container header={<Header variant="h2">Event pattern</Header>}>
                      <CodeBlock label="Event pattern" code={pretty(r.eventPattern)} />
                    </Container>
                    <PatternTester pattern={r.eventPattern ?? "{}"} />
                  </SpaceBetween>
                ),
              },
          {
            id: "targets",
            label: "Targets",
            content: (
              <Table
                items={r.targets}
                wrapLines
                header={
                  <Header counter={`(${r.targets.length})`} actions={!r.managedBy && <Button onClick={() => router.push(`/events/rules/edit?bus=${encodeURIComponent(bus)}&name=${encodeURIComponent(name)}`)}>Edit</Button>}>
                    Targets
                  </Header>
                }
                empty={<Box textAlign="center">No targets: matched events go nowhere.</Box>}
                columnDefinitions={[
                  {
                    id: "name",
                    header: "Target Name",
                    cell: (t) => {
                      const href = resourceHref(t.arn);
                      return href ? <ConsoleLink href={href}>{nameOfArn(t.arn)}</ConsoleLink> : nameOfArn(t.arn);
                    },
                  },
                  { id: "type", header: "Type", cell: (t) => targetTypeLabel(t.arn) },
                  { id: "arn", header: "Arn", cell: (t) => t.arn },
                  { id: "input", header: "Input", cell: (t) => inputLabel(t) },
                  { id: "role", header: "Role", cell: (t) => (t.roleArn ? nameOfArn(t.roleArn) : "-") },
                  { id: "dlq", header: "Dead-letter queue", cell: (t) => (t.deadLetterArn ? nameOfArn(t.deadLetterArn) : "-") },
                ]}
              />
            ),
          },
          {
            id: "tags",
            label: "Tags",
            content: (
              <Table
                items={r.tags}
                header={
                  <Header
                    counter={`(${r.tags.length})`}
                    actions={
                      <Button
                        onClick={() => {
                          setTags(r.tags);
                          setModal("tags");
                        }}
                      >
                        Manage tags
                      </Button>
                    }
                  >
                    Tags
                  </Header>
                }
                empty={<Box textAlign="center">No tags</Box>}
                columnDefinitions={[
                  { id: "key", header: "Key", cell: (t) => t.key },
                  { id: "value", header: "Value", cell: (t) => t.value || "-" },
                ]}
              />
            ),
          },
        ]}
      />
      {modal === "tags" && (
        <FormModal
          title="Manage tags"
          submitLabel="Save"
          size="large"
          problem={tagsError(tags)}
          onDismiss={() => setModal(null)}
          onSubmit={async (x) => {
            const res = await x(() => api(ruleApi(bus, name, "/tags"), { method: "PUT", body: JSON.stringify({ tags }) }), "The tags were saved.", { inlineError: true });
            if (res.ok) {
              setModal(null);
              await refreshEvents();
            }
            return res;
          }}
        >
          <S3TagsEditor tags={tags} onChange={setTags} max={50} />
        </FormModal>
      )}
      {modal === "delete" && (
        <ConfirmModal
          visible
          title={`Delete rule ${r.name}?`}
          confirmLabel="Delete"
          confirmPhrase="delete"
          onDismiss={() => setModal(null)}
          onConfirm={async () => {
            const x = await run(() => api(ruleApi(bus, name), { method: "DELETE" }), `Rule ${name} was deleted.`, { successPath: "/events/rules" });
            if (x.ok) {
              await refreshEvents();
              router.push(`/events/rules?bus=${encodeURIComponent(bus)}`);
            }
          }}
        >
          The rule stops sending events to its targets, and its targets are removed. To confirm, type <b>delete</b>.
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
