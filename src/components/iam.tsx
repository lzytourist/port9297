"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Alert from "@cloudscape-design/components/alert";
import AttributeEditor from "@cloudscape-design/components/attribute-editor";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import Pagination from "@cloudscape-design/components/pagination";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import type { WizardProps } from "@cloudscape-design/components/wizard";
import CodeBlock from "@/components/CodeBlock";
import CodeEditor from "@/components/CodeEditor";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import {
  groupHref,
  policyHref,
  principalApi,
  principalHref,
  tagsError,
  type PermissionRow,
  type PrincipalKind,
  type TagPair,
} from "@/lib/iam";

export { ConsoleLink };

export interface PolicyRow {
  name: string;
  arn: string;
  type: "AWS managed" | "Customer managed";
  attachmentCount?: number;
  boundaryCount?: number;
  description?: string;
}

export const WIZARD_STRINGS: WizardProps.I18nStrings = {
  stepNumberLabel: (n) => `Step ${n}`,
  collapsedStepsLabel: (n, total) => `Step ${n} of ${total}`,
  skipToButtonLabel: (step) => `Skip to ${step.title}`,
  navigationAriaLabel: "Steps",
  cancelButton: "Cancel",
  previousButton: "Previous",
  nextButton: "Next",
  optional: "optional",
};

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      <div>{children}</div>
    </div>
  );
}

/** Policies are stored and shown, but the emulator doesn't check them on requests. */
export function NotEnforcedNotice() {
  return (
    <Alert type="info" header="Permissions aren't enforced by AWS Emulator">
      You can create users, groups, roles and policies and attach them as in AWS, which is good practice for writing
      policies. But the emulator allows every request whatever the policies say, so a missing permission won&apos;t
      cause an error here as it would in AWS.
    </Alert>
  );
}

const POLICY_TYPES = [
  { value: "all", label: "All types" },
  { value: "AWS managed", label: "AWS managed" },
  { value: "Customer managed", label: "Customer managed" },
];

/** A searchable table of managed policies, as on the console's "Attach policies" pages. */
export function PoliciesTable(props: {
  title?: string;
  description?: string;
  selectionType: "single" | "multi";
  selected: PolicyRow[];
  onChange: (selected: PolicyRow[]) => void;
  /** Policies to leave out, such as those already attached. */
  excludeArns?: string[];
  variant?: "container" | "embedded" | "borderless";
  headerActions?: React.ReactNode;
}) {
  const { data, isLoading, mutate } = useApi<{ policies: PolicyRow[] }>("/api/iam/policies?scope=all");
  const [type, setType] = useState("all");
  const policies = (data?.policies ?? []).filter(
    (p) => !props.excludeArns?.includes(p.arn) && (type === "all" || p.type === type),
  );
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount } = useCollection(policies, {
    filtering: {
      fields: ["name", "description"],
      noMatch: (
        <Box textAlign="center" color="inherit">
          No policies match.
        </Box>
      ),
    },
    pagination: { pageSize: 10 },
    sorting: { defaultState: { sortingColumn: { sortingField: "name" } } },
  });

  return (
    <Table
      {...collectionProps}
      variant={props.variant ?? "container"}
      loading={isLoading}
      loadingText="Loading policies"
      items={items}
      trackBy="arn"
      selectionType={props.selectionType}
      selectedItems={props.selected}
      onSelectionChange={({ detail }) => props.onChange(detail.selectedItems)}
      header={
        <Header
          counter={data ? `(${policies.length})` : undefined}
          description={props.description}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh policies" onClick={() => mutate()} />
              {props.headerActions}
            </SpaceBetween>
          }
        >
          {props.title ?? "Permissions policies"}
        </Header>
      }
      filter={
        <SpaceBetween direction="horizontal" size="xs">
          <TextFilter {...filterProps} filteringPlaceholder="Search" countText={`${filteredItemsCount} matches`} />
          <Select
            ariaLabel="Filter by Type"
            selectedOption={POLICY_TYPES.find((t) => t.value === type) ?? null}
            onChange={({ detail }) => setType(detail.selectedOption.value!)}
            options={POLICY_TYPES}
          />
        </SpaceBetween>
      }
      pagination={<Pagination {...paginationProps} />}
      columnDefinitions={[
        { id: "name", header: "Policy name", sortingField: "name", cell: (p) => p.name },
        { id: "type", header: "Type", sortingField: "type", cell: (p) => p.type },
        { id: "attached", header: "Attached entities", sortingField: "attachmentCount", cell: (p) => p.attachmentCount ?? 0 },
      ]}
    />
  );
}

