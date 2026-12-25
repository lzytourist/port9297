"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import AttributeEditor from "@cloudscape-design/components/attribute-editor";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Textarea from "@cloudscape-design/components/textarea";
import Toggle from "@cloudscape-design/components/toggle";
import { apiPath, AuthorizerFields, CorsFields, IntegrationFields, InvokeUrl, LogGroupSelect, MethodSelect, refreshApis } from "@/components/apigw";
import CodeEditor from "@/components/CodeEditor";
import ConfirmModal from "@/components/ConfirmModal";
import { useApi, useInstance } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import {
  authorizerError,
  authorizerFormFrom,
  corsError,
  corsFormFrom,
  defaultAuthorizer,
  defaultIntegration,
  defaultStage,
  DEFAULT_ROUTE,
  definitionError,
  integrationError,
  integrationFormFrom,
  integrationLabel,
  routePathError,
  splitRouteKey,
  stageError,
  stageFormFrom,
  type ApiDetails,
  type AuthorizerDetails,
  type AuthorizerForm,
  type CorsForm,
  type DeploymentDetails,
  type IntegrationDetails,
  type IntegrationForm,
  type RouteDetails,
  type StageDetails,
  type StageForm,
} from "@/lib/apigw";
import { formatDate } from "@/lib/format";

const useRoutes = (id: string) => useApi<{ routes: RouteDetails[] }>(apiPath(id, "/routes"));
const useIntegrations = (id: string) => useApi<{ integrations: IntegrationDetails[] }>(apiPath(id, "/integrations"));
const useAuthorizers = (id: string) => useApi<{ authorizers: AuthorizerDetails[] }>(apiPath(id, "/authorizers"));

// ---------- Routes ----------

