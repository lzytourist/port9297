"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import Wizard from "@cloudscape-design/components/wizard";
import CodeBlock from "@/components/CodeBlock";
import { PoliciesTable, PolicyEditor, WIZARD_STRINGS, type PolicyRow } from "@/components/iam";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import {
  iamNameError,
  NEW_POLICY,
  policyDocumentError,
  principalApi,
  principalHref,
  type PermissionRow,
  type PrincipalKind,
} from "@/lib/iam";

const LIST: Record<PrincipalKind, { text: string; href: string }> = {
  user: { text: "Users", href: "/iam/users" },
  group: { text: "User groups", href: "/iam/groups" },
  role: { text: "Roles", href: "/iam/roles" },
};

/** Refetches a user, group or role and its policies after a change on another page. */
export async function refreshPrincipal(kind: PrincipalKind, name: string) {
  const base = principalApi(kind, name);
  await Promise.all([invalidate(base), invalidate(`${base}/policies`), invalidate(`/api/iam/${kind}s`)]);
}

/** IAM > Users > name > page */
export function usePrincipalBreadcrumbs(kind: PrincipalKind, name: string, page?: { text: string; href: string }) {
  useBreadcrumbs([
    { text: "IAM", href: "/iam" },
    LIST[kind],
    { text: name, href: principalHref(kind, name) },
    ...(page ? [page] : []),
  ]);
}

/** "Attach policies" for a group or role: current policies, then the others to choose from. */
export function AttachPoliciesPage({ kind, name }: { kind: "group" | "role"; name: string }) {
  const href = principalHref(kind, name);
  usePrincipalBreadcrumbs(kind, name, { text: "Attach policies", href: `${href}/attach-policies` });
  const router = useRouter();
  const run = useAction();
  const base = principalApi(kind, name);
  const { data } = useApi<{ policies: PermissionRow[] }>(`${base}/policies`);
  const [selected, setSelected] = useState<PolicyRow[]>([]);
  const [busy, setBusy] = useState(false);
  const current = (data?.policies ?? []).filter((p) => p.arn);

  async function attach() {
    setBusy(true);
    const done = await run(
      async () => {
        for (const p of selected) await api(`${base}/policies`, { method: "POST", body: JSON.stringify({ policyArn: p.arn }) });
      },
      selected.length === 1 ? `Policy was successfully attached to ${kind}.` : `Policies were successfully attached to ${kind}.`,
      { successPath: href },
    );
    setBusy(false);
    if (done.ok) {
      await refreshPrincipal(kind, name);
      router.push(href);
    }
  }

  return (
    <ContentLayout header={<Header variant="h1">Attach policy to {name}</Header>}>
      <Form
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(href)}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} disabled={selected.length === 0} onClick={attach}>
              Attach policies
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Container>
            <ExpandableSection headerText={`Current permissions policies (${current.length})`}>
              {current.length ? current.map((p) => <div key={p.arn}>{p.name}</div>) : "No policies attached."}
            </ExpandableSection>
          </Container>
          <PoliciesTable
            title="Other permissions policies"
            selectionType="multi"
            selected={selected}
            onChange={setSelected}
            excludeArns={current.map((p) => p.arn!)}
          />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}

/** Creates an inline policy, or edits one with `?name=`: Specify permissions, then Review. */
export function InlinePolicyWizard({ kind, name }: { kind: PrincipalKind; name: string }) {
  const editing = useSearchParams().get("name");
  const href = principalHref(kind, name);
  const base = principalApi(kind, name);
  usePrincipalBreadcrumbs(kind, name, {
    text: editing ? "Edit policy" : "Create policy",
    href: `${href}/create-inline-policy${editing ? `?name=${encodeURIComponent(editing)}` : ""}`,
  });
  const { data: existing, error: loadError } = useApi<{ document: unknown }>(
    editing ? `${base}/inline?name=${encodeURIComponent(editing)}` : null,
  );
  if (editing && !existing) {
    return <StatusIndicator type={loadError ? "error" : "loading"}>{loadError?.message ?? "Loading policy"}</StatusIndicator>;
  }
  return (
    <InlinePolicyForm
      key={editing ?? "new"}
      kind={kind}
      name={name}
      editing={editing}
      initial={existing ? JSON.stringify(existing.document, null, 4) : NEW_POLICY}
    />
  );
}

