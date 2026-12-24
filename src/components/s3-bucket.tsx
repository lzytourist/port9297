"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import CodeBlock from "@/components/CodeBlock";
import ConfirmModal from "@/components/ConfirmModal";
import { invalidate, useApi, useInstance } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { regionName } from "@/lib/regions";
import {
  bucketArn,
  bucketHref,
  ENCRYPTION_LABELS,
  OWNERSHIP_LABELS,
  PUBLIC_ACCESS_SETTINGS,
  storageClassLabel,
  type Encryption,
  type LifecycleRule,
  type ObjectOwnership,
  type PublicAccessBlock,
  type TagPair,
  type VersioningStatus,
} from "@/lib/s3";

/** "Block all public access" and the four settings under it. */
export function PublicAccessFields({ value, onChange }: { value: PublicAccessBlock; onChange: (v: PublicAccessBlock) => void }) {
  const all = Object.values(value).every(Boolean);
  const some = Object.values(value).some(Boolean);
  return (
    <SpaceBetween size="s">
      <Checkbox
        checked={all}
        indeterminate={!all && some}
        onChange={({ detail }) =>
          onChange({
            blockPublicAcls: detail.checked,
            ignorePublicAcls: detail.checked,
            blockPublicPolicy: detail.checked,
            restrictPublicBuckets: detail.checked,
          })
        }
        description="Turning this setting on is the same as turning on all four settings below. Each of the following settings are independent of one another."
      >
        <b>Block all public access</b>
      </Checkbox>
      <Box padding={{ left: "xl" }}>
        <SpaceBetween size="s">
          {PUBLIC_ACCESS_SETTINGS.map((s) => (
            <Checkbox
              key={s.key}
              checked={value[s.key]}
              onChange={({ detail }) => onChange({ ...value, [s.key]: detail.checked })}
              description={s.description}
            >
              {s.label}
            </Checkbox>
          ))}
        </SpaceBetween>
      </Box>
    </SpaceBetween>
  );
}

export interface BucketProperties {
  versioning: VersioningStatus;
  tags: TagPair[];
  encryption: Encryption;
  objectLock: { retention: { mode: string; days?: number; years?: number } | null } | null;
  website: { index?: string; error?: string; redirectAll?: { host: string; protocol?: string }; routingRules?: unknown[] } | null;
}

export interface BucketPermissions {
  publicAccess: PublicAccessBlock;
  policy: string | null;
  ownership: ObjectOwnership;
  acl: { owner?: string; grants: { grantee: string; type?: string; permission?: string }[] };
  cors: unknown[] | null;
}

function EditButton({ bucket, page }: { bucket: string; page: string }) {
  const router = useRouter();
  return <Button onClick={() => router.push(`/s3/buckets/${bucket}/${page}`)}>Edit</Button>;
}

