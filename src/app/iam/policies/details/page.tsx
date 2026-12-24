"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import CodeBlock from "@/components/CodeBlock";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink, Field, LastAccessedTab, TagsTab } from "@/components/iam";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { policyHref, principalHref, type PrincipalKind } from "@/lib/iam";

interface Policy {
  name: string;
  arn: string;
  type: "AWS managed" | "Customer managed";
  description?: string;
  defaultVersion?: string;
  version?: string;
  createdAt?: string;
  updatedAt?: string;
  document: unknown;
  versions: { id: string; isDefault: boolean; createdAt?: string }[];
  attachedTo: { type: "User" | "Group" | "Role"; name: string }[];
}

type Entity = Policy["attachedTo"][number];
const kindOf = (e: Entity) => e.type.toLowerCase() as PrincipalKind;

function EntitiesTab({ policy, onChanged }: { policy: Policy; onChanged: () => void }) {
  const router = useRouter();
  const run = useAction();
  const [selected, setSelected] = useState<Entity[]>([]);
  const [detaching, setDetaching] = useState(false);
  const q = `arn=${encodeURIComponent(policy.arn)}`;
  return (
    <>
      <Table
        items={policy.attachedTo}
        trackBy={(e) => `${e.type}/${e.name}`}
        selectionType="multi"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={`(${policy.attachedTo.length})`}
            description="An entity is a user, group, or role that this policy is attached to."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={selected.length === 0} onClick={() => setDetaching(true)}>
                  Detach
                </Button>
                <Button onClick={() => router.push(`/iam/policies/attach?${q}`)}>Attach</Button>
              </SpaceBetween>
            }
          >
            Entities attached
          </Header>
        }
        columnDefinitions={[
          {
            id: "name",
            header: "Entity name",
            cell: (e) => <ConsoleLink href={principalHref(kindOf(e), e.name)}>{e.name}</ConsoleLink>,
          },
          { id: "type", header: "Entity type", cell: (e) => e.type },
          { id: "via", header: "Attached as", cell: () => "Permissions policy" },
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            No entities attached
          </Box>
        }
      />
      <ConfirmModal
        visible={detaching && selected.length > 0}
        title={`Detach ${policy.name}?`}
        confirmLabel="Detach policy"
        warning="The selected entities lose the permissions in this policy."
        onDismiss={() => setDetaching(false)}
        onConfirm={async () => {
          const done = await run(
            () =>
              api(`/api/iam/policy/entities?${q}`, {
                method: "DELETE",
                body: JSON.stringify({ entities: selected.map((e) => ({ kind: kindOf(e), name: e.name })) }),
              }),
            `Policy ${policy.name} detached.`,
          );
          setDetaching(false);
          if (done.ok) setSelected([]);
          onChanged();
        }}
      >
        <Box>
          {selected.map((e) => (
            <div key={`${e.type}/${e.name}`}>
              {e.type} <b>{e.name}</b>
            </div>
          ))}
        </Box>
      </ConfirmModal>
    </>
  );
}

function VersionsTab({ policy, onChanged, onView }: { policy: Policy; onChanged: () => void; onView: (id: string) => void }) {
  const run = useAction();
  const [selected, setSelected] = useState<Policy["versions"]>([]);
  const [deleting, setDeleting] = useState(false);
  const q = `arn=${encodeURIComponent(policy.arn)}`;
  const one = selected.length === 1 ? selected[0] : null;
  return (
    <>
      <Table
        items={policy.versions}
        trackBy="id"
        selectionType="multi"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={`(${policy.versions.length})`}
            description="A managed policy can have up to five versions. The default version is the one that's in effect."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  disabled={!one || one.isDefault}
                  onClick={async () => {
                    if (!one) return;
                    await run(
                      () => api(`/api/iam/policy/versions?${q}`, { method: "PATCH", body: JSON.stringify({ versionId: one.id }) }),
                      `${one.id} is now the default version.`,
                    );
                    setSelected([]);
                    onChanged();
                  }}
                >
                  Set as default
                </Button>
                <Button disabled={selected.length === 0 || selected.some((v) => v.isDefault)} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
              </SpaceBetween>
            }
          >
            Policy versions
          </Header>
        }
        columnDefinitions={[
          {
            id: "id",
            header: "Version",
            cell: (v) => (
              <Button variant="inline-link" onClick={() => onView(v.id)}>
                {v.id}
                {v.isDefault ? " (Default)" : ""}
              </Button>
            ),
          },
          { id: "created", header: "Creation time", cell: (v) => formatDate(v.createdAt) },
        ]}
      />
      <ConfirmModal
        visible={deleting && selected.length > 0}
        title={selected.length === 1 ? `Delete ${selected[0].id}?` : `Delete ${selected.length} versions?`}
        confirmLabel="Delete"
        warning="Deleted versions can't be restored."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          await run(
            () =>
              api(`/api/iam/policy/versions?${q}`, {
                method: "DELETE",
                body: JSON.stringify({ versionIds: selected.map((v) => v.id) }),
              }),
            selected.length === 1 ? `Version ${selected[0].id} deleted.` : `${selected.length} versions deleted.`,
          );
          setDeleting(false);
          setSelected([]);
          onChanged();
        }}
      />
    </>
  );
}

