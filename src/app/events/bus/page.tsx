"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import Textarea from "@cloudscape-design/components/textarea";
import CodeBlock from "@/components/CodeBlock";
import CodeEditor from "@/components/CodeEditor";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { eventsCrumbs, refreshEvents } from "@/components/events";
import { useApi, useInstance } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field, S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { formatBytes, formatDate } from "@/lib/format";
import { archiveHref, busPolicyError, DEFAULT_BUS, policyTemplate, pretty, retentionLabel, ruleHref, ruleTypeLabel, scheduleLabel, tagsError, type ArchiveSummary, type BusDetails, type RuleSummary } from "@/lib/events";

export default function EventBusPage() {
  return (
    <Suspense>
      <EventBus />
    </Suspense>
  );
}

const busApi = (name: string, part = "") => `/api/events/bus${part}?name=${encodeURIComponent(name)}`;

function EventBus() {
  const params = useSearchParams();
  const router = useRouter();
  const run = useAction();
  const { region } = useInstance();
  const name = params.get("name") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "rules");
  const [modal, setModal] = useState<"description" | "policy" | "tags" | "delete" | "deletePolicy" | null>(null);
  const [description, setDescription] = useState("");
  const [policy, setPolicy] = useState("");
  const [tags, setTags] = useState<BusDetails["tags"]>([]);
  const { data: b, error } = useApi<BusDetails>(name ? busApi(name) : null);
  const rules = useApi<{ rules: RuleSummary[] }>(name ? `/api/events/rules?bus=${encodeURIComponent(name)}` : null);
  const archives = useApi<{ archives: ArchiveSummary[] }>(b ? `/api/events/archives?source=${encodeURIComponent(b.arn)}` : null);
  useBreadcrumbs(eventsCrumbs({ text: "Event buses", href: "/events/buses" }, { text: name, href: "#" }));
  if (error) return <Alert type="error" header="Couldn't load the event bus">{error.message}</Alert>;
  if (!b) return <StatusIndicator type="loading">Loading event bus</StatusIndicator>;
  const custom = b.name !== DEFAULT_BUS;
  const done = async () => {
    setModal(null);
    await refreshEvents();
  };
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            {custom && <Button onClick={() => setModal("delete")}>Delete</Button>}
            <Button onClick={() => router.push(`/events/send?bus=${encodeURIComponent(b.name)}`)}>Send events</Button>
          </SpaceBetween>
        }
      >
        {b.name}
      </Header>
      <Container
        header={
          <Header
            variant="h2"
            actions={
              <Button
                onClick={() => {
                  setDescription(b.description);
                  setModal("description");
                }}
              >
                Edit
              </Button>
            }
          >
            Event bus details
          </Header>
        }
      >
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Event bus name">{b.name}</Field>
          <Field label="Event bus ARN">
            <Box variant="code">{b.arn}</Box>
          </Field>
          <Field label="Description">{b.description || "-"}</Field>
          <Field label="Encryption">AWS owned key</Field>
          <Field label="Created">{formatDate(b.createdAt)}</Field>
          <Field label="Last modified">{formatDate(b.modifiedAt)}</Field>
        </ColumnLayout>
      </Container>
      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          {
            id: "rules",
            label: "Rules",
            content: (
              <Table
                loading={rules.isLoading}
                items={rules.data?.rules ?? []}
                header={
                  <Header counter={rules.data ? `(${rules.data.rules.length})` : undefined} actions={<Button onClick={() => router.push(`/events/rules/create?bus=${encodeURIComponent(b.name)}`)}>Create rule</Button>}>
                    Rules
                  </Header>
                }
                empty={<Box textAlign="center">No rules on this event bus</Box>}
                columnDefinitions={[
                  { id: "name", header: "Name", cell: (r) => <ConsoleLink href={ruleHref(b.name, r.name)}>{r.name}</ConsoleLink> },
                  { id: "status", header: "Status", cell: (r) => <StatusIndicator type={r.state === "DISABLED" ? "stopped" : "success"}>{r.state === "DISABLED" ? "Disabled" : "Enabled"}</StatusIndicator> },
                  { id: "type", header: "Type", cell: (r) => (r.scheduleExpression ? `Scheduled: ${scheduleLabel(r.scheduleExpression)}` : ruleTypeLabel(r)) },
                  { id: "description", header: "Description", cell: (r) => r.description || "-" },
                ]}
              />
            ),
          },
          {
            id: "policy",
            label: "Resource-based policy",
            content: (
              <Container
                header={
                  <Header
                    variant="h2"
                    description="Who else can put events on this bus."
                    actions={
                      <SpaceBetween direction="horizontal" size="xs">
                        <Button disabled={!b.policy} onClick={() => setModal("deletePolicy")}>
                          Delete
                        </Button>
                        <Button
                          onClick={() => {
                            setPolicy(b.policy ? pretty(b.policy) : policyTemplate(b.name, region));
                            setModal("policy");
                          }}
                        >
                          {b.policy ? "Edit" : "Add permissions"}
                        </Button>
                      </SpaceBetween>
                    }
                  >
                    Resource-based policy
                  </Header>
                }
              >
                {b.policy ? <CodeBlock label="Resource-based policy" code={pretty(b.policy)} /> : <Box color="text-body-secondary">No policy: only this account can put events on the bus.</Box>}
              </Container>
            ),
          },
          {
            id: "archives",
            label: "Archives",
            content: (
              <Table
                loading={archives.isLoading}
                items={archives.data?.archives ?? []}
                header={
                  <Header
                    counter={archives.data ? `(${archives.data.archives.length})` : undefined}
                    actions={<Button onClick={() => router.push(`/events/archives/create?source=${encodeURIComponent(b.arn)}`)}>Create archive</Button>}
                  >
                    Archives
                  </Header>
                }
                empty={<Box textAlign="center">No archives for this event bus</Box>}
                columnDefinitions={[
                  { id: "name", header: "Name", cell: (a) => <ConsoleLink href={archiveHref(a.name)}>{a.name}</ConsoleLink> },
                  { id: "state", header: "Status", cell: (a) => a.state },
                  { id: "retention", header: "Retention period", cell: (a) => retentionLabel(a.retentionDays) },
                  { id: "events", header: "Events", cell: (a) => a.eventCount },
                  { id: "size", header: "Size", cell: (a) => formatBytes(a.sizeBytes) },
                ]}
              />
            ),
          },
          {
            id: "tags",
            label: "Tags",
            content: (
              <Table
                items={b.tags}
                header={
                  <Header
                    counter={`(${b.tags.length})`}
                    actions={
                      <Button
                        onClick={() => {
                          setTags(b.tags);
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
      {modal === "description" && (
        <FormModal
          title="Edit description"
          submitLabel="Save"
          problem={description.length > 512 ? "A description can have up to 512 characters." : null}
          onDismiss={() => setModal(null)}
          onSubmit={async (r) => {
            const x = await r(() => api(busApi(b.name), { method: "PATCH", body: JSON.stringify({ description }) }), "The description was saved.", { inlineError: true });
            if (x.ok) await done();
            return x;
          }}
        >
          <FormField label="Description">
            <Textarea value={description} onChange={({ detail }) => setDescription(detail.value)} />
          </FormField>
        </FormModal>
      )}
      {modal === "policy" && (
        <FormModal
          title="Edit resource-based policy"
          submitLabel="Save"
          size="large"
          problem={policy.trim() ? busPolicyError(policy) : "Enter a policy, or choose Delete to remove it."}
          onDismiss={() => setModal(null)}
          onSubmit={async (r) => {
            const x = await r(() => api(busApi(b.name, "/policy"), { method: "PUT", body: JSON.stringify({ policy }) }), "The resource-based policy was saved.", { inlineError: true });
            if (x.ok) await done();
            return x;
          }}
        >
          <CodeEditor ariaLabel="Resource-based policy" value={policy} onChange={setPolicy} rows={16} />
        </FormModal>
      )}
      {modal === "deletePolicy" && (
        <ConfirmModal
          visible
          title="Delete resource-based policy?"
          confirmLabel="Delete"
          onDismiss={() => setModal(null)}
          onConfirm={async () => {
            const x = await run(() => api(busApi(b.name, "/policy"), { method: "PUT", body: JSON.stringify({ policy: "" }) }), "The resource-based policy was deleted.");
            if (x.ok) await done();
          }}
        >
          Other accounts will no longer be able to put events on this bus.
        </ConfirmModal>
      )}
      {modal === "tags" && (
        <FormModal
          title="Manage tags"
          submitLabel="Save"
          size="large"
          problem={tagsError(tags)}
          onDismiss={() => setModal(null)}
          onSubmit={async (r) => {
            const x = await r(() => api(busApi(b.name, "/tags"), { method: "PUT", body: JSON.stringify({ tags }) }), "The tags were saved.", { inlineError: true });
            if (x.ok) await done();
            return x;
          }}
        >
          <S3TagsEditor tags={tags} onChange={setTags} max={50} />
        </FormModal>
      )}
      {modal === "delete" && (
        <ConfirmModal
          visible
          title={`Delete event bus ${b.name}?`}
          confirmLabel="Delete"
          confirmPhrase="delete"
          onDismiss={() => setModal(null)}
          onConfirm={async () => {
            const x = await run(() => api(busApi(b.name), { method: "DELETE" }), `Event bus ${b.name} was deleted.`, { successPath: "/events/buses" });
            if (x.ok) {
              await refreshEvents();
              router.push("/events/buses");
            }
          }}
        >
          Events sent to this bus will fail. You must delete the bus&apos;s rules first. To confirm, type <b>delete</b>.
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
