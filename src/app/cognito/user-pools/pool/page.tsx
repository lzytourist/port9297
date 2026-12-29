"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Multiselect from "@cloudscape-design/components/multiselect";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import ConfirmModal from "@/components/ConfirmModal";
import { useApi, useInstance } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { CognitoTagsTab, cognitoCrumbs, copyable, refreshCognito, TokenView, userPoolHref, UserStatus } from "@/components/cognito";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import {
  AUTH_FLOWS,
  clientFormError,
  OAUTH_SCOPES,
  userFormError,
  type CognitoGroupItem,
  type CognitoUserItem,
  type SignInResult,
  type UserPoolClientItem,
  type UserPoolDetails,
} from "@/lib/cognito";
import { formatDate } from "@/lib/format";

export default function UserPoolDetailPage() {
  return (
    <Suspense>
      <UserPoolDetailView />
    </Suspense>
  );
}

type Dialog =
  | null
  | "client"
  | "user"
  | "group"
  | "resource-server"
  | "domain"
  | { password: string }
  | { addGroup: string };

function UserPoolDetailView() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const router = useRouter();
  const { port } = useInstance();
  const run = useAction();
  const [busy, setBusy] = useState(false);

  const q = encodeURIComponent(id);
  const { data: pool, isLoading, mutate } = useApi<UserPoolDetails>(id ? `/api/cognito/user-pool?id=${q}` : null);
  const { data: users = [], mutate: mutateUsers } = useApi<CognitoUserItem[]>(id ? `/api/cognito/user-pool?id=${q}&users=1` : null);
  const { data: groups = [], mutate: mutateGroups } = useApi<CognitoGroupItem[]>(id ? `/api/cognito/user-pool?id=${q}&groups=1` : null);

  const [dialog, setDialog] = useState<Dialog>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // form state
  const [clientName, setClientName] = useState("");
  const [secret, setSecret] = useState(false);
  const [flows, setFlows] = useState<string[]>(["ALLOW_USER_PASSWORD_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"]);
  const [oauth, setOauth] = useState(false);
  const [scopes, setScopes] = useState<string[]>(["openid", "email"]);
  const [callback, setCallback] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [groupName, setGroupName] = useState("");
  const [groupDesc, setGroupDesc] = useState("");
  const [rsId, setRsId] = useState("");
  const [rsName, setRsName] = useState("");
  const [rsScopes, setRsScopes] = useState("read,write");
  const [domain, setDomain] = useState("");
  const [selectedUser, setSelectedUser] = useState<CognitoUserItem[]>([]);

  // tester state
  const [testClient, setTestClient] = useState("");
  const [testUser, setTestUser] = useState("");
  const [testPass, setTestPass] = useState("");
  const [signIn, setSignIn] = useState<SignInResult | null>(null);

  useBreadcrumbs(
    cognitoCrumbs(
      { text: "User pools", href: "/cognito/user-pools" },
      { text: pool?.name || id || "User pool", href: userPoolHref(id) },
    ),
  );

  if (!id) return <Alert type="warning">No user pool specified.</Alert>;
  if (isLoading && !pool) return <Box padding="l">Loading user pool…</Box>;
  if (!pool) return <Alert type="error">User pool not found.</Alert>;

  const patch = async (body: Record<string, unknown>, message: string) => {
    setBusy(true);
    const res = await run(
      () => api("/api/cognito/user-pool", { method: "PATCH", body: JSON.stringify({ id: pool.id, ...body }) }),
      message,
    );
    setBusy(false);
    if (res.ok) {
      refreshCognito();
      void mutate();
      void mutateUsers();
      void mutateGroups();
    }
    return res;
  };

  const submitModal = async (
    runModal: Parameters<Parameters<typeof FormModal>[0]["onSubmit"]>[0],
    body: Record<string, unknown>,
    message: string,
  ) => {
    const res = await runModal(
      () => api("/api/cognito/user-pool", { method: "PATCH", body: JSON.stringify({ id: pool.id, ...body }) }),
      message,
      { inlineError: true },
    );
    if (res.ok) {
      setDialog(null);
      refreshCognito();
      void mutate();
      void mutateUsers();
      void mutateGroups();
    }
    return res;
  };

  const activeUser = selectedUser[0];
  const firstClient = pool.clients[0];

  const apigwHint = (c: UserPoolClientItem) => (
    <SpaceBetween size="xxs">
      <Box variant="small">API Gateway JWT authorizer (issuer / audience):</Box>
      {copyable(pool.issuer, "issuer")}
      {copyable(c.clientId, "audience")}
    </SpaceBetween>
  );

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description={pool.arn}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => { void mutate(); void mutateUsers(); void mutateGroups(); }} />
            <Button onClick={() => setConfirmDelete(true)}>Delete</Button>
          </SpaceBetween>
        }
      >
        {pool.name}
      </Header>

      <Container header={<Header variant="h2">Overview</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="User pool ID">{copyable(pool.id, "User pool ID")}</Field>
          <Field label="Issuer (iss)">{copyable(pool.issuer, "Issuer")}</Field>
          <Field label="JWKS URL">{copyable(pool.jwksUrl, "JWKS URL")}</Field>
          <Field label="Estimated users">{pool.estimatedUsers}</Field>
          <Field label="MFA">{pool.mfa}</Field>
          <Field label="Auto-verified attributes">{pool.autoVerifiedAttributes.join(", ") || "-"}</Field>
          <Field label="Hosted UI domain">
            {pool.domain ? (
              <SpaceBetween direction="horizontal" size="xs">
                <span>{pool.domain}</span>
                <Button variant="inline-link" onClick={() => void patch({ kind: "delete-domain", domain: pool.domain }, "Deleted domain.")}>
                  Remove
                </Button>
              </SpaceBetween>
            ) : (
              <Button variant="inline-link" onClick={() => { setDomain(""); setDialog("domain"); }}>
                Create domain
              </Button>
            )}
          </Field>
        </ColumnLayout>
      </Container>

      <Tabs
        tabs={[
          {
            id: "users",
            label: `Users (${users.length})`,
            content: (
              <Table
                items={users}
                trackBy="username"
                selectionType="single"
                selectedItems={selectedUser}
                onSelectionChange={({ detail }) => setSelectedUser(detail.selectedItems)}
                header={
                  <Header
                    variant="h2"
                    counter={`(${users.length})`}
                    actions={
                      <SpaceBetween direction="horizontal" size="xs">
                        <Button
                          disabled={!activeUser}
                          loading={busy}
                          onClick={() =>
                            activeUser &&
                            void patch(
                              { kind: "user-action", username: activeUser.username, action: activeUser.enabled ? "disable" : "enable" },
                              activeUser.enabled ? "User disabled." : "User enabled.",
                            )
                          }
                        >
                          {activeUser?.enabled === false ? "Enable" : "Disable"}
                        </Button>
                        <Button disabled={!activeUser} onClick={() => { setPassword(""); if (activeUser) setDialog({ password: activeUser.username }); }}>
                          Set password
                        </Button>
                        <Button disabled={!activeUser || groups.length === 0} onClick={() => { setGroupName(""); if (activeUser) setDialog({ addGroup: activeUser.username }); }}>
                          Add to group
                        </Button>
                        <Button
                          disabled={!activeUser}
                          loading={busy}
                          onClick={async () => {
                            if (!activeUser) return;
                            const r = await patch({ kind: "user-action", username: activeUser.username, action: "delete" }, "User deleted.");
                            if (r.ok) setSelectedUser([]);
                          }}
                        >
                          Delete
                        </Button>
                        <Button variant="primary" onClick={() => { setUsername(""); setEmail(""); setPassword(""); setDialog("user"); }}>
                          Create user
                        </Button>
                      </SpaceBetween>
                    }
                  >
                    Users
                  </Header>
                }
                columnDefinitions={[
                  { id: "username", header: "Username", cell: (u) => u.username },
                  { id: "email", header: "Email", cell: (u) => u.email || "-" },
                  { id: "status", header: "Status", cell: (u) => <UserStatus status={u.status} enabled={u.enabled} /> },
                  {
                    id: "groups",
                    header: "Groups",
                    cell: (u) => (
                      <SpaceBetween direction="horizontal" size="xxs">
                        {u.groups.length
                          ? u.groups.map((g) => (
                              <Button
                                key={g}
                                variant="inline-link"
                                onClick={() => void patch({ kind: "user-action", username: u.username, action: "remove-group", group: g }, `Removed ${u.username} from ${g}.`)}
                              >
                                {g} ✕
                              </Button>
                            ))
                          : "-"}
                      </SpaceBetween>
                    ),
                  },
                  { id: "created", header: "Created", cell: (u) => (u.createdAt ? formatDate(u.createdAt) : "-") },
                ]}
                empty="No users."
              />
            ),
          },
          {
            id: "groups",
            label: `Groups (${groups.length})`,
            content: (
              <Table
                items={groups}
                trackBy="name"
                header={
                  <Header
                    variant="h2"
                    counter={`(${groups.length})`}
                    actions={
                      <Button variant="primary" onClick={() => { setGroupName(""); setGroupDesc(""); setDialog("group"); }}>
                        Create group
                      </Button>
                    }
                  >
                    Groups
                  </Header>
                }
                columnDefinitions={[
                  { id: "name", header: "Group name", cell: (g) => g.name },
                  { id: "desc", header: "Description", cell: (g) => g.description || "-" },
                  { id: "prec", header: "Precedence", cell: (g) => g.precedence ?? "-" },
                  {
                    id: "del",
                    header: "Action",
                    cell: (g) => (
                      <Button variant="inline-link" onClick={() => void patch({ kind: "delete-group", name: g.name }, `Deleted group ${g.name}.`)}>
                        Delete
                      </Button>
                    ),
                  },
                ]}
                empty="No groups."
              />
            ),
          },
          {
            id: "clients",
            label: `App clients (${pool.clients.length})`,
            content: (
              <Table
                items={pool.clients}
                trackBy="clientId"
                header={
                  <Header
                    variant="h2"
                    counter={`(${pool.clients.length})`}
                    description="Use the issuer and client ID as an API Gateway JWT authorizer (issuer and audience)."
                    actions={
                      <Button variant="primary" onClick={() => { setClientName(""); setDialog("client"); }}>
                        Create app client
                      </Button>
                    }
                  >
                    App clients
                  </Header>
                }
                columnDefinitions={[
                  { id: "name", header: "Name", cell: (c) => c.clientName },
                  { id: "id", header: "Client ID", cell: (c) => copyable(c.clientId, "Client ID") },
                  { id: "flows", header: "Auth flows", cell: (c) => c.authFlows.join(", ") || "-" },
                  { id: "scopes", header: "OAuth scopes", cell: (c) => c.oauthScopes.join(", ") || "-" },
                  { id: "jwt", header: "JWT authorizer values", cell: apigwHint },
                  {
                    id: "del",
                    header: "Action",
                    cell: (c) => (
                      <Button variant="inline-link" onClick={() => void patch({ kind: "delete-client", clientId: c.clientId }, "Deleted app client.")}>
                        Delete
                      </Button>
                    ),
                  },
                ]}
                empty="No app clients."
              />
            ),
          },
          {
            id: "rs",
            label: `Resource servers (${pool.resourceServers.length})`,
            content: (
              <Table
                items={pool.resourceServers}
                trackBy="identifier"
                header={
                  <Header
                    variant="h2"
                    counter={`(${pool.resourceServers.length})`}
                    actions={
                      <Button variant="primary" onClick={() => { setRsId(""); setRsName(""); setDialog("resource-server"); }}>
                        Create resource server
                      </Button>
                    }
                  >
                    Resource servers
                  </Header>
                }
                columnDefinitions={[
                  { id: "id", header: "Identifier", cell: (r) => r.identifier },
                  { id: "name", header: "Name", cell: (r) => r.name },
                  { id: "scopes", header: "Scopes", cell: (r) => r.scopes.map((s) => s.name).join(", ") || "-" },
                  {
                    id: "del",
                    header: "Action",
                    cell: (r) => (
                      <Button variant="inline-link" onClick={() => void patch({ kind: "delete-resource-server", identifier: r.identifier }, "Deleted resource server.")}>
                        Delete
                      </Button>
                    ),
                  },
                ]}
                empty="No resource servers."
              />
            ),
          },
          {
            id: "tester",
            label: "Sign-in tester",
            content: (
              <SpaceBetween size="m">
                <Container
                  header={
                    <Header variant="h2" description="Runs InitiateAuth (USER_PASSWORD_AUTH) and decodes the JWTs aws-emulator returns. The client needs ALLOW_USER_PASSWORD_AUTH.">
                      Test sign-in
                    </Header>
                  }
                >
                  <SpaceBetween size="m">
                    <ColumnLayout columns={3}>
                      <FormField label="App client">
                        <Select
                          selectedOption={
                            (testClient || firstClient?.clientId)
                              ? { label: pool.clients.find((c) => c.clientId === (testClient || firstClient?.clientId))?.clientName ?? "", value: testClient || firstClient?.clientId }
                              : null
                          }
                          onChange={({ detail }) => setTestClient(detail.selectedOption.value ?? "")}
                          options={pool.clients.map((c) => ({ label: c.clientName, value: c.clientId, description: c.clientId }))}
                          placeholder="Select an app client"
                        />
                      </FormField>
                      <FormField label="Username">
                        <Input value={testUser} onChange={({ detail }) => setTestUser(detail.value)} />
                      </FormField>
                      <FormField label="Password">
                        <Input type="password" value={testPass} onChange={({ detail }) => setTestPass(detail.value)} />
                      </FormField>
                    </ColumnLayout>
                    <Button
                      variant="primary"
                      loading={busy}
                      disabled={!(testClient || firstClient)}
                      onClick={async () => {
                        setBusy(true);
                        const res = await run(
                          () =>
                            api<SignInResult>("/api/cognito/user-pool", {
                              method: "PATCH",
                              body: JSON.stringify({
                                id: pool.id,
                                kind: "test-signin",
                                clientId: testClient || firstClient?.clientId,
                                username: testUser,
                                password: testPass,
                              }),
                            }),
                          "Signed in.",
                        );
                        setBusy(false);
                        if (res.ok) setSignIn(res.value);
                      }}
                    >
                      Sign in
                    </Button>
                  </SpaceBetween>
                </Container>
                {signIn?.challenge && <Alert type="warning">Challenge returned: {signIn.challenge}. Set a permanent password for this user first.</Alert>}
                {signIn?.idToken && <TokenView title="ID token" token={signIn.idToken} claims={signIn.idClaims} />}
                {signIn?.accessToken && <TokenView title="Access token" token={signIn.accessToken} claims={signIn.accessClaims} />}
              </SpaceBetween>
            ),
          },
          {
            id: "tags",
            label: `Tags (${pool.tags.length})`,
            content: <CognitoTagsTab endpoint="/api/cognito/user-pool" id={pool.id} tags={pool.tags} onSaved={() => void mutate()} />,
          },
        ]}
      />

      {dialog === "client" && (
        <FormModal
          title="Create app client"
          submitLabel="Create"
          size="large"
          problem={clientFormError({ name: clientName })}
          onDismiss={() => setDialog(null)}
          onSubmit={(rm) =>
            submitModal(
              rm,
              {
                kind: "create-client",
                name: clientName,
                generateSecret: secret,
                authFlows: flows,
                oauthFlows: oauth ? ["code", "implicit"] : [],
                oauthScopes: scopes,
                callbackUrls: callback ? [callback] : [],
              },
              `Created app client ${clientName.trim()}.`,
            )
          }
        >
          <SpaceBetween size="m">
            <FormField label="App client name">
              <Input value={clientName} onChange={({ detail }) => setClientName(detail.value)} />
            </FormField>
            <Checkbox checked={secret} onChange={({ detail }) => setSecret(detail.checked)}>
              Generate a client secret
            </Checkbox>
            <FormField label="Authentication flows">
              <Multiselect
                selectedOptions={flows.map((f) => ({ label: f, value: f }))}
                onChange={({ detail }) => setFlows(detail.selectedOptions.map((o) => o.value ?? ""))}
                options={AUTH_FLOWS.map((f) => ({ label: f, value: f }))}
              />
            </FormField>
            <Checkbox checked={oauth} onChange={({ detail }) => setOauth(detail.checked)}>
              Enable OAuth 2.0 (authorization code and implicit)
            </Checkbox>
            {oauth && (
              <>
                <FormField label="OAuth scopes">
                  <Multiselect
                    selectedOptions={scopes.map((s) => ({ label: s, value: s }))}
                    onChange={({ detail }) => setScopes(detail.selectedOptions.map((o) => o.value ?? ""))}
                    options={OAUTH_SCOPES.map((s) => ({ label: s, value: s }))}
                  />
                </FormField>
                <FormField label="Callback URL">
                  <Input value={callback} onChange={({ detail }) => setCallback(detail.value)} placeholder={`http://127.0.0.1:3000/callback`} />
                </FormField>
              </>
            )}
          </SpaceBetween>
        </FormModal>
      )}

      {dialog === "user" && (
        <FormModal
          title="Create user"
          submitLabel="Create"
          problem={userFormError({ username, password: password || undefined })}
          onDismiss={() => setDialog(null)}
          onSubmit={(rm) => submitModal(rm, { kind: "create-user", username, email, password }, `Created user ${username.trim()}.`)}
        >
          <SpaceBetween size="m">
            <FormField label="Username">
              <Input value={username} onChange={({ detail }) => setUsername(detail.value)} />
            </FormField>
            <FormField label="Email - optional">
              <Input value={email} onChange={({ detail }) => setEmail(detail.value)} />
            </FormField>
            <FormField label="Permanent password - optional" description="Leave blank to require a password change on first sign-in.">
              <Input type="password" value={password} onChange={({ detail }) => setPassword(detail.value)} />
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}

      {dialog && typeof dialog === "object" && "password" in dialog && (
        <FormModal
          title={`Set password for ${dialog.password}`}
          submitLabel="Set password"
          problem={userFormError({ username: dialog.password, password })}
          onDismiss={() => setDialog(null)}
          onSubmit={(rm) =>
            submitModal(rm, { kind: "user-action", action: "set-password", username: (dialog as { password: string }).password, password }, "Password set.")
          }
        >
          <FormField label="New permanent password">
            <Input type="password" value={password} onChange={({ detail }) => setPassword(detail.value)} />
          </FormField>
        </FormModal>
      )}

      {dialog && typeof dialog === "object" && "addGroup" in dialog && (
        <FormModal
          title={`Add ${dialog.addGroup} to a group`}
          submitLabel="Add"
          problem={groupName ? null : "Select a group."}
          onDismiss={() => setDialog(null)}
          onSubmit={(rm) =>
            submitModal(rm, { kind: "user-action", action: "add-group", username: (dialog as { addGroup: string }).addGroup, group: groupName }, `Added to ${groupName}.`)
          }
        >
          <FormField label="Group">
            <Select
              selectedOption={groupName ? { label: groupName, value: groupName } : null}
              onChange={({ detail }) => setGroupName(detail.selectedOption.value ?? "")}
              options={groups.map((g) => ({ label: g.name, value: g.name }))}
              placeholder="Select a group"
            />
          </FormField>
        </FormModal>
      )}

      {dialog === "group" && (
        <FormModal
          title="Create group"
          submitLabel="Create"
          problem={groupName.trim() ? null : "Enter a group name."}
          onDismiss={() => setDialog(null)}
          onSubmit={(rm) => submitModal(rm, { kind: "create-group", name: groupName, description: groupDesc }, `Created group ${groupName.trim()}.`)}
        >
          <SpaceBetween size="m">
            <FormField label="Group name">
              <Input value={groupName} onChange={({ detail }) => setGroupName(detail.value)} />
            </FormField>
            <FormField label="Description - optional">
              <Input value={groupDesc} onChange={({ detail }) => setGroupDesc(detail.value)} />
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}

      {dialog === "resource-server" && (
        <FormModal
          title="Create resource server"
          submitLabel="Create"
          problem={rsId.trim() && rsName.trim() ? null : "Enter an identifier and a name."}
          onDismiss={() => setDialog(null)}
          onSubmit={(rm) =>
            submitModal(
              rm,
              {
                kind: "create-resource-server",
                identifier: rsId,
                name: rsName,
                scopes: rsScopes.split(",").map((s) => ({ name: s.trim(), description: s.trim() })).filter((s) => s.name),
              },
              `Created resource server ${rsName.trim()}.`,
            )
          }
        >
          <SpaceBetween size="m">
            <FormField label="Identifier" description="For example https://api.example.com">
              <Input value={rsId} onChange={({ detail }) => setRsId(detail.value)} />
            </FormField>
            <FormField label="Name">
              <Input value={rsName} onChange={({ detail }) => setRsName(detail.value)} />
            </FormField>
            <FormField label="Scopes (comma-separated)">
              <Input value={rsScopes} onChange={({ detail }) => setRsScopes(detail.value)} />
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}

      {dialog === "domain" && (
        <FormModal
          title="Create hosted UI domain"
          submitLabel="Create"
          problem={domain.trim() ? null : "Enter a domain prefix."}
          onDismiss={() => setDialog(null)}
          onSubmit={(rm) => submitModal(rm, { kind: "create-domain", domain }, `Created domain ${domain.trim()}.`)}
        >
          <FormField label="Domain prefix">
            <Input value={domain} onChange={({ detail }) => setDomain(detail.value)} placeholder="my-app-auth" />
          </FormField>
        </FormModal>
      )}

      <ConfirmModal
        visible={confirmDelete}
        title={`Delete user pool ${pool.name}?`}
        confirmLabel="Delete"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={async () => {
          const res = await run(
            () => api("/api/cognito/user-pool", { method: "DELETE", body: JSON.stringify({ id: pool.id }) }),
            `Deleted user pool ${pool.name}.`,
          );
          if (res.ok) {
            refreshCognito();
            router.push("/cognito/user-pools");
          }
        }}
      >
        This permanently deletes the user pool, its users, groups and app clients. (Emulator port {port}.)
      </ConfirmModal>
    </SpaceBetween>
  );
}