export function PropertiesTab({ bucket, createdAt }: { bucket: string; createdAt?: string }) {
  const { region, port } = useInstance();
  const { data, error, isLoading } = useApi<BucketProperties>(`/api/s3/buckets/${bucket}/settings?tab=properties`);
  if (isLoading) return <StatusIndicator type="loading">Loading properties</StatusIndicator>;
  if (error || !data) return <StatusIndicator type="error">{error?.message ?? "Couldn't load properties."}</StatusIndicator>;
  const e = data.encryption;
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Bucket overview</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="AWS Region">{`${regionName(region)} ${region}`}</Field>
          <Field label="Amazon Resource Name (ARN)">
            <CopyToClipboard variant="inline" textToCopy={bucketArn(bucket)} copySuccessText="ARN copied" copyErrorText="Couldn't copy" />
          </Field>
          <Field label="Creation date">{formatDate(createdAt)}</Field>
        </ColumnLayout>
      </Container>
      <Container
        header={
          <Header
            variant="h2"
            description="Versioning is a means of keeping multiple variants of an object in the same bucket. You can use versioning to preserve, retrieve, and restore every version of every object stored in your bucket."
            actions={<EditButton bucket={bucket} page="edit-versioning" />}
          >
            Bucket Versioning
          </Header>
        }
      >
        <ColumnLayout columns={2} variant="text-grid">
          <Field label="Bucket Versioning">{data.versioning === "Unversioned" ? "Disabled" : data.versioning}</Field>
          <Field label="Multi-factor authentication (MFA) delete">Disabled</Field>
        </ColumnLayout>
      </Container>
      <Table
        items={data.tags}
        header={
          <Header
            counter={`(${data.tags.length})`}
            description="You can use bucket tags to track storage costs and organize buckets."
            actions={<EditButton bucket={bucket} page="edit-tags" />}
          >
            Tags
          </Header>
        }
        columnDefinitions={[
          { id: "key", header: "Key", cell: (t) => t.key },
          { id: "value", header: "Value", cell: (t) => t.value || "-" },
        ]}
        empty={<Box textAlign="center" color="inherit">No tags associated with this resource.</Box>}
      />
      <Container
        header={
          <Header
            variant="h2"
            description="Server-side encryption is automatically applied to new objects stored in this bucket."
            actions={<EditButton bucket={bucket} page="edit-encryption" />}
          >
            Default encryption
          </Header>
        }
      >
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Encryption type">{ENCRYPTION_LABELS[e.type] ?? e.type}</Field>
          {e.type !== "AES256" && <Field label="Encryption key ARN">{e.kmsKeyId ?? "AWS managed key (aws/s3)"}</Field>}
          <Field label="Bucket Key">{e.type === "aws:kms" ? (e.bucketKey ? "Enabled" : "Disabled") : "-"}</Field>
        </ColumnLayout>
      </Container>
      <Container
        header={
          <Header
            variant="h2"
            description="Store objects using a write-once-read-many (WORM) model to help you prevent objects from being deleted or overwritten for a fixed amount of time or indefinitely."
            actions={data.objectLock ? <EditButton bucket={bucket} page="edit-object-lock" /> : undefined}
          >
            Object Lock
          </Header>
        }
      >
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Object Lock">{data.objectLock ? "Enabled" : "Disabled"}</Field>
          {data.objectLock && (
            <>
              <Field label="Default retention">{data.objectLock.retention ? "Enabled" : "Disabled"}</Field>
              {data.objectLock.retention && (
                <Field label="Default retention mode and period">
                  {`${data.objectLock.retention.mode === "GOVERNANCE" ? "Governance" : "Compliance"}, ${
                    data.objectLock.retention.days ? `${data.objectLock.retention.days} days` : `${data.objectLock.retention.years} years`
                  }`}
                </Field>
              )}
            </>
          )}
        </ColumnLayout>
        {!data.objectLock && (
          <Box variant="small" color="text-body-secondary">
            Object Lock can only be enabled when you create a bucket.
          </Box>
        )}
      </Container>
      <Container
        header={
          <Header
            variant="h2"
            description="Use this bucket to host a website or redirect requests."
            actions={<EditButton bucket={bucket} page="edit-website" />}
          >
            Static website hosting
          </Header>
        }
      >
        {data.website ? (
          <ColumnLayout columns={3} variant="text-grid">
            <Field label="Static website hosting">Enabled</Field>
            <Field label="Hosting type">{data.website.redirectAll ? "Redirect requests for an object" : "Bucket hosting"}</Field>
            <Field label="Bucket website endpoint">
              <SpaceBetween size="xxs">
                <span>{`http://${bucket}.s3-website-${region}.amazonaws.com`}</span>
                <Box variant="small" color="text-body-secondary">
                  AWS Emulator saves the website settings but doesn&apos;t serve the website (port {port}).
                </Box>
              </SpaceBetween>
            </Field>
          </ColumnLayout>
        ) : (
          <Field label="Static website hosting">Disabled</Field>
        )}
      </Container>
    </SpaceBetween>
  );
}