export function RoutesTab({ id }: { id: string }) {
  const run = useAction();
  const routes = useRoutes(id);
  const integrations = useIntegrations(id);
  const authorizers = useAuthorizers(id);
  const [selected, setSelected] = useState<RouteDetails[]>([]);
  const [modal, setModal] = useState<"create" | "edit" | "integration" | "authorizer" | "delete" | null>(null);
  const [route, setRoute] = useState({ method: "GET", path: "/" });
  const [integrationId, setIntegrationId] = useState("");
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [newIntegration, setNewIntegration] = useState<IntegrationForm>(defaultIntegration);
  const [authorizerId, setAuthorizerId] = useState("");
  const current = selected[0] ? routes.data?.routes.find((r) => r.id === selected[0].id) : undefined;
  const integrationOf = (r: RouteDetails) => integrations.data?.integrations.find((i) => i.id === r.integrationId);
  const authorizerOf = (r: RouteDetails) => authorizers.data?.authorizers.find((a) => a.id === r.authorizerId);
  const patch = (body: object, message: string) => (x: ReturnType<typeof useAction>) =>
    x(() => api(apiPath(id, "/routes", `&route=${current!.id}`), { method: "PATCH", body: JSON.stringify(body) }), message, { inlineError: true }).then(async (r) => {
      if (r.ok) {
        setModal(null);
        await refreshApis();
      }
      return r;
    });
  return (
    <>
      <Table
        selectionType="single"
        trackBy="id"
        selectedItems={current ? [current] : []}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        loading={routes.isLoading}
        items={routes.data?.routes ?? []}
        wrapLines
        header={
          <Header
            counter={routes.data ? `(${routes.data.routes.length})` : undefined}
            description="A request goes to the route that matches its method and path most exactly; the $default route catches the rest."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={!current} onClick={() => setModal("delete")}>
                  Delete
                </Button>
                <Button
                  disabled={!current}
                  onClick={() => {
                    setAuthorizerId(current!.authorizerId ?? "");
                    setModal("authorizer");
                  }}
                >
                  Attach authorization
                </Button>
                <Button
                  disabled={!current}
                  onClick={() => {
                    setIntegrationId(current!.integrationId ?? "");
                    setMode(integrations.data?.integrations.length ? "existing" : "new");
                    setNewIntegration(defaultIntegration());
                    setModal("integration");
                  }}
                >
                  Attach integration
                </Button>
                <Button
                  disabled={!current}
                  onClick={() => {
                    setRoute(splitRouteKey(current!.key));
                    setModal("edit");
                  }}
                >
                  Edit
                </Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    setRoute({ method: "GET", path: "/" });
                    setModal("create");
                  }}
                >
                  Create
                </Button>
              </SpaceBetween>
            }
          >
            Routes
          </Header>
        }
        empty={<Box textAlign="center">No routes. Requests to this API get 404 Not Found.</Box>}
        columnDefinitions={[
          { id: "route", header: "Route", cell: (r) => <Box variant="code">{r.key}</Box> },
          { id: "integration", header: "Integration", cell: (r) => (integrationOf(r) ? integrationLabel(integrationOf(r)!) : <StatusIndicator type="warning">No integration</StatusIndicator>) },
          { id: "auth", header: "Authorization", cell: (r) => (r.authorizationType === "NONE" ? "None" : `${r.authorizationType === "JWT" ? "JWT" : "Lambda"}: ${authorizerOf(r)?.name ?? r.authorizerId}`) },
        ]}
      />
      {(modal === "create" || modal === "edit") && (
        <FormModal
          title={modal === "create" ? "Create a route" : `Edit route ${current?.key}`}
          submitLabel={modal === "create" ? "Create" : "Save"}
          problem={routePathError(route.path)}
          onDismiss={() => setModal(null)}
          onSubmit={(x) =>
            modal === "create"
              ? x(() => api(apiPath(id, "/routes"), { method: "POST", body: JSON.stringify(route) }), `Created route ${route.path === DEFAULT_ROUTE ? DEFAULT_ROUTE : `${route.method} ${route.path}`}.`, { inlineError: true }).then(async (r) => {
                  if (r.ok) {
                    setModal(null);
                    await refreshApis();
                  }
                  return r;
                })
              : patch(route, "The route was saved.")(x)
          }
        >
          <SpaceBetween size="l">
            <ColumnLayout columns={2}>
              <FormField label="Method">
                <MethodSelect value={route.method} onChange={(method) => setRoute({ ...route, method })} />
              </FormField>
              <FormField label="Path" description="Such as /pets, /pets/{id}, /{proxy+} or $default.">
                <Input value={route.path} onChange={({ detail }) => setRoute({ ...route, path: detail.value })} />
              </FormField>
            </ColumnLayout>
            {route.path === DEFAULT_ROUTE && <Box color="text-body-secondary">The $default route catches every request that no other route matches, whatever its method.</Box>}
          </SpaceBetween>
        </FormModal>
      )}
      {modal === "integration" && current && (
        <FormModal
          title={`Attach an integration to ${current.key}`}
          submitLabel="Attach integration"
          size="large"
          problem={mode === "existing" ? null : integrationError(newIntegration)}
          onDismiss={() => setModal(null)}
          onSubmit={async (x) => {
            if (mode === "existing") return patch({ integrationId }, integrationId ? "The integration was attached." : "The integration was detached.")(x);
            const made = await x(() => api<{ id: string }>(apiPath(id, "/integrations"), { method: "POST", body: JSON.stringify({ form: newIntegration }) }), "The integration was created.", { inlineError: true });
            if (!made.ok) return made;
            return patch({ integrationId: made.value.id }, "The integration was created and attached.")(x);
          }}
        >
          <SpaceBetween size="l">
            <RadioGroup
              value={mode}
              onChange={({ detail }) => setMode(detail.value as "existing" | "new")}
              items={[
                { value: "existing", label: "Choose an existing integration", disabled: !integrations.data?.integrations.length },
                { value: "new", label: "Create and attach an integration" },
              ]}
            />
            {mode === "existing" ? (
              <FormField label="Integration">
                <Select
                  ariaLabel="Integration"
                  selectedOption={integrationId ? { value: integrationId, label: integrationLabel(integrations.data?.integrations.find((i) => i.id === integrationId) ?? { kind: "other", uri: integrationId }) } : { value: "", label: "None (detach)" }}
                  options={[{ value: "", label: "None (detach)" }, ...(integrations.data?.integrations ?? []).map((i) => ({ value: i.id, label: integrationLabel(i), description: i.id }))]}
                  onChange={({ detail }) => setIntegrationId(detail.selectedOption.value!)}
                />
              </FormField>
            ) : (
              <IntegrationFields f={newIntegration} set={setNewIntegration} />
            )}
          </SpaceBetween>
        </FormModal>
      )}
      {modal === "authorizer" && current && (
        <FormModal
          title={`Attach authorization to ${current.key}`}
          submitLabel="Attach authorizer"
          onDismiss={() => setModal(null)}
          onSubmit={patch(
            { authorizerId, authorizerType: authorizers.data?.authorizers.find((a) => a.id === authorizerId)?.type },
            authorizerId ? "The authorizer was attached." : "The authorizer was detached.",
          )}
        >
          <FormField label="Authorizer" description="Create authorizers on the Authorization tab.">
            <Select
              ariaLabel="Authorizer"
              selectedOption={
                authorizerId ? { value: authorizerId, label: authorizers.data?.authorizers.find((a) => a.id === authorizerId)?.name ?? authorizerId } : { value: "", label: "None" }
              }
              options={[{ value: "", label: "None" }, ...(authorizers.data?.authorizers ?? []).map((a) => ({ value: a.id, label: a.name, description: a.type === "JWT" ? "JWT" : "Lambda" }))]}
              onChange={({ detail }) => setAuthorizerId(detail.selectedOption.value!)}
            />
          </FormField>
        </FormModal>
      )}
      {modal === "delete" && current && (
        <ConfirmModal
          visible
          title={`Delete route ${current.key}?`}
          confirmLabel="Delete"
          onDismiss={() => setModal(null)}
          onConfirm={async () => {
            const r = await run(() => api(apiPath(id, "/routes", `&route=${current.id}`), { method: "DELETE" }), `Deleted route ${current.key}.`);
            setModal(null);
            if (r.ok) {
              setSelected([]);
              await refreshApis();
            }
          }}
        >
          Requests that matched this route go to another route, or get 404 Not Found.
        </ConfirmModal>
      )}
    </>
  );
}

