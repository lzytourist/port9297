"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Tabs from "@cloudscape-design/components/tabs";
import CodeBlock from "@/components/CodeBlock";
import ConfirmModal from "@/components/ConfirmModal";
import { AttachedPolicies, NotEnforcedNotice } from "@/components/iam";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";

interface Role {
  name: string;
  arn: string;
  path?: string;
  description?: string;
  createdAt?: string;
  maxSessionDuration?: number;
  trustPolicy: unknown;
  trustedServices: string[];
  policies: { name: string; arn: string }[];
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      <div>{children}</div>
    </div>
  );
}

export default function RolePage() {
  const { role } = useParams<{ role: string }>();
  const router = useRouter();
  const run = useAction();
  useBreadcrumbs([
    { text: "IAM", href: "/iam" },
    { text: "Roles", href: "/iam/roles" },
    { text: role, href: `/iam/roles/details/${role}` },
  ]);
  const { data, error, isLoading, mutate } = useApi<Role>(`/api/iam/roles/${role}`);
  const [deleting, setDeleting] = useState(false);

  if (isLoading) return <StatusIndicator type="loading">Loading role</StatusIndicator>;
  if (error || !data) return <StatusIndicator type="error">{error?.message ?? "Role not found."}</StatusIndicator>;

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description={data.description}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <Button onClick={() => setDeleting(true)}>Delete</Button>
          </SpaceBetween>
        }
      >
        {role}
      </Header>
      <Container header={<Header variant="h2">Summary</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="ARN">
            <CopyToClipboard variant="inline" textToCopy={data.arn} copySuccessText="ARN copied" copyErrorText="Couldn't copy" />
          </Field>
          <Field label="Created">{formatDate(data.createdAt)}</Field>
          <Field label="Maximum session duration">
            {data.maxSessionDuration ? `${data.maxSessionDuration / 3600} hour${data.maxSessionDuration === 3600 ? "" : "s"}` : "-"}
          </Field>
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
                <AttachedPolicies kind="role" name={role} policies={data.policies} onChanged={() => mutate()} />
              </SpaceBetween>
            ),
          },
          {
            id: "trust",
            label: "Trust relationships",
            content: (
              <Container
                header={
                  <Header variant="h2" description="The entities that can assume this role.">
                    Trusted entities
                  </Header>
                }
              >
                <CodeBlock label="Trust policy" code={JSON.stringify(data.trustPolicy, null, 2)} />
              </Container>
            ),
          },
        ]}
      />
      <ConfirmModal
        visible={deleting}
        title="Delete role"
        confirmLabel="Delete"
        confirmPhrase={role}
        warning="Attached policies are detached first. Services using this role will lose its permissions."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const done = await run(() => api(`/api/iam/roles/${role}`, { method: "DELETE" }), `Deleted role "${role}".`, {
            successPath: "/iam/roles",
          });
          setDeleting(false);
          if (done.ok) {
            await invalidate("/api/iam/roles");
            router.push("/iam/roles");
          }
        }}
      />
    </SpaceBetween>
  );
}