export function PermissionsTab({ bucket }: { bucket: string }) {
  const run = useAction();
  const { data, error, isLoading, mutate } = useApi<BucketPermissions>(`/api/s3/buckets/${bucket}/settings?tab=permissions`);
  const [deleting, setDeleting] = useState<"policy" | "cors" | null>(null);
  if (isLoading) return <StatusIndicator type="loading">Loading permissions</StatusIndicator>;
  if (error || !data) return <StatusIndicator type="error">{error?.message ?? "Couldn't load permissions."}</StatusIndicator>;
  const blocked = Object.values(data.publicAccess).every(Boolean);
  const policy = data.policy ? JSON.stringify(JSON.parse(data.policy), null, 2) : null;
  const aclsEnabled = data.ownership !== "BucketOwnerEnforced";

  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Permissions overview</Header>}>
        <Field label="Access">{blocked ? "Bucket and objects not public" : "Objects can be public"}</Field>
      </Container>
      <Container
        header={
          <Header
            variant="h2"
            description="Public access is granted to buckets and objects through access control lists (ACLs), bucket policies, access point policies, or all."
            actions={<EditButton bucket={bucket} page="edit-public-access" />}
          >
            Block public access (bucket settings)
          </Header>
        }
      >
        <SpaceBetween size="s">
          <Field label="Block all public access">
            <StatusIndicator type={blocked ? "success" : "warning"}>{blocked ? "On" : "Off"}</StatusIndicator>
          </Field>
          {!blocked &&
            PUBLIC_ACCESS_SETTINGS.map((s) => (
              <Box key={s.key} padding={{ left: "l" }}>
                <StatusIndicator type={data.publicAccess[s.key] ? "success" : "warning"}>
                  {data.publicAccess[s.key] ? "On" : "Off"}
                </StatusIndicator>{" "}
                {s.label}
              </Box>
            ))}
        </SpaceBetween>
      </Container>
      <Container
        header={
          <Header
            variant="h2"
            description="The bucket policy, written in JSON, provides access to the objects stored in the bucket. Bucket policies don't apply to objects owned by other accounts."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <EditButton bucket={bucket} page="edit-policy" />
                <Button disabled={!policy} onClick={() => setDeleting("policy")}>
                  Delete
                </Button>
              </SpaceBetween>
            }
          >
            Bucket policy
          </Header>
        }
      >
        {policy ? <CodeBlock label="Bucket policy" code={policy} /> : <Box color="text-body-secondary">No policy to display.</Box>}
      </Container>
      <Container
        header={
          <Header
            variant="h2"
            description="Control ownership of objects written to this bucket from other AWS accounts and the use of access control lists (ACLs)."
            actions={<EditButton bucket={bucket} page="edit-ownership" />}
          >
            Object Ownership
          </Header>
        }
      >
        <SpaceBetween size="s">
          <Field label={OWNERSHIP_LABELS[data.ownership]}>
            {aclsEnabled
              ? "ACLs are enabled. Access to this bucket and its objects can be specified using ACLs."
              : "ACLs are disabled. All objects in this bucket are owned by this account. Access to this bucket and its objects is specified using only policies."}
          </Field>
        </SpaceBetween>
      </Container>
      <Table
        items={data.acl.grants}
        header={
          <Header
            variant="h2"
            description={
              aclsEnabled
                ? "Grant basic read/write permissions to other AWS accounts."
                : "This bucket has the bucket owner enforced setting applied for Object Ownership. Use bucket policies to control access."
            }
          >
            Access control list (ACL)
          </Header>
        }
        columnDefinitions={[
          { id: "grantee", header: "Grantee", cell: (g) => (g.type === "CanonicalUser" ? `Bucket owner (your AWS account)` : g.grantee) },
          { id: "permission", header: "Permission", cell: (g) => g.permission ?? "-" },
          { id: "id", header: "Canonical ID", cell: (g) => (g.type === "CanonicalUser" ? <Box variant="code">{g.grantee}</Box> : "-") },
        ]}
      />
      <Container
        header={
          <Header
            variant="h2"
            description="The CORS configuration, written in JSON, defines a way for client web applications that are loaded in one domain to interact with resources in a different domain."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <EditButton bucket={bucket} page="edit-cors" />
                <Button disabled={!data.cors} onClick={() => setDeleting("cors")}>
                  Delete
                </Button>
              </SpaceBetween>
            }
          >
            Cross-origin resource sharing (CORS)
          </Header>
        }
      >
        {data.cors ? (
          <CodeBlock label="CORS configuration" code={JSON.stringify(data.cors, null, 2)} />
        ) : (
          <Box color="text-body-secondary">No configurations to display.</Box>
        )}
      </Container>
      <ConfirmModal
        visible={deleting !== null}
        title={deleting === "policy" ? "Delete bucket policy?" : "Delete CORS configuration?"}
        confirmLabel="Delete"
        confirmPhrase="delete"
        warning={
          deleting === "policy"
            ? "Deleting the bucket policy removes the access it grants. This can't be undone."
            : "Web pages on other domains will no longer be able to send requests to this bucket."
        }
        onDismiss={() => setDeleting(null)}
        onConfirm={async () => {
          const setting = deleting!;
          await run(
            () => api(`/api/s3/buckets/${bucket}/settings`, { method: "PUT", body: JSON.stringify({ setting, value: null }) }),
            setting === "policy" ? "Successfully deleted bucket policy." : "Successfully deleted CORS configuration.",
          );
          setDeleting(null);
          await mutate();
        }}
      />
    </SpaceBetween>
  );
}