// ---------- Integrations ----------

export function IntegrationsTab({ id }: { id: string }) {
  const run = useAction();
  const integrations = useIntegrations(id);
  const routes = useRoutes(id);
  const [selected, setSelected] = useState<IntegrationDetails[]>([]);
  const [modal, setModal] = useState<"create" | "edit" | "delete" | null>(null);
  const [form, setForm] = useState<IntegrationForm>(defaultIntegration);
  const current = selected[0] ? integrations.data?.integrations.find((i) => i.id === selected[0].id) : undefined;
  const usedBy = (i: IntegrationDetails) => (routes.data?.routes ?? []).filter((r) => r.integrationId === i.id).map((r) => r.key);
  return (
    <>
      <Table
        selectionType="single"
        trackBy="id"
        selectedItems={current ? [current] : []}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        loading={integrations.isLoading}
        items={integrations.data?.integrations ?? []}
        wrapLines
        header={
          <Header
            counter={integrations.data ? `(${integrations.data.integrations.length})` : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={!current} onClick={() => setModal("delete")}>
                  Delete
                </Button>
                <Button
                  disabled={!current || current.kind === "other"}
                  onClick={() => {
                    setForm(integrationFormFrom(current!));
                    setModal("edit");
                  }}
                >
                  Edit
                </Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    setForm(defaultIntegration());
                    setModal("create");
                  }}
                >
                  Create
                </Button>
              </SpaceBetween>
            }
          >
            Integrations
          </Header>
        }
        empty={<Box textAlign="center">No integrations</Box>}
        columnDefinitions={[
          { id: "id", header: "ID", cell: (i) => i.id },
          { id: "target", header: "Target", cell: (i) => integrationLabel(i) },
          { id: "type", header: "Type", cell: (i) => i.type },
          { id: "version", header: "Payload format version", cell: (i) => (i.kind === "lambda" ? i.payloadVersion : "-") },
          { id: "timeout", header: "Timeout", cell: (i) => `${i.timeoutMs} ms` },
          { id: "routes", header: "Routes", cell: (i) => usedBy(i).join(", ") || "-" },
        ]}
      />
      {(modal === "create" || modal === "edit") && (
        <FormModal
          title={modal === "create" ? "Create an integration" : `Edit integration ${current?.id}`}
          submitLabel={modal === "create" ? "Create" : "Save"}
          size="large"
          problem={integrationError(form)}
          onDismiss={() => setModal(null)}
          onSubmit={(x) =>
            x(
              () => (modal === "create" ? api(apiPath(id, "/integrations"), { method: "POST", body: JSON.stringify({ form }) }) : api(apiPath(id, "/integrations", `&integration=${current!.id}`), { method: "PATCH", body: JSON.stringify({ form }) })),
              modal === "create" ? "The integration was created. Attach it to a route on the Routes tab." : "The integration was saved.",
              { inlineError: true },
            ).then(async (r) => {
              if (r.ok) {
                setModal(null);
                await refreshApis();
              }
              return r;
            })
          }
        >
          <IntegrationFields f={form} set={setForm} editing={modal === "edit"} />
        </FormModal>
      )}
      {modal === "delete" && current && (
        <ConfirmModal
          visible
          title="Delete integration?"
          confirmLabel="Delete"
          onDismiss={() => setModal(null)}
          onConfirm={async () => {
            const r = await run(() => api(apiPath(id, "/integrations", `&integration=${current.id}`), { method: "DELETE" }), `Deleted integration ${current.id}.`);
            setModal(null);
            if (r.ok) {
              setSelected([]);
              await refreshApis();
            }
          }}
        >
          {usedBy(current).length ? `Routes use this integration: ${usedBy(current).join(", ")}. Detach it from them first.` : `Delete ${integrationLabel(current)}?`}
        </ConfirmModal>
      )}
    </>
  );
}

