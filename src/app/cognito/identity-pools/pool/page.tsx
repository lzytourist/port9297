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
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import Toggle from "@cloudscape-design/components/toggle";
import ConfirmModal from "@/components/ConfirmModal";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { CognitoTagsTab, cognitoCrumbs, copyable, identityPoolHref, refreshCognito } from "@/components/cognito";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import type { CredentialsResult, IdentityPoolDetails, SignInResult } from "@/lib/cognito";
import { formatDate } from "@/lib/format";

export default function IdentityPoolDetailPage() {
  return (
    <Suspense>
      <IdentityPoolDetailView />
    </Suspense>
  );
}

function IdentityPoolDetailView() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const router = useRouter();
  const run = useAction();
  const [busy, setBusy] = useState(false);
  const { data: pool, isLoading, mutate } = useApi<IdentityPoolDetails>(
    id ? `/api/cognito/identity-pool?id=${encodeURIComponent(id)}` : null,
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [result, setResult] = useState<CredentialsResult | null>(null);

  useBreadcrumbs(
    cognitoCrumbs(
      { text: "Identity pools", href: "/cognito/identity-pools" },
      { text: pool?.name || id || "Identity pool", href: identityPoolHref(id) },
    ),
  );

  if (!id) return <Alert type="warning">No identity pool specified.</Alert>;
  if (isLoading && !pool) return <Box padding="l">Loading identity pool…</Box>;
  if (!pool) return <Alert type="error">Identity pool not found.</Alert>;

  const provider = pool.providers[0];
  const userPoolId = provider?.providerName.split("/").pop() ?? "";
  const rolesReady = Boolean(pool.authenticatedRoleArn || pool.unauthenticatedRoleArn);

  const patch = async (body: Record<string, unknown>, message: string) => {
    setBusy(true);
    const res = await run(
      () => api("/api/cognito/identity-pool", { method: "PATCH", body: JSON.stringify({ id: pool.id, ...body }) }),
      message,
    );
    setBusy(false);
    if (res.ok) {
      refreshCognito();
      void mutate();
    }
  };

  const getCredentials = async (authenticated: boolean) => {
    setBusy(true);
    let idToken: string | undefined;
    if (authenticated) {
      const signIn = await run(() =>
        api<SignInResult>("/api/cognito/user-pool", {
          method: "PATCH",
          body: JSON.stringify({ id: userPoolId, kind: "test-signin", clientId: provider?.clientId, username, password }),
        }),
      );
      if (!signIn.ok || !signIn.value.idToken) {
        setBusy(false);
        return;
      }
      idToken = signIn.value.idToken;
    }
    const res = await run(
      () =>
        api<CredentialsResult>("/api/cognito/identity-pool", {
          method: "PATCH",
          body: JSON.stringify({ id: pool.id, kind: "test-credentials", userPoolId: authenticated ? userPoolId : undefined, idToken }),
        }),
      authenticated ? "Issued credentials for the signed-in user." : "Issued guest credentials.",
    );
    setBusy(false);
    if (res.ok) setResult(res.value);
  };

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description={pool.id}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
            <Button onClick={() => setConfirmDelete(true)}>Delete</Button>
          </SpaceBetween>
        }
      >
        {pool.name}
      </Header>

      {!rolesReady && (
        <Alert
          type="warning"
          header="No IAM roles assigned"
          action={
            <Button variant="primary" loading={busy} onClick={() => void patch({ kind: "roles", autoCreate: true }, "Created and assigned IAM roles.")}>
              Create and assign roles
            </Button>
          }
        >
          Credentials cannot be issued until authenticated and guest IAM roles are assigned.
        </Alert>
      )}

      <Container header={<Header variant="h2">Overview</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Identity pool ID">{copyable(pool.id, "Identity pool ID")}</Field>
          <Field label="Guest access">
            <Toggle
              checked={pool.allowUnauthenticated}
              disabled={busy}
              onChange={({ detail }) => void patch({ kind: "allow-unauthenticated", value: detail.checked }, "Updated guest access.")}
            >
              {pool.allowUnauthenticated ? "Allowed" : "Not allowed"}
            </Toggle>
          </Field>
          <Field label="Authenticated role">{pool.authenticatedRoleArn || "-"}</Field>
          <Field label="Guest role">{pool.unauthenticatedRoleArn || "-"}</Field>
        </ColumnLayout>
      </Container>

      <Tabs
        tabs={[
          {
            id: "credentials",
            label: "Get credentials",
            content: (
              <SpaceBetween size="m">
                <Container
                  header={<Header variant="h2" description="Calls GetId and GetCredentialsForIdentity. For an authenticated identity the user is signed in to the linked user pool first.">Test</Header>}
                >
                  <SpaceBetween size="m">
                    <Button loading={busy} disabled={!pool.allowUnauthenticated} onClick={() => void getCredentials(false)}>
                      Get guest credentials
                    </Button>
                    {provider ? (
                      <>
                        <ColumnLayout columns={2}>
                          <FormField label="Username">
                            <Input value={username} onChange={({ detail }) => setUsername(detail.value)} />
                          </FormField>
                          <FormField label="Password">
                            <Input type="password" value={password} onChange={({ detail }) => setPassword(detail.value)} />
                          </FormField>
                        </ColumnLayout>
                        <Button variant="primary" loading={busy} disabled={!username || !password} onClick={() => void getCredentials(true)}>
                          Sign in and get credentials
                        </Button>
                      </>
                    ) : (
                      <Alert type="info">Link a user pool provider to test authenticated identities.</Alert>
                    )}
                  </SpaceBetween>
                </Container>
                {result && (
                  <Alert type="success" header={result.authenticated ? "Authenticated identity" : "Guest identity"}>
                    <SpaceBetween size="xxs">
                      <div>Identity ID: {copyable(result.identityId, "Identity ID")}</div>
                      <div>Access key ID: {copyable(result.accessKeyId, "Access key ID")}</div>
                      <div>Expires: {result.expiration ? formatDate(result.expiration) : "-"}</div>
                    </SpaceBetween>
                  </Alert>
                )}
              </SpaceBetween>
            ),
          },
          {
            id: "providers",
            label: `Providers (${pool.providers.length})`,
            content: (
              <Table
                items={pool.providers}
                trackBy="providerName"
                header={<Header variant="h2">Identity providers</Header>}
                columnDefinitions={[
                  { id: "p", header: "Provider", cell: (p) => p.providerName },
                  { id: "c", header: "App client ID", cell: (p) => p.clientId },
                ]}
                empty="No identity providers linked."
              />
            ),
          },
          {
            id: "identities",
            label: `Identities (${pool.identities.length})`,
            content: (
              <Table
                items={pool.identities}
                trackBy="id"
                header={<Header variant="h2">Identities</Header>}
                columnDefinitions={[
                  { id: "id", header: "Identity ID", cell: (i) => i.id },
                  { id: "m", header: "Last modified", cell: (i) => (i.lastModified ? formatDate(i.lastModified) : "-") },
                ]}
                empty="No identities yet."
              />
            ),
          },
          {
            id: "tags",
            label: `Tags (${pool.tags.length})`,
            content: <CognitoTagsTab endpoint="/api/cognito/identity-pool" id={pool.id} tags={pool.tags} onSaved={() => void mutate()} />,
          },
        ]}
      />

      <ConfirmModal
        visible={confirmDelete}
        title={`Delete identity pool ${pool.name}?`}
        confirmLabel="Delete"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={async () => {
          const res = await run(
            () => api("/api/cognito/identity-pool", { method: "DELETE", body: JSON.stringify({ id: pool.id }) }),
            `Deleted identity pool ${pool.name}.`,
          );
          if (res.ok) {
            refreshCognito();
            router.push("/cognito/identity-pools");
          }
        }}
      >
        This permanently deletes identity pool <b>{pool.name}</b>.
      </ConfirmModal>
    </SpaceBetween>
  );
}