function scopeText(r: LifecycleRule) {
  const parts = [
    r.prefix && `Prefix: ${r.prefix}`,
    ...r.tags.map((t) => `Tag: ${t.key}=${t.value}`),
    r.minSize !== undefined && `Size > ${r.minSize} B`,
    r.maxSize !== undefined && `Size < ${r.maxSize} B`,
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "Entire bucket";
}

export function actionsText(r: LifecycleRule) {
  return [
    ...r.transitions.map((x) => `Transition current versions to ${storageClassLabel(x.storageClass)} after ${x.days} days`),
    ...r.noncurrentTransitions.map((x) => `Transition noncurrent versions to ${storageClassLabel(x.storageClass)} after ${x.days} days`),
    r.expirationDays !== undefined && `Expire current versions after ${r.expirationDays} days`,
    r.noncurrentExpiration && `Permanently delete noncurrent versions after ${r.noncurrentExpiration.days} days`,
    r.expiredDeleteMarkers && "Delete expired object delete markers",
    r.abortMultipartDays !== undefined && `Delete incomplete multipart uploads after ${r.abortMultipartDays} days`,
  ].filter(Boolean) as string[];
}

export function ManagementTab({ bucket }: { bucket: string }) {
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ rules: LifecycleRule[] }>(`/api/s3/buckets/${bucket}/lifecycle`);
  const [selected, setSelected] = useState<LifecycleRule[]>([]);
  const [deleting, setDeleting] = useState(false);
  const rules = data?.rules ?? [];
  const save = (next: LifecycleRule[]) =>
    api(`/api/s3/buckets/${bucket}/lifecycle`, { method: "PUT", body: JSON.stringify({ rules: next }) });

  return (
    <SpaceBetween size="l">
      <Table
        loading={isLoading}
        loadingText="Loading lifecycle rules"
        items={rules}
        trackBy="id"
        selectionType="multi"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={data ? `(${rules.length})` : undefined}
            description="Use lifecycle rules to define actions you want Amazon S3 to take during an object's lifetime such as transitioning objects to another storage class, archiving them, or deleting them after a specified period of time."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button
                  disabled={selected.length !== 1}
                  onClick={() => router.push(`/s3/buckets/${bucket}/lifecycle?rule=${encodeURIComponent(selected[0].id)}`)}
                >
                  Edit
                </Button>
                <Button disabled={selected.length === 0} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button
                  disabled={selected.length === 0}
                  onClick={async () => {
                    const ids = new Set(selected.map((r) => r.id));
                    const enable = selected.some((r) => r.status === "Disabled");
                    await run(
                      () => save(rules.map((r) => (ids.has(r.id) ? { ...r, status: enable ? "Enabled" : "Disabled" } : r))),
                      enable ? "Lifecycle rules enabled." : "Lifecycle rules disabled.",
                    );
                    setSelected([]);
                    await mutate();
                  }}
                >
                  {selected.some((r) => r.status === "Disabled") ? "Enable" : "Disable"}
                </Button>
                <Button variant="primary" onClick={() => router.push(`/s3/buckets/${bucket}/lifecycle`)}>
                  Create lifecycle rule
                </Button>
              </SpaceBetween>
            }
          >
            Lifecycle rules
          </Header>
        }
        columnDefinitions={[
          { id: "id", header: "Lifecycle rule name", cell: (r) => r.id },
          {
            id: "status",
            header: "Status",
            cell: (r) => <StatusIndicator type={r.status === "Enabled" ? "success" : "stopped"}>{r.status}</StatusIndicator>,
          },
          { id: "scope", header: "Scope", cell: scopeText },
          { id: "actions", header: "Actions", cell: (r) => actionsText(r).join("; ") || "-" },
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            <SpaceBetween size="xs">
              <b>No lifecycle rules</b>
              <Box color="inherit">There are no lifecycle rules for this bucket.</Box>
              <Button onClick={() => router.push(`/s3/buckets/${bucket}/lifecycle`)}>Create lifecycle rule</Button>
            </SpaceBetween>
          </Box>
        }
      />
      <ConfirmModal
        visible={deleting && selected.length > 0}
        title={selected.length === 1 ? `Delete lifecycle rule ${selected[0].id}?` : `Delete ${selected.length} lifecycle rules?`}
        confirmLabel="Delete"
        warning="S3 stops applying the deleted rules to objects in this bucket."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const ids = new Set(selected.map((r) => r.id));
          await run(() => save(rules.filter((r) => !ids.has(r.id))), "Lifecycle rules deleted.");
          setDeleting(false);
          setSelected([]);
          await mutate();
        }}
      />
    </SpaceBetween>
  );
}