// ---------- Authorization ----------

export function AuthorizationTab({ id }: { id: string }) {
  const run = useAction();
  const authorizers = useAuthorizers(id);
  const routes = useRoutes(id);
  const [selected, setSelected] = useState<AuthorizerDetails[]>([]);
  const [modal, setModal] = useState<"create" | "edit" | "delete" | null>(null);
  const [form, setForm] = useState<AuthorizerForm>(defaultAuthorizer);
  const current = selected[0] ? authorizers.data?.authorizers.find((a) => a.id === selected[0].id) : undefined;
  const usedBy = (a: AuthorizerDetails) => (routes.data?.routes ?? []).filter((r) => r.authorizerId === a.id).map((r) => r.key);
  return (
    <>
      <Table
        selectionType="single"
        trackBy="id"
        selectedItems={current ? [current] : []}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        loading={authorizers.isLoading}
        items={authorizers.data?.authorizers ?? []}
        wrapLines
        header={
          <Header
            counter={authorizers.data ? `(${authorizers.data.authorizers.length})` : undefined}
            description="Authorizers check requests before they reach a route's integration. Attach them to routes on the Routes tab."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={!current} onClick={() => setModal("delete")}>
                  Delete
                </Button>
                <Button
                  disabled={!current}
                  onClick={() => {
                    setForm(authorizerFormFrom(current!));
                    setModal("edit");
                  }}
                >
                  Edit
                </Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    setForm(defaultAuthorizer());
                    setModal("create");
                  }}
                >
                  Create
                </Button>
              </SpaceBetween>
            }
          >
            Manage authorizers
          </Header>
        }
        empty={<Box textAlign="center">No authorizers</Box>}
        columnDefinitions={[
          { id: "name", header: "Name", cell: (a) => a.name },
          { id: "type", header: "Type", cell: (a) => (a.type === "JWT" ? "JWT" : "Lambda") },
          { id: "source", header: "Identity source", cell: (a) => a.identitySource.join(", ") || "-" },
          { id: "detail", header: "Issuer or function", cell: (a) => (a.type === "JWT" ? a.issuer : a.functionArn?.split(":").pop()) },
          { id: "routes", header: "Routes", cell: (a) => usedBy(a).join(", ") || "-" },
        ]}
      />
      {(modal === "create" || modal === "edit") && (
        <FormModal
          title={modal === "create" ? "Create authorizer" : `Edit authorizer ${current?.name}`}
          submitLabel={modal === "create" ? "Create" : "Save"}
          size="large"
          problem={authorizerError(form)}
          onDismiss={() => setModal(null)}
          onSubmit={(x) =>
            x(
              () => (modal === "create" ? api(apiPath(id, "/authorizers"), { method: "POST", body: JSON.stringify({ form }) }) : api(apiPath(id, "/authorizers", `&authorizer=${current!.id}`), { method: "PATCH", body: JSON.stringify({ form }) })),
              modal === "create" ? `Authorizer ${form.name} was created.` : `Authorizer ${form.name} was saved.`,
              { inlineError: true },
            ).then(async (r) => {
              if (r.ok) {
                setModal(null);
                await refreshApis();
              }
              return r;
            })
          }
        >
          <AuthorizerFields f={form} set={setForm} editing={modal === "edit"} />
        </FormModal>
      )}
      {modal === "delete" && current && (
        <ConfirmModal
          visible
          title={`Delete authorizer ${current.name}?`}
          confirmLabel="Delete"
          onDismiss={() => setModal(null)}
          onConfirm={async () => {
            const r = await run(() => api(apiPath(id, "/authorizers", `&authorizer=${current.id}`), { method: "DELETE" }), `Deleted authorizer ${current.name}.`);
            setModal(null);
            if (r.ok) {
              setSelected([]);
              await refreshApis();
            }
          }}
        >
          {usedBy(current).length ? `Routes use this authorizer: ${usedBy(current).join(", ")}. Detach it from them first.` : "The authorizer is deleted."}
        </ConfirmModal>
      )}
    </>
  );
}