/** The JSON tab of the console's policy editor. */
export function PolicyEditor(props: {
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
  label?: string;
  rows?: number;
}) {
  const limit = 6144;
  const compact = (() => {
    try {
      return JSON.stringify(JSON.parse(props.value)).length;
    } catch {
      return props.value.length;
    }
  })();
  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            <SegmentedControl
              label="Editor"
              selectedId="json"
              onChange={() => undefined}
              options={[
                { id: "visual", text: "Visual", disabled: true, iconName: "edit" },
                { id: "json", text: "JSON" },
              ]}
            />
          }
        >
          {props.label ?? "Policy editor"}
        </Header>
      }
      footer={
        <Box variant="small" color="text-body-secondary">
          {Math.max(0, limit - compact)} of {limit} characters remaining (whitespace doesn&apos;t count). The visual
          editor isn&apos;t available in this console yet.
        </Box>
      }
    >
      <FormField errorText={props.error} stretch>
        <CodeEditor ariaLabel={`${props.label ?? "Policy editor"} JSON`} value={props.value} onChange={props.onChange} rows={props.rows ?? 20} />
      </FormField>
    </Container>
  );
}

/** "Add new tag" rows, as in the console's create wizards and "Manage tags". */
export function TagsEditor({ tags, onChange }: { tags: TagPair[]; onChange: (tags: TagPair[]) => void }) {
  const error = tagsError(tags);
  return (
    <SpaceBetween size="s">
      <AttributeEditor
        items={tags}
        onAddButtonClick={() => onChange([...tags, { key: "", value: "" }])}
        onRemoveButtonClick={({ detail }) => onChange(tags.filter((_, i) => i !== detail.itemIndex))}
        addButtonText="Add new tag"
        removeButtonText="Remove"
        empty="No tags associated with the resource."
        additionalInfo={`You can add up to ${50 - tags.length} more tags.`}
        definition={[
          {
            label: "Key",
            control: (item, i) => (
              <Input
                value={item.key}
                placeholder="Enter key"
                onChange={({ detail }) => onChange(tags.map((t, j) => (j === i ? { ...t, key: detail.value } : t)))}
              />
            ),
          },
          {
            label: "Value - optional",
            control: (item, i) => (
              <Input
                value={item.value}
                placeholder="Enter value"
                onChange={({ detail }) => onChange(tags.map((t, j) => (j === i ? { ...t, value: detail.value } : t)))}
              />
            ),
          },
        ]}
      />
      {error && tags.length > 0 && <StatusIndicator type="error">{error}</StatusIndicator>}
    </SpaceBetween>
  );
}