function PolicyDetails() {
  const params = useSearchParams();
  const arn = params.get("arn") ?? "";
  const [version, setVersion] = useState<string | null>(null);
  const [tab, setTab] = useState(params.get("tab") ?? "permissions");
  const router = useRouter();
  const run = useAction();
  const { data, error, isLoading, mutate } = useApi<Policy>(
    `/api/iam/policy?arn=${encodeURIComponent(arn)}${version ? `&version=${version}` : ""}`,
  );
  const [deleting, setDeleting] = useState(false);
  useBreadcrumbs([
    { text: "IAM", href: "/iam" },
    { text: "Policies", href: "/iam/policies" },
    { text: data?.name ?? arn.split("/").pop() ?? "Policy", href: policyHref(arn) },
  ]);

  if (isLoading && !data) return <StatusIndicator type="loading">Loading policy</StatusIndicator>;
  if (error || !data) return <StatusIndicator type="error">{error?.message ?? "Policy not found."}</StatusIndicator>;
  const customer = data.type === "Customer managed";
  const refresh = () => {
    void mutate();
    void invalidate("/api/iam/policies?scope=all");
  };

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description={data.description}
        actions={customer && <Button onClick={() => setDeleting(true)}>Delete</Button>}
      >
        {data.name}
      </Header>
      <Container header={<Header variant="h2">Policy details</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="Type">{data.type}</Field>
          <Field label="Creation time">{formatDate(data.createdAt)}</Field>
          <Field label="Edited time">{formatDate(data.updatedAt)}</Field>
          <Field label="ARN">
            <CopyToClipboard variant="inline" textToCopy={data.arn} copySuccessText="ARN copied" copyErrorText="Couldn't copy" />
          </Field>
        </ColumnLayout>
      </Container>
      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          {
            id: "permissions",
            label: "Permissions",
            content: (
              <Container
                header={
                  <Header
                    variant="h2"
                    description={
                      data.version === data.defaultVersion
                        ? `Default version ${data.defaultVersion}`
                        : `Version ${data.version} (the default is ${data.defaultVersion})`
                    }
                    actions={
                      <SpaceBetween direction="horizontal" size="xs">
                        {version && <Button onClick={() => setVersion(null)}>Show default version</Button>}
                        {customer && (
                          <Button onClick={() => router.push(`/iam/policies/edit?arn=${encodeURIComponent(arn)}`)}>Edit</Button>
                        )}
                      </SpaceBetween>
                    }
                  >
                    Permissions defined in this policy
                  </Header>
                }
              >
                <CodeBlock label="Policy document" code={JSON.stringify(data.document, null, 4)} />
              </Container>
            ),
          },
          { id: "entities", label: "Entities attached", content: <EntitiesTab policy={data} onChanged={refresh} /> },
          ...(customer
            ? [
                { id: "tags", label: "Tags", content: <TagsTab apiPath={`/api/iam/policy/tags?arn=${encodeURIComponent(arn)}`} resource="policy" /> },
                {
                  id: "versions",
                  label: "Policy versions",
                  content: (
                    <VersionsTab
                      policy={data}
                      onChanged={refresh}
                      onView={(id) => {
                        setVersion(id);
                        setTab("permissions");
                      }}
                    />
                  ),
                },
              ]
            : []),
          { id: "last-accessed", label: "Access Advisor", content: <LastAccessedTab arn={data.arn} /> },
        ]}
      />
      <ConfirmModal
        visible={deleting}
        title={`Delete ${data.name}?`}
        confirmLabel="Delete"
        confirmPhrase={data.name}
        warning="Deleting a policy detaches it from every user, group and role it's attached to, and deletes all its versions. This can't be undone."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const done = await run(
            () => api(`/api/iam/policy?arn=${encodeURIComponent(arn)}`, { method: "DELETE" }),
            `Policy ${data.name} deleted.`,
            { successPath: "/iam/policies" },
          );
          setDeleting(false);
          if (done.ok) {
            await invalidate("/api/iam/policies?scope=all");
            router.push("/iam/policies");
          }
        }}
      />
    </SpaceBetween>
  );
}

export default function PolicyPage() {
  return (
    <Suspense>
      <PolicyDetails />
    </Suspense>
  );
}