// ---------- CORS ----------

export function CorsTab({ a }: { a: ApiDetails }) {
  const run = useAction();
  const [editing, setEditing] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [form, setForm] = useState<CorsForm>(() => corsFormFrom(a.cors));
  const c = a.cors;
  const list = (v?: string[]) => (v?.length ? v.join(", ") : "-");
  return (
    <>
      <Container
        header={
          <Header
            variant="h2"
            description="Lets web pages on other origins call the API. API Gateway answers preflight OPTIONS requests for you."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={!c} onClick={() => setClearing(true)}>
                  Clear
                </Button>
                <Button
                  onClick={() => {
                    setForm(corsFormFrom(c));
                    setEditing(true);
                  }}
                >
                  Configure
                </Button>
              </SpaceBetween>
            }
          >
            Cross-Origin Resource Sharing (CORS)
          </Header>
        }
      >
        {c ? (
          <ColumnLayout columns={3} variant="text-grid">
            <Field label="Access-Control-Allow-Origin">{list(c.allowOrigins)}</Field>
            <Field label="Access-Control-Allow-Headers">{list(c.allowHeaders)}</Field>
            <Field label="Access-Control-Allow-Methods">{list(c.allowMethods)}</Field>
            <Field label="Access-Control-Expose-Headers">{list(c.exposeHeaders)}</Field>
            <Field label="Access-Control-Max-Age">{c.maxAge ?? "-"}</Field>
            <Field label="Access-Control-Allow-Credentials">{c.allowCredentials ? "YES" : "NO"}</Field>
          </ColumnLayout>
        ) : (
          <Box color="text-body-secondary">No CORS configuration. Your integrations&apos; own CORS headers are passed through.</Box>
        )}
      </Container>
      {editing && (
        <FormModal
          title="Configure CORS"
          submitLabel="Save"
          size="large"
          problem={corsError(form)}
          onDismiss={() => setEditing(false)}
          onSubmit={(x) =>
            x(() => api(apiPath(a.id, "/cors"), { method: "PUT", body: JSON.stringify({ cors: form }) }), "The CORS configuration was saved.", { inlineError: true }).then(async (r) => {
              if (r.ok) {
                setEditing(false);
                await refreshApis();
              }
              return r;
            })
          }
        >
          <CorsFields f={form} set={setForm} />
        </FormModal>
      )}
      {clearing && (
        <ConfirmModal
          visible
          title="Clear CORS configuration?"
          confirmLabel="Clear"
          onDismiss={() => setClearing(false)}
          onConfirm={async () => {
            const r = await run(() => api(apiPath(a.id, "/cors"), { method: "DELETE" }), "The CORS configuration was cleared.");
            setClearing(false);
            if (r.ok) await refreshApis();
          }}
        >
          Browsers on other origins can no longer call the API, unless your integrations send CORS headers.
        </ConfirmModal>
      )}
    </>
  );
}

// ---------- Stages ----------