function InlinePolicyForm(props: { kind: PrincipalKind; name: string; editing: string | null; initial: string }) {
  const router = useRouter();
  const run = useAction();
  const href = principalHref(props.kind, props.name);
  const [step, setStep] = useState(0);
  const [document, setDocument] = useState(props.initial);
  const [policyName, setPolicyName] = useState(props.editing ?? "");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const documentError = policyDocumentError(document);
  const nameError = iamNameError(policyName, 128);

  return (
    <Wizard
      i18nStrings={{ ...WIZARD_STRINGS, submitButton: props.editing ? "Save changes" : "Create policy" }}
      activeStepIndex={step}
      isLoadingNextStep={busy}
      onCancel={() => router.push(href)}
      onNavigate={({ detail }) => {
        if (detail.requestedStepIndex > step && documentError) {
          setTouched(true);
          return;
        }
        setStep(detail.requestedStepIndex);
      }}
      onSubmit={async () => {
        setTouched(true);
        if (nameError || documentError) return;
        setBusy(true);
        const done = await run(
          () =>
            api(`${principalApi(props.kind, props.name)}/inline`, {
              method: "PUT",
              body: JSON.stringify({ name: policyName, document }),
            }),
          props.editing ? `Policy ${policyName} updated.` : `Policy ${policyName} created.`,
          { successPath: href, inlineError: true },
        );
        setBusy(false);
        if (done.ok) {
      await refreshPrincipal(props.kind, props.name);
      router.push(href);
    }
        else setError(done.error);
      }}
      steps={[
        {
          title: "Specify permissions",
          description: "Add permissions by writing statements in JSON.",
          content: <PolicyEditor value={document} onChange={setDocument} error={touched ? documentError : null} />,
        },
        {
          title: "Review and create",
          description: "Review the permissions in this policy and give it a name.",
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Policy details</Header>}>
                <FormField
                  label="Policy name"
                  description="Enter a meaningful name to identify this policy."
                  constraintText="Maximum 128 characters. Use letters, numbers and '+=,.@-_' characters."
                  errorText={touched ? nameError : undefined}
                >
                  <Input value={policyName} disabled={!!props.editing} onChange={({ detail }) => setPolicyName(detail.value)} />
                </FormField>
              </Container>
              <Container header={<Header variant="h2">Permissions defined in this policy</Header>}>
                <CodeBlock label="Policy document" code={documentError ? document : JSON.stringify(JSON.parse(document), null, 4)} />
              </Container>
              <ActionErrorAlert error={error} />
            </SpaceBetween>
          ),
        },
      ]}
    />
  );
}

/** "Set permissions boundary": choose one managed policy. */
export function SetBoundaryPage({ kind, name }: { kind: "user" | "role"; name: string }) {
  const href = principalHref(kind, name);
  usePrincipalBreadcrumbs(kind, name, { text: "Set permissions boundary", href: `${href}/set-boundary` });
  const router = useRouter();
  const run = useAction();
  const [selected, setSelected] = useState<PolicyRow[]>([]);
  const [busy, setBusy] = useState(false);
  return (
    <ContentLayout
      header={
        <Header variant="h1" description={`Choose a managed policy to set the maximum permissions for this ${kind}.`}>
          Set permissions boundary
        </Header>
      }
    >
      <Form
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(href)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={selected.length === 0}
              onClick={async () => {
                setBusy(true);
                const done = await run(
                  () =>
                    api(`${principalApi(kind, name)}/boundary`, {
                      method: "PUT",
                      body: JSON.stringify({ policyArn: selected[0].arn }),
                    }),
                  "Permissions boundary set.",
                  { successPath: href },
                );
                setBusy(false);
                if (done.ok) {
      await refreshPrincipal(kind, name);
      router.push(href);
    }
              }}
            >
              Set boundary
            </Button>
          </SpaceBetween>
        }
      >
        <PoliciesTable title="Permissions policies" selectionType="single" selected={selected} onChange={setSelected} />
      </Form>
    </ContentLayout>
  );
}

/** A table that lists permissions in a review step: name, type and how they are used. */
export function PermissionsSummary({ rows }: { rows: { name: string; type: string; usedAs: string }[] }) {
  return (
    <Table
      variant="embedded"
      items={rows}
      columnDefinitions={[
        { id: "name", header: "Name", cell: (r) => r.name },
        { id: "type", header: "Type", cell: (r) => r.type },
        { id: "used", header: "Used as", cell: (r) => r.usedAs },
      ]}
      empty={
        <Box textAlign="center" color="inherit">
          No permissions.
        </Box>
      }
    />
  );
}

export interface UserRow {
  name: string;
  arn: string;
  path?: string;
  createdAt?: string;
  groups: number;
  passwordLastUsed?: string;
  accessKeyId?: string;
  accessKeyCreatedAt?: string;
}

export interface GroupRow {
  name: string;
  arn: string;
  createdAt?: string;
  users: number;
  policies: number;
}