/** The Tags tab of a user, role or policy. */
export function TagsTab({ apiPath, resource }: { apiPath: string; resource: string }) {
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ tags: TagPair[] }>(apiPath);
  const [editing, setEditing] = useState<TagPair[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  return (
    <>
      <Table
        loading={isLoading}
        items={data?.tags ?? []}
        header={
          <Header
            counter={data ? `(${data.tags.length})` : undefined}
            description={`Tags are key-value pairs you can add to the ${resource} to help identify, organize or search for it.`}
            actions={<Button onClick={() => setEditing(data?.tags ?? [])}>Manage tags</Button>}
          >
            Tags
          </Header>
        }
        columnDefinitions={[
          { id: "key", header: "Key", cell: (t) => t.key },
          { id: "value", header: "Value", cell: (t) => t.value || "-" },
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            No tags associated with the resource.
          </Box>
        }
      />
      <Modal
        visible={editing !== null}
        size="large"
        header="Manage tags"
        onDismiss={() => setEditing(null)}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={busy}
                disabled={!!(editing && tagsError(editing))}
                onClick={async () => {
                  setBusy(true);
                  const done = await run(
                    () => api(apiPath, { method: "PUT", body: JSON.stringify({ tags: editing }) }),
                    "Tags saved.",
                    { inlineError: true },
                  );
                  setBusy(false);
                  if (done.ok) {
                    setEditing(null);
                    setError(null);
                    void mutate();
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
          {editing && <TagsEditor tags={editing} onChange={setEditing} />}
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Modal>
    </>
  );
}

interface LastAccessedService {
  name: string;
  namespace: string;
  lastAccessed?: string;
}

/** The Last Accessed tab: which services an identity or policy used recently. */
export function LastAccessedTab({ arn }: { arn: string }) {
  const { data, isLoading, error, mutate } = useApi<{ services: LastAccessedService[] }>(
    `/api/iam/last-accessed?arn=${encodeURIComponent(arn)}`,
  );
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount } = useCollection(data?.services ?? [], {
    filtering: {},
    pagination: { pageSize: 20 },
    sorting: { defaultState: { sortingColumn: { sortingField: "name" } } },
  });
  return (
    <SpaceBetween size="l">
      <Alert type="info">
        AWS Emulator doesn&apos;t record when services are used, so every service shows as not accessed.
      </Alert>
      <Table
        {...collectionProps}
        loading={isLoading}
        loadingText="Generating report"
        items={items}
        header={
          <Header
            counter={data ? `(${data.services.length})` : undefined}
            description="Services this entity has permissions for, and when they were last used."
            actions={<Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />}
          >
            Allowed services
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Filter services" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Service", sortingField: "name", cell: (s) => s.name },
          {
            id: "last",
            header: "Last accessed",
            cell: (s) => (s.lastAccessed ? formatDate(s.lastAccessed) : "Not accessed in the tracking period"),
          },
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            {error ? error.message : "No services."}
          </Box>
        }
      />
    </SpaceBetween>
  );
}

/** Shows an inline policy's document, with Edit, as when you expand it in the console. */
function InlinePolicyModal(props: { kind: PrincipalKind; name: string; policy: string; onDismiss: () => void }) {
  const router = useRouter();
  const { data, error } = useApi<{ document: unknown }>(
    `${principalApi(props.kind, props.name)}/inline?name=${encodeURIComponent(props.policy)}`,
  );
  return (
    <Modal
      visible
      size="large"
      header={props.policy}
      onDismiss={props.onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={props.onDismiss}>
              Close
            </Button>
            <Button
              onClick={() =>
                router.push(
                  `${principalHref(props.kind, props.name)}/create-inline-policy?name=${encodeURIComponent(props.policy)}`,
                )
              }
            >
              Edit
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      {data ? (
        <CodeBlock label="Policy document" code={JSON.stringify(data.document, null, 4)} />
      ) : (
        <StatusIndicator type={error ? "error" : "loading"}>{error?.message ?? "Loading"}</StatusIndicator>
      )}
    </Modal>
  );
}

/**
 * The Permissions tab of a user, group or role: the policies table with Remove and
 * "Add permissions", and (users and roles) the permissions boundary.
 */
export function PermissionsTab(props: {
  kind: PrincipalKind;
  name: string;
  boundary?: string;
  onChanged?: () => void;
}) {
  const router = useRouter();
  const run = useAction();
  const base = principalApi(props.kind, props.name);
  const href = principalHref(props.kind, props.name);
  const { data, isLoading, mutate } = useApi<{ policies: PermissionRow[] }>(`${base}/policies`);
  const [selected, setSelected] = useState<PermissionRow[]>([]);
  const [removing, setRemoving] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [removingBoundary, setRemovingBoundary] = useState(false);
  const { items, collectionProps, filterProps, filteredItemsCount, paginationProps } = useCollection(data?.policies ?? [], {
    filtering: { fields: ["name", "type", "attachedVia"] },
    pagination: { pageSize: 20 },
    sorting: {},
  });
  const keyOf = (p: PermissionRow) => `${p.attachedVia}|${p.arn ?? p.name}`;
  const isUser = props.kind === "user";

  async function remove() {
    const done = await run(
      async () => {
        for (const p of selected) {
          if (p.attachedVia.startsWith("Group ")) {
            // Removing a policy a user gets through a group removes the user from the group.
            const group = p.attachedVia.slice("Group ".length);
            await api(`${base}/groups`, { method: "DELETE", body: JSON.stringify({ groups: [group] }) });
          } else if (p.type === "Customer inline") {
            await api(`${base}/inline?name=${encodeURIComponent(p.name)}`, { method: "DELETE" });
          } else {
            await api(`${base}/policies`, { method: "DELETE", body: JSON.stringify({ policyArn: p.arn }) });
          }
        }
      },
      selected.length === 1 ? `Policy ${selected[0].name} removed.` : `${selected.length} policies removed.`,
    );
    setRemoving(false);
    if (done.ok) setSelected([]);
    await mutate();
    props.onChanged?.();
  }

  return (
    <SpaceBetween size="l">
      <NotEnforcedNotice />
      <Table
        {...collectionProps}
        loading={isLoading}
        loadingText="Loading policies"
        items={items}
        trackBy={keyOf}
        selectionType="multi"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={data ? `(${data.policies.length})` : undefined}
            description={
              isUser
                ? "Permissions are defined by policies attached to the user directly or through groups."
                : `Permissions are defined by policies attached to the ${props.kind}.`
            }
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={selected.length === 0} onClick={() => setRemoving(true)}>
                  Remove
                </Button>
                <ButtonDropdown
                  variant="primary"
                  items={[
                    isUser
                      ? { id: "add", text: "Add permissions" }
                      : { id: "attach", text: "Attach policies" },
                    { id: "inline", text: "Create inline policy" },
                  ]}
                  onItemClick={({ detail }) =>
                    router.push(
                      detail.id === "add"
                        ? `${href}/add-permissions`
                        : detail.id === "attach"
                          ? `${href}/attach-policies`
                          : `${href}/create-inline-policy`,
                    )
                  }
                >
                  Add permissions
                </ButtonDropdown>
              </SpaceBetween>
            }
          >
            Permissions policies
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Search" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          {
            id: "name",
            header: "Policy name",
            cell: (p) =>
              p.arn ? (
                <ConsoleLink href={policyHref(p.arn)}>{p.name}</ConsoleLink>
              ) : p.attachedVia === "Directly" ? (
                <Button variant="inline-link" onClick={() => setViewing(p.name)}>
                  {p.name}
                </Button>
              ) : (
                p.name
              ),
          },
          { id: "type", header: "Type", cell: (p) => p.type },
          ...(isUser
            ? [
                {
                  id: "via",
                  header: "Attached via",
                  cell: (p: PermissionRow) =>
                    p.attachedVia.startsWith("Group ") ? (
                      <>
                        Group <ConsoleLink href={groupHref(p.attachedVia.slice(6))}>{p.attachedVia.slice(6)}</ConsoleLink>
                      </>
                    ) : (
                      p.attachedVia
                    ),
                },
              ]
            : []),
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            No resources to display
          </Box>
        }
      />
      {props.kind !== "group" && (
        <Container
          header={
            <Header
              variant="h2"
              description={`Set a managed policy that controls the maximum permissions this ${props.kind} can have.`}
              actions={
                props.boundary ? (
                  <SpaceBetween direction="horizontal" size="xs">
                    <Button onClick={() => setRemovingBoundary(true)}>Remove boundary</Button>
                    <Button onClick={() => router.push(`${href}/set-boundary`)}>Change boundary</Button>
                  </SpaceBetween>
                ) : (
                  <Button onClick={() => router.push(`${href}/set-boundary`)}>Set permissions boundary</Button>
                )
              }
            >
              Permissions boundary ({props.boundary ? "set" : "not set"})
            </Header>
          }
        >
          {props.boundary ? (
            <Field label="Permissions policy">
              <ConsoleLink href={policyHref(props.boundary)}>{props.boundary.split("/").pop()}</ConsoleLink>
            </Field>
          ) : (
            <Box color="text-body-secondary">No permissions boundary is set.</Box>
          )}
        </Container>
      )}
      <ConfirmModal
        visible={removing}
        title={selected.length === 1 ? `Remove ${selected[0].name}?` : `Remove ${selected.length} policies?`}
        confirmLabel="Remove policies"
        warning={
          selected.some((p) => p.attachedVia.startsWith("Group "))
            ? `Policies attached through a group are removed by removing ${props.name} from that group.`
            : undefined
        }
        onDismiss={() => setRemoving(false)}
        onConfirm={remove}
      >
        <Box>
          {selected.map((p) => (
            <div key={keyOf(p)}>
              <b>{p.name}</b> ({p.type}, {p.attachedVia.toLowerCase()})
            </div>
          ))}
        </Box>
      </ConfirmModal>
      <ConfirmModal
        visible={removingBoundary}
        title="Remove permissions boundary?"
        confirmLabel="Remove boundary"
        onDismiss={() => setRemovingBoundary(false)}
        onConfirm={async () => {
          const done = await run(() => api(`${base}/boundary`, { method: "DELETE" }), "Permissions boundary removed.");
          setRemovingBoundary(false);
          if (done.ok) props.onChanged?.();
        }}
      />
      {viewing && <InlinePolicyModal kind={props.kind} name={props.name} policy={viewing} onDismiss={() => setViewing(null)} />}
    </SpaceBetween>
  );
}