function StageFields({ f, set, creating }: { f: StageForm; set: (f: StageForm) => void; creating: boolean }) {
  return (
    <SpaceBetween size="l">
      {creating && (
        <FormField label="Name" description="Such as dev or prod. The $default stage is served from the API's base URL.">
          <Input value={f.name} onChange={({ detail }) => set({ ...f, name: detail.value })} />
        </FormField>
      )}
      <FormField label="Description - optional">
        <Input value={f.description} onChange={({ detail }) => set({ ...f, description: detail.value })} />
      </FormField>
      <Toggle checked={f.autoDeploy} onChange={({ detail }) => set({ ...f, autoDeploy: detail.checked })} description="Every change to the API is deployed to this stage right away.">
        Enable automatic deployment
      </Toggle>
      <FormField label="Stage variables" description="Name and value pairs your integrations can read, as ${stageVariables.name}.">
        <AttributeEditor
          items={f.variables}
          addButtonText="Add stage variable"
          removeButtonText="Remove"
          empty="No stage variables"
          onAddButtonClick={() => set({ ...f, variables: [...f.variables, { key: "", value: "" }] })}
          onRemoveButtonClick={({ detail }) => set({ ...f, variables: f.variables.filter((_, i) => i !== detail.itemIndex) })}
          definition={[
            { label: "Name", control: (v, i) => <Input value={v.key} onChange={({ detail }) => set({ ...f, variables: f.variables.map((x, j) => (j === i ? { ...x, key: detail.value } : x)) })} /> },
            { label: "Value", control: (v, i) => <Input value={v.value} onChange={({ detail }) => set({ ...f, variables: f.variables.map((x, j) => (j === i ? { ...x, value: detail.value } : x)) })} /> },
          ]}
        />
      </FormField>
      <FormField label="Default route throttling - optional" description="Limits for every route in the stage. Leave empty for the account's limits.">
        <ColumnLayout columns={2}>
          <FormField label="Burst limit">
            <Input type="number" value={f.burstLimit} onChange={({ detail }) => set({ ...f, burstLimit: detail.value })} />
          </FormField>
          <FormField label="Rate limit" description="Requests per second.">
            <Input type="number" value={f.rateLimit} onChange={({ detail }) => set({ ...f, rateLimit: detail.value })} />
          </FormField>
        </ColumnLayout>
      </FormField>
      <Toggle checked={f.logging} onChange={({ detail }) => set({ ...f, logging: detail.checked })}>
        Access logging
      </Toggle>
      {f.logging && (
        <SpaceBetween size="l">
          <FormField label="Log destination" description="A CloudWatch Logs log group.">
            <LogGroupSelect value={f.logArn} onChange={(logArn) => set({ ...f, logArn })} />
          </FormField>
          <FormField label="Log format" description="Use $context variables. The format must include $context.requestId.">
            <Textarea value={f.logFormat} rows={4} onChange={({ detail }) => set({ ...f, logFormat: detail.value })} />
          </FormField>
        </SpaceBetween>
      )}
    </SpaceBetween>
  );
}

