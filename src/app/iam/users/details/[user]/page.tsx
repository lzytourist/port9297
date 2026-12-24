"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import Header from "@cloudscape-design/components/header";
import Modal from "@cloudscape-design/components/modal";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import CodeBlock from "@/components/CodeBlock";
import ConfirmModal from "@/components/ConfirmModal";
import { AttachedPolicies, NotEnforcedNotice } from "@/components/iam";
import { invalidate, useApi, useInstance } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";

interface User {
  name: string;
  arn: string;
  createdAt?: string;
  policies: { name: string; arn: string }[];
  accessKeys: { id: string; status?: string; createdAt?: string }[];
  groups: string[];
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      <div>{children}</div>
    </div>
  );
}

export default function UserPage() {
  const { user } = useParams<{ user: string }>();
  const router = useRouter();
  const run = useAction();
  useBreadcrumbs([
    { text: "IAM", href: "/iam" },
    { text: "Users", href: "/iam/users" },
    { text: user, href: `/iam/users/details/${user}` },
  ]);
  const { data, error, isLoading, mutate } = useApi<User>(`/api/iam/users/${user}`);
  const [deleting, setDeleting] = useState(false);

  if (isLoading) return <StatusIndicator type="loading">Loading user</StatusIndicator>;
  if (error || !data) return <StatusIndicator type="error">{error?.message ?? "User not found."}</StatusIndicator>;

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <Button onClick={() => setDeleting(true)}>Delete</Button>
          </SpaceBetween>
        }
      >
        {user}
      </Header>
      <Container header={<Header variant="h2">Summary</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="ARN">
            <CopyToClipboard variant="inline" textToCopy={data.arn} copySuccessText="ARN copied" copyErrorText="Couldn't copy" />
          </Field>
          <Field label="Created">{formatDate(data.createdAt)}</Field>
          <Field label="Groups">{data.groups.length ? data.groups.join(", ") : "-"}</Field>
        </ColumnLayout>
      </Container>
      <Tabs
        tabs={[
          {
            id: "permissions",
            label: "Permissions",
            content: (
              <SpaceBetween size="l">
                <NotEnforcedNotice />
                <AttachedPolicies kind="user" name={user} policies={data.policies} onChanged={() => mutate()} />
              </SpaceBetween>
            ),
          },
          {
            id: "credentials",
            label: "Security credentials",
            content: <AccessKeys user={user} keys={data.accessKeys} onChanged={() => mutate()} />,
          },
        ]}
      />
      <ConfirmModal
        visible={deleting}
        title="Delete user"
        confirmLabel="Delete"
        confirmPhrase={user}
        warning="The user's access keys, attached policies and group memberships are removed too."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const done = await run(() => api(`/api/iam/users/${user}`, { method: "DELETE" }), `Deleted user "${user}".`, {
            successPath: "/iam/users",
          });
          setDeleting(false);
          if (done.ok) {
            await invalidate("/api/iam/users");
            router.push("/iam/users");
          }
        }}
      />
    </SpaceBetween>
  );
}

function AccessKeys({ user, keys, onChanged }: { user: string; keys: User["accessKeys"]; onChanged: () => void }) {
  const run = useAction();
  const { port } = useInstance();
  const [selected, setSelected] = useState<User["accessKeys"]>([]);
  const [created, setCreated] = useState<{ id: string; secret: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);

  return (
    <>
      <Table
        items={keys}
        trackBy="id"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={`(${keys.length})`}
            description="Use access keys to call the API from the CLI and SDKs. A user can have at most two."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={selected.length === 0} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button
                  variant="primary"
                  loading={busy}
                  disabled={keys.length >= 2}
                  onClick={async () => {
                    setBusy(true);
                    const done = await run(
                      () => api<{ id: string; secret: string }>(`/api/iam/users/${user}/access-keys`, { method: "POST" }),
                      "Created an access key.",
                    );
                    setBusy(false);
                    if (done.ok) {
                      setCreated(done.value);
                      onChanged();
                    }
                  }}
                >
                  Create access key
                </Button>
              </SpaceBetween>
            }
          >
            Access keys
          </Header>
        }
        columnDefinitions={[
          { id: "id", header: "Access key ID", cell: (k) => k.id },
          {
            id: "status",
            header: "Status",
            cell: (k) =>
              k.status === "Active" ? <StatusIndicator>Active</StatusIndicator> : <StatusIndicator type="stopped">{k.status}</StatusIndicator>,
          },
          { id: "created", header: "Created", cell: (k) => formatDate(k.createdAt) },
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            No access keys.
          </Box>
        }
      />
      <Modal
        visible={!!created}
        header="Retrieve access key"
        onDismiss={() => setCreated(null)}
        footer={
          <Box float="right">
            <Button variant="primary" onClick={() => setCreated(null)}>
              Done
            </Button>
          </Box>
        }
      >
        {created && (
          <SpaceBetween size="m">
            <Alert type="warning">
              This is the only time the secret access key can be viewed. Copy it now; you can&apos;t see it again.
            </Alert>
            <ColumnLayout columns={2} variant="text-grid">
              <Field label="Access key">
                <CopyToClipboard variant="inline" textToCopy={created.id} copySuccessText="Copied" copyErrorText="Couldn't copy" />
              </Field>
              <Field label="Secret access key">
                <CopyToClipboard variant="inline" textToCopy={created.secret} copySuccessText="Copied" copyErrorText="Couldn't copy" />
              </Field>
            </ColumnLayout>
            <Box variant="p">To call this emulator as {user} from the AWS CLI:</Box>
            <CodeBlock
              label="CLI commands"
              code={[
                `export AWS_ACCESS_KEY_ID=${created.id}`,
                `export AWS_SECRET_ACCESS_KEY=${created.secret}`,
                `aws sts get-caller-identity --region us-east-1 \\`,
                `  --endpoint-url https://127.0.0.1:${port} --ca-bundle ~/.aws/emulator/${port}/ca.pem`,
              ].join("\n")}
            />
          </SpaceBetween>
        )}
      </Modal>
      <ConfirmModal
        visible={deleting && selected.length > 0}
        title="Delete access key"
        confirmLabel="Delete"
        confirmPhrase={selected[0]?.id}
        warning="Programs using this key will stop working."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const id = selected[0].id;
          const done = await run(
            () => api(`/api/iam/users/${user}/access-keys/${id}`, { method: "DELETE" }),
            `Deleted access key ${id}.`,
          );
          setDeleting(false);
          if (done.ok) setSelected([]);
          onChanged();
        }}
      />
    </>
  );
}