/**
 * A bucket's "Edit ..." page: loads the tab's settings, shows a form, saves one setting and
 * returns to the tab.
 */
export function BucketEditPage<S, T>(props: {
  tab: "properties" | "permissions";
  title: string;
  description?: string;
  setting: string;
  initial: (settings: S) => T;
  render: (value: T, setValue: (v: T) => void, settings: S) => React.ReactNode;
  value: (v: T) => unknown;
  error?: (v: T, settings: S) => string | null;
  /** A phrase to type before saving, as Block Public Access asks for. */
  confirmPhrase?: (v: T, settings: S) => string | null;
  success: string;
}) {
  const { bucket } = useParams<{ bucket: string }>();
  const { data, error } = useApi<S>(`/api/s3/buckets/${bucket}/settings?tab=${props.tab}`);
  useBreadcrumbs([
    { text: "S3", href: "/s3" },
    { text: "General purpose buckets", href: "/s3" },
    { text: bucket, href: bucketHref(bucket, props.tab) },
    { text: props.title, href: "#" },
  ]);
  if (!data) return <StatusIndicator type={error ? "error" : "loading"}>{error?.message ?? "Loading"}</StatusIndicator>;
  return <BucketEditForm {...props} bucket={bucket} settings={data} />;
}

function BucketEditForm<S, T>(props: Parameters<typeof BucketEditPage<S, T>>[0] & { bucket: string; settings: S }) {
  const router = useRouter();
  const run = useAction();
  const [value, setValue] = useState<T>(() => props.initial(props.settings));
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const back = bucketHref(props.bucket, props.tab);
  const problem = props.error?.(value, props.settings) ?? null;
  const phrase = props.confirmPhrase?.(value, props.settings) ?? null;
  return (
    <ContentLayout header={<Header variant="h1" description={props.description}>{props.title}</Header>}>
      <Form
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(back)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={!!problem || (phrase !== null && typed !== phrase)}
              onClick={async () => {
                setBusy(true);
                const done = await run(
                  () =>
                    api(`/api/s3/buckets/${props.bucket}/settings`, {
                      method: "PUT",
                      body: JSON.stringify({ setting: props.setting, value: props.value(value) }),
                    }),
                  props.success,
                  { successPath: `/s3/buckets/${props.bucket}`, inlineError: true },
                );
                setBusy(false);
                if (done.ok) {
                  await invalidate(`/api/s3/buckets/${props.bucket}/settings`);
                  router.push(back);
                } else setError(done.error);
              }}
            >
              Save changes
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          {props.render(value, setValue, props.settings)}
          {problem && <StatusIndicator type="error">{problem}</StatusIndicator>}
          {phrase !== null && (
            <Container header={<Header variant="h2">Edit Block public access (bucket settings)</Header>}>
              <FormField label={<>To confirm the settings, enter <i>{phrase}</i> in the field.</>}>
                <Input value={typed} placeholder={phrase} onChange={({ detail }) => setTyped(detail.value)} />
              </FormField>
            </Container>
          )}
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