export function StagesTab({ id }: { id: string }) {
  const run = useAction();
  const stages = useApi<{ stages: StageDetails[] }>(apiPath(id, "/stages"));
  const deployments = useApi<{ deployments: DeploymentDetails[] }>(apiPath(id, "/deployments"));
  const [selected, setSelected] = useState<string | null>(null);
  const [modal, setModal] = useState<"create" | "edit" | "deploy" | "delete" | null>(null);
  const [form, setForm] = useState<StageForm>(defaultStage);
  const [description, setDescription] = useState("");
  const list = stages.data?.stages ?? [];
  const current = list.find((s) => s.name === selected) ?? list[0];
  return (
    <SpaceBetween size="l">
      <Table
        selectionType="single"
        trackBy="name"
        selectedItems={current ? [current] : []}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems[0]?.name ?? null)}
        loading={stages.isLoading}
        items={list}
        header={
          <Header
            counter={stages.data ? `(${list.length})` : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={!current} onClick={() => setModal("delete")}>
                  Delete
                </Button>
                <Button
                  disabled={!current || current.autoDeploy}
                  onClick={() => {
                    setDescription("");
                    setModal("deploy");
                  }}
                >
                  Deploy
                </Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    setForm({ ...defaultStage(), name: list.some((s) => s.name === "$default") ? "" : "$default", autoDeploy: !list.length });
                    setModal("create");
                  }}
                >
                  Create
                </Button>
              </SpaceBetween>
            }
          >
            Stages
          </Header>
        }
        empty={<Box textAlign="center">No stages: the API has no URL until you create one.</Box>}
        columnDefinitions={[
          { id: "name", header: "Stage name", cell: (s) => s.name },
          { id: "auto", header: "Auto-deploy", cell: (s) => (s.autoDeploy ? "Enabled" : "Disabled") },
          { id: "deployment", header: "Deployment", cell: (s) => s.deploymentId ?? <StatusIndicator type="warning">Not deployed</StatusIndicator> },
          { id: "updated", header: "Last updated", cell: (s) => formatDate(s.updatedAt) },
        ]}
      />
      {current && (
        <Container
          header={
            <Header
              variant="h2"
              actions={
                <Button
                  onClick={() => {
                    setForm(stageFormFrom(current));
                    setModal("edit");
                  }}
                >
                  Edit
                </Button>
              }
            >
              Stage details: {current.name}
            </Header>
          }
        >
          <ColumnLayout columns={3} variant="text-grid">
            <Field label="Invoke URL">{current.deploymentId ? <InvokeUrl url={current.invokeUrl} /> : "Deploy the stage to get a URL."}</Field>
            <Field label="Description">{current.description || "-"}</Field>
            <Field label="Automatic deployment">{current.autoDeploy ? "Enabled" : "Disabled"}</Field>
            <Field label="Last deployment status">{current.lastStatus || "-"}</Field>
            <Field label="Stage variables">{Object.keys(current.variables).length ? Object.entries(current.variables).map(([k, v]) => `${k}=${v}`).join(", ") : "-"}</Field>
            <Field label="Default route throttling">{current.burstLimit !== undefined || current.rateLimit !== undefined ? `Burst ${current.burstLimit ?? "-"}, rate ${current.rateLimit ?? "-"} per second` : "-"}</Field>
            <Field label="Access logging">{current.logArn ? current.logArn.split(":log-group:").pop() : "Off"}</Field>
          </ColumnLayout>
        </Container>
      )}
      <Table
        loading={deployments.isLoading}
        items={deployments.data?.deployments ?? []}
        header={<Header counter={deployments.data ? `(${deployments.data.deployments.length})` : undefined}>Deployment history</Header>}
        empty={<Box textAlign="center">No deployments</Box>}
        columnDefinitions={[
          { id: "id", header: "Deployment ID", cell: (d) => d.id },
          { id: "status", header: "Status", cell: (d) => d.status },
          { id: "auto", header: "Automatic", cell: (d) => (d.autoDeployed ? "Yes" : "No") },
          { id: "stages", header: "Active on", cell: (d) => list.filter((s) => s.deploymentId === d.id).map((s) => s.name).join(", ") || "-" },
          { id: "description", header: "Description", cell: (d) => d.description || "-" },
          { id: "created", header: "Created", cell: (d) => formatDate(d.createdAt) },
        ]}
      />
      {(modal === "create" || modal === "edit") && (
        <FormModal
          title={modal === "create" ? "Create stage" : `Edit stage ${current?.name}`}
          submitLabel={modal === "create" ? "Create" : "Save"}
          size="large"
          problem={stageError(form, modal === "create")}
          onDismiss={() => setModal(null)}
          onSubmit={(x) =>
            x(
              () =>
                modal === "create"
                  ? api(apiPath(id, "/stages"), { method: "POST", body: JSON.stringify({ form }) })
                  : api(apiPath(id, "/stages", `&stage=${encodeURIComponent(current!.name)}`), { method: "PATCH", body: JSON.stringify({ form, hadLogging: !!current!.logArn }) }),
              modal === "create" ? `Stage ${form.name} was created.` : `Stage ${current!.name} was saved.`,
              { inlineError: true },
            ).then(async (r) => {
              if (r.ok) {
                setModal(null);
                if (modal === "create") setSelected(form.name);
                await refreshApis();
              }
              return r;
            })
          }
        >
          <StageFields f={form} set={setForm} creating={modal === "create"} />
        </FormModal>
      )}
      {modal === "deploy" && current && (
        <FormModal
          title={`Deploy to stage ${current.name}`}
          submitLabel="Deploy to stage"
          problem={null}
          onDismiss={() => setModal(null)}
          onSubmit={(x) =>
            x(() => api(apiPath(id, "/deployments"), { method: "POST", body: JSON.stringify({ stage: current.name, description }) }), `Successfully deployed to stage ${current.name}.`, { inlineError: true }).then(async (r) => {
              if (r.ok) {
                setModal(null);
                await refreshApis();
              }
              return r;
            })
          }
        >
          <FormField label="Deployment description - optional">
            <Input value={description} onChange={({ detail }) => setDescription(detail.value)} />
          </FormField>
        </FormModal>
      )}
      {modal === "delete" && current && (
        <ConfirmModal
          visible
          title={`Delete stage ${current.name}?`}
          confirmLabel="Delete"
          onDismiss={() => setModal(null)}
          onConfirm={async () => {
            const r = await run(() => api(apiPath(id, "/stages", `&stage=${encodeURIComponent(current.name)}`), { method: "DELETE" }), `Deleted stage ${current.name}.`);
            setModal(null);
            if (r.ok) {
              setSelected(null);
              await refreshApis();
            }
          }}
        >
          The stage&apos;s URL stops working.
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}

// ---------- Export and reimport ----------

export function ExportTab({ id }: { id: string }) {
  const { port, region } = useInstance();
  const stages = useApi<{ stages: StageDetails[] }>(apiPath(id, "/stages"));
  const [format, setFormat] = useState<"JSON" | "YAML">("YAML");
  const [stage, setStage] = useState("");
  const [extensions, setExtensions] = useState(true);
  const [error, setError] = useState<ActionError | null>(null);
  const download = async () => {
    setError(null);
    const res = await fetch(apiPath(id, "/export", `&format=${format}&extensions=${extensions ? 1 : 0}${stage ? `&stage=${encodeURIComponent(stage)}` : ""}`), {
      headers: { "x-emulator-port": String(port), "x-emulator-region": region },
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      setError({ title: body?.error?.code ?? "Export failed", message: body?.error?.message ?? `The export failed (${res.status}).`, notImplemented: !!body?.error?.notImplemented });
      return;
    }
    const url = URL.createObjectURL(await res.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = `${id}-oas30.${format === "JSON" ? "json" : "yaml"}`;
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <Container header={<Header variant="h2" description="Download the API as an OpenAPI 3.0 definition.">Export API</Header>}>
      <SpaceBetween size="l">
        <FormField label="Specification">
          <Box>OpenAPI 3.0</Box>
        </FormField>
        <FormField label="Source" description="Export a stage's deployed API, or the latest version you're working on.">
          <Select
            ariaLabel="Source"
            selectedOption={stage ? { value: stage, label: stage } : { value: "", label: "Latest configuration" }}
            options={[{ value: "", label: "Latest configuration" }, ...(stages.data?.stages ?? []).filter((s) => s.deploymentId).map((s) => ({ value: s.name, label: s.name }))]}
            onChange={({ detail }) => setStage(detail.selectedOption.value!)}
          />
        </FormField>
        <FormField label="Output format">
          <RadioGroup
            value={format}
            onChange={({ detail }) => setFormat(detail.value as "JSON" | "YAML")}
            items={[
              { value: "YAML", label: "YAML" },
              { value: "JSON", label: "JSON" },
            ]}
          />
        </FormField>
        <Checkbox checked={extensions} onChange={({ detail }) => setExtensions(detail.checked)} description="Adds the x-amazon-apigateway extensions that hold integrations and authorizers.">
          Include API Gateway extensions
        </Checkbox>
        <Button onClick={download}>Download</Button>
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Container>
  );
}

export function ReimportTab({ id }: { id: string }) {
  const run = useAction();
  const router = useRouter();
  const [body, setBody] = useState("");
  const [failOnWarnings, setFailOnWarnings] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const problem = definitionError(body);
  return (
    <>
      <Container header={<Header variant="h2" description="Replace this API's routes, integrations and authorizers with an OpenAPI 3 definition. Stages stay.">Reimport</Header>}>
        <SpaceBetween size="l">
          <FormField label="Definition" errorText={body && problem}>
            <CodeEditor ariaLabel="Definition" value={body} onChange={setBody} rows={16} />
          </FormField>
          <Checkbox checked={failOnWarnings} onChange={({ detail }) => setFailOnWarnings(detail.checked)}>
            Fail on warnings
          </Checkbox>
          <Button disabled={!!problem} onClick={() => setConfirming(true)}>
            Reimport
          </Button>
        </SpaceBetween>
      </Container>
      {confirming && (
        <ConfirmModal
          visible
          title="Reimport API?"
          confirmLabel="Reimport"
          onDismiss={() => setConfirming(false)}
          onConfirm={async () => {
            const r = await run(() => api(apiPath(id, "/reimport"), { method: "PUT", body: JSON.stringify({ body, failOnWarnings }) }), "Successfully reimported the API.");
            setConfirming(false);
            if (r.ok) {
              await refreshApis();
              router.push(`/apigateway/api?id=${encodeURIComponent(id)}&tab=routes`);
            }
          }}
        >
          The API&apos;s routes, integrations and authorizers are replaced by the ones in the definition.
        </ConfirmModal>
      )}
    </>
  );
}
