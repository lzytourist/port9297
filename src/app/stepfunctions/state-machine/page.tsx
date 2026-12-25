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
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { q, refreshAfterDelete, refreshSfn, sfnCrumbs, StartExecutionModal, typeLabel } from "@/components/sfn";
import { AliasesTab, ExecutionsTab, VersionsTab } from "@/components/sfn-machine";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { roleHref } from "@/lib/iam";
import { groupHref } from "@/lib/logs";
import { editHref, pretty, roleNameOf, tagsError, type StateMachineDetails } from "@/lib/sfn";

export default function StateMachinePage() {
  return (
    <Suspense>
      <Machine />
    </Suspense>
  );
}

function Machine() {
  const params = useSearchParams();
  const router = useRouter();
  const run = useAction();
  const arn = params.get("arn") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "executions");
  const [modal, setModal] = useState<"start" | "delete" | "tags" | null>(null);
  const [tags, setTags] = useState<StateMachineDetails["tags"]>([]);
  const { data: m, error } = useApi<StateMachineDetails>(arn ? `/api/stepfunctions/state-machine${q(arn)}` : null);
  useBreadcrumbs(sfnCrumbs({ text: m?.name ?? arn.split(":").pop() ?? "", href: "#" }));
  if (error) return <Alert type="error" header="Couldn't load the state machine">{error.message}</Alert>;
  if (!m) return <StatusIndicator type="loading">Loading state machine</StatusIndicator>;
  const logGroup = m.logGroupArn?.split(":log-group:")[1]?.replace(/:\*$/, "");
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button onClick={() => setModal("delete")}>Delete</Button>
            <Button onClick={() => router.push(editHref(m.arn))}>Edit</Button>
            <Button variant="primary" onClick={() => setModal("start")}>
              Start execution
            </Button>
          </SpaceBetween>
        }
      >
        {m.name}
      </Header>
      <Container header={<Header variant="h2">Details</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="ARN">
            <Box variant="span" fontSize="body-s">
              {m.arn}
            </Box>
          </Field>
          <Field label="IAM role ARN">{m.roleArn ? <ConsoleLink href={roleHref(roleNameOf(m.roleArn))}>{m.roleArn}</ConsoleLink> : "-"}</Field>
          <Field label="Type">{typeLabel(m.type)}</Field>
          <Field label="Status">{m.status === "ACTIVE" ? <StatusIndicator type="success">Active</StatusIndicator> : m.status}</Field>
          <Field label="Creation date">{formatDate(m.createdAt)}</Field>
          <Field label="X-Ray tracing">{m.tracing ? "Enabled" : "Disabled"}</Field>
        </ColumnLayout>
      </Container>
      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          { id: "executions", label: "Executions", content: <ExecutionsTab m={m} /> },
          {
            id: "logging",
            label: "Logging",
            content: (
              <Container header={<Header variant="h2" actions={<Button onClick={() => router.push(editHref(m.arn))}>Edit</Button>}>Logging</Header>}>
                <ColumnLayout columns={3} variant="text-grid">
                  <Field label="Log level">{m.logLevel}</Field>
                  <Field label="Include execution data">{m.logLevel === "OFF" ? "-" : m.includeExecutionData ? "Yes" : "No"}</Field>
                  <Field label="Log destination">{logGroup ? <ConsoleLink href={groupHref(logGroup)}>{logGroup}</ConsoleLink> : "-"}</Field>
                </ColumnLayout>
              </Container>
            ),
          },
          {
            id: "definition",
            label: "Definition",
            content: (
              <Container header={<Header variant="h2" actions={<Button onClick={() => router.push(editHref(m.arn))}>Edit</Button>}>Definition</Header>}>
                <CodeBlock label="Definition" code={pretty(m.definition)} />
              </Container>
            ),
          },
          { id: "aliases", label: "Aliases", content: <AliasesTab m={m} /> },
          { id: "versions", label: "Versions", content: <VersionsTab m={m} /> },
          {
            id: "tags",
            label: "Tags",
            content: (
              <Table
                items={m.tags}
                header={
                  <Header
                    counter={`(${m.tags.length})`}
                    actions={
                      <Button
                        onClick={() => {
                          setTags(m.tags);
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
      {modal === "start" && <StartExecutionModal arn={m.arn} type={m.type} onDismiss={() => setModal(null)} />}
      {modal === "tags" && (
        <FormModal
          title="Manage tags"
          submitLabel="Save changes"
          size="large"
          problem={tagsError(tags)}
          onDismiss={() => setModal(null)}
          onSubmit={(x) =>
            x(() => api(`/api/stepfunctions/state-machine/tags${q(m.arn)}`, { method: "PUT", body: JSON.stringify({ tags }) }), "The tags were saved.", { inlineError: true }).then(async (r) => {
              if (r.ok) {
                setModal(null);
                await refreshSfn();
              }
              return r;
            })
          }
        >
          <S3TagsEditor tags={tags} onChange={setTags} max={50} />
        </FormModal>
      )}
      {modal === "delete" && (
        <ConfirmModal
          visible
          title="Delete state machine"
          confirmLabel="Delete"
          confirmPhrase="delete"
          onDismiss={() => setModal(null)}
          onConfirm={async () => {
            const x = await run(() => api(`/api/stepfunctions/state-machine${q(m.arn)}`, { method: "DELETE" }), `Deleted state machine ${m.name}.`, { successPath: "/stepfunctions/state-machines" });
            setModal(null);
            if (x.ok) {
              await refreshAfterDelete();
              router.push("/stepfunctions/state-machines");
            }
          }}
        >
          Delete <b>{m.name}</b>? Running executions are stopped, and its versions and aliases are deleted too. The execution role stays.
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