/** A searchable table of users to choose from. */
export function UsersPicker(props: {
  title: string;
  description?: string;
  selectionType: "single" | "multi";
  selected: UserRow[];
  onChange: (selected: UserRow[]) => void;
  exclude?: string[];
}) {
  const { data, isLoading, mutate } = useApi<{ users: UserRow[] }>("/api/iam/users");
  const users = (data?.users ?? []).filter((u) => !props.exclude?.includes(u.name));
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount } = useCollection(users, {
    filtering: {},
    pagination: { pageSize: 10 },
    sorting: { defaultState: { sortingColumn: { sortingField: "name" } } },
  });
  return (
    <Table
      {...collectionProps}
      loading={isLoading}
      loadingText="Loading users"
      items={items}
      trackBy="name"
      selectionType={props.selectionType}
      selectedItems={props.selected}
      onSelectionChange={({ detail }) => props.onChange(detail.selectedItems)}
      header={
        <Header
          counter={data ? `(${users.length})` : undefined}
          description={props.description}
          actions={<Button iconName="refresh" ariaLabel="Refresh users" onClick={() => mutate()} />}
        >
          {props.title}
        </Header>
      }
      filter={<TextFilter {...filterProps} filteringPlaceholder="Search" countText={`${filteredItemsCount} matches`} />}
      pagination={<Pagination {...paginationProps} />}
      columnDefinitions={[
        { id: "name", header: "User name", sortingField: "name", cell: (u) => u.name },
        { id: "groups", header: "Groups", sortingField: "groups", cell: (u) => u.groups },
        { id: "last", header: "Last activity", cell: (u) => (u.passwordLastUsed ? formatDate(u.passwordLastUsed) : "-") },
        { id: "created", header: "Creation time", sortingField: "createdAt", cell: (u) => formatDate(u.createdAt) },
      ]}
      empty={
        <Box textAlign="center" color="inherit">
          No resources to display
        </Box>
      }
    />
  );
}

/** A searchable table of user groups to choose from, with an optional "Create group" action. */
export function GroupsPicker(props: {
  title: string;
  description?: string;
  selected: GroupRow[];
  onChange: (selected: GroupRow[]) => void;
  exclude?: string[];
  allowCreate?: boolean;
}) {
  const { data, isLoading, mutate } = useApi<{ groups: GroupRow[] }>("/api/iam/groups");
  const [creating, setCreating] = useState(false);
  const groups = (data?.groups ?? []).filter((g) => !props.exclude?.includes(g.name));
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount } = useCollection(groups, {
    filtering: {},
    pagination: { pageSize: 10 },
    sorting: { defaultState: { sortingColumn: { sortingField: "name" } } },
  });
  return (
    <>
      <Table
        {...collectionProps}
        loading={isLoading}
        loadingText="Loading user groups"
        items={items}
        trackBy="name"
        selectionType="multi"
        selectedItems={props.selected}
        onSelectionChange={({ detail }) => props.onChange(detail.selectedItems)}
        header={
          <Header
            counter={data ? `(${groups.length})` : undefined}
            description={props.description}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh groups" onClick={() => mutate()} />
                {props.allowCreate && <Button onClick={() => setCreating(true)}>Create group</Button>}
              </SpaceBetween>
            }
          >
            {props.title}
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Search" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Group name", sortingField: "name", cell: (g) => g.name },
          { id: "users", header: "Users", sortingField: "users", cell: (g) => g.users },
          { id: "policies", header: "Attached policies", sortingField: "policies", cell: (g) => g.policies },
          { id: "created", header: "Created", sortingField: "createdAt", cell: (g) => formatDate(g.createdAt) },
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            No resources to display
          </Box>
        }
      />
      {creating && (
        <CreateGroupModal
          onDismiss={() => setCreating(false)}
          onCreated={async (name) => {
            setCreating(false);
            const fresh = await mutate();
            const created = fresh?.groups.find((g) => g.name === name);
            if (created) props.onChange([...props.selected, created]);
          }}
        />
      )}
    </>
  );
}

/** The "Create user group" dialog offered while adding a user to groups. */
function CreateGroupModal({ onDismiss, onCreated }: { onDismiss: () => void; onCreated: (name: string) => void }) {
  const run = useAction();
  const [name, setName] = useState("");
  const [policies, setPolicies] = useState<PolicyRow[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const nameError = iamNameError(name, 128);
  return (
    <Modal
      visible
      size="max"
      header="Create user group"
      onDismiss={onDismiss}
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
                setTouched(true);
                if (nameError) return;
                setBusy(true);
                const done = await run(
                  () =>
                    api("/api/iam/groups", {
                      method: "POST",
                      body: JSON.stringify({ name, policyArns: policies.map((p) => p.arn) }),
                    }),
                  `${name} user group created.`,
                  { inlineError: true },
                );
                setBusy(false);
                if (done.ok) onCreated(name);
                else setError(done.error);
              }}
            >
              Create user group
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="l">
        <FormField
          label="User group name"
          constraintText="Maximum 128 characters. Use letters, numbers and '+=,.@-_' characters."
          errorText={touched ? nameError : undefined}
        >
          <Input value={name} onChange={({ detail }) => setName(detail.value)} />
        </FormField>
        <PoliciesTable title="Permissions policies" selectionType="multi" selected={policies} onChange={setPolicies} variant="embedded" />
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Modal>
  );
}
