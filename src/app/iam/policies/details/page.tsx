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
import { ConsoleLink } from "@/components/iam";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";

interface Policy {
  name: string;
  arn: string;
  type: string;
  description?: string;
  defaultVersion?: string;
  createdAt?: string;
  updatedAt?: string;
  document: unknown;
  attachedTo: { type: "User" | "Role" | "Group"; name: string }[];
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      <div>{children}</div>
    </div>
  );
}

const entityHref = (e: Policy["attachedTo"][number]) =>
  e.type === "User" ? `/iam/users/details/${e.name}` : e.type === "Role" ? `/iam/roles/details/${e.name}` : null;

function PolicyDetails() {
  const arn = useSearchParams().get("arn") ?? "";
  const router = useRouter();
  const run = useAction();
  const name = arn.split("/").pop() ?? arn;
  useBreadcrumbs([
    { text: "IAM", href: "/iam" },
    { text: "Policies", href: "/iam/policies" },
    { text: name, href: `/iam/policies/details?arn=${encodeURIComponent(arn)}` },
  ]);
  const apiPath = `/api/iam/policy?arn=${encodeURIComponent(arn)}`;
  const { data, error, isLoading, mutate } = useApi<Policy>(arn ? apiPath : null);
  const [deleting, setDeleting] = useState(false);

  if (!arn) return <StatusIndicator type="error">No policy given.</StatusIndicator>;
  if (isLoading) return <StatusIndicator type="loading">Loading policy</StatusIndicator>;
  if (error || !data) return <StatusIndicator type="error">{error?.message ?? "Policy not found."}</StatusIndicator>;
  const customer = data.type === "Customer managed";

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description={data.description}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            {customer && <Button onClick={() => setDeleting(true)}>Delete</Button>}
          </SpaceBetween>
        }
      >
        {data.name}
      </Header>
      <Container header={<Header variant="h2">Policy details</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Type">{data.type}</Field>
          <Field label="ARN">
            <CopyToClipboard variant="inline" textToCopy={data.arn} copySuccessText="ARN copied" copyErrorText="Couldn't copy" />
          </Field>
          <Field label="Default version">{data.defaultVersion ?? "-"}</Field>
          <Field label="Created">{formatDate(data.createdAt)}</Field>
          <Field label="Edited">{formatDate(data.updatedAt)}</Field>
        </ColumnLayout>
      </Container>
      <Tabs
        tabs={[
          {
            id: "permissions",
            label: "Permissions",
            content: (
              <Container header={<Header variant="h2">Permissions defined in this policy</Header>}>
                <CodeBlock label="Policy document" code={JSON.stringify(data.document, null, 2)} />
              </Container>
            ),
          },
          {
            id: "entities",
            label: "Entities attached",
            content: (
              <Table
                header={<Header counter={`(${data.attachedTo.length})`}>Entities attached</Header>}
                items={data.attachedTo}
                columnDefinitions={[
                  {
                    id: "name",
                    header: "Entity name",
                    cell: (e) => {
                      const href = entityHref(e);
                      return href ? <ConsoleLink href={href}>{e.name}</ConsoleLink> : e.name;
                    },
                  },
                  { id: "type", header: "Entity type", cell: (e) => e.type },
                ]}
                empty={
                  <Box textAlign="center" color="inherit">
                    Not attached to any user, role or group.
                  </Box>
                }
              />
            ),
          },
        ]}
      />
      <ConfirmModal
        visible={deleting}
        title="Delete policy"
        confirmLabel="Delete"
        confirmPhrase={data.name}
        warning="The policy is detached from every user, role and group first."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const done = await run(() => api(apiPath, { method: "DELETE" }), `Deleted policy "${data.name}".`, {
            successPath: "/iam/policies",
          });
          setDeleting(false);
          if (done.ok) {
            await invalidate("/api/iam/policies");
            router.push("/iam/policies");
          }
        }}
      />
    </SpaceBetween>
  );
}

export default function PolicyPage() {
  return (
    <Suspense fallback={<StatusIndicator type="loading">Loading policy</StatusIndicator>}>
      <PolicyDetails />
    </Suspense>
  );
}
