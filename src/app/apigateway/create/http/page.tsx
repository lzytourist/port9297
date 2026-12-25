"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import AttributeEditor from "@cloudscape-design/components/attribute-editor";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import Toggle from "@cloudscape-design/components/toggle";
import Wizard from "@cloudscape-design/components/wizard";
import { apigwCrumbs, IntegrationFields, MethodSelect, refreshApis } from "@/components/apigw";
import { WIZARD_STRINGS } from "@/components/iam";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import { apiHref, createApiStepError, defaultCreateApi, defaultIntegration, integrationLabel, routeKey, suggestedRoute, type CreateApiForm, type WizardIntegration } from "@/lib/apigw";

const label = (i: WizardIntegration) => integrationLabel({ kind: i.kind, uri: i.kind === "lambda" ? i.functionArn : i.url, method: i.method });

export default function CreateHttpApiPage() {
  useBreadcrumbs(apigwCrumbs({ text: "Create API", href: "/apigateway/create" }, { text: "Create HTTP API", href: "/apigateway/create/http" }));
  const router = useRouter();
  const run = useAction();
  const [f, setF] = useState<CreateApiForm>(defaultCreateApi);
  const [step, setStep] = useState(0);
  const [touched, setTouched] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [counter, setCounter] = useState(1);
  const stepError = (i: number) => (touched.includes(i) ? (createApiStepError(f, i) ?? undefined) : undefined);
  const go = (to: number) => {
    for (let i = 0; i < to; i++) {
      if (createApiStepError(f, i)) {
        setTouched([...new Set([...touched, i])]);
        setStep(i);
        return;
      }
    }
    // Like the console, the routes step starts with a route for each integration.
    if (to >= 1 && step === 0 && !f.routes.length && f.integrations.length) setF({ ...f, routes: f.integrations.map((i) => ({ ...suggestedRoute(i), target: i.key })) });
    setStep(to);
  };
  const setIntegration = (k: number, i: WizardIntegration) => setF({ ...f, integrations: f.integrations.map((x, j) => (j === k ? i : x)) });
  const targets = f.integrations.map((i) => ({ value: i.key, label: label(i) }));
  return (
    <Wizard
      i18nStrings={{ ...WIZARD_STRINGS, submitButton: "Create" }}
      activeStepIndex={step}
      isLoadingNextStep={busy}
      onCancel={() => router.push("/apigateway")}
      onNavigate={({ detail }) => go(detail.requestedStepIndex)}
      onSubmit={async () => {
        setBusy(true);
        const done = await run(() => api<{ id: string }>("/api/apigateway/apis", { method: "POST", body: JSON.stringify({ form: f }) }), `Successfully created API ${f.name}.`, { successPath: "/apigateway/api", inlineError: true });
        setBusy(false);
        if (done.ok) {
          await refreshApis();
          router.push(apiHref(done.value.id));
        } else setError(done.error);
      }}
      steps={[
        {
          title: "Create and configure integrations",
          errorText: stepError(0),
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2" description="Integrations are the backends your API sends requests to. You can add them later.">Integrations</Header>}>
                <SpaceBetween size="l">
                  {f.integrations.map((i, k) => (
                    <Container
                      key={i.key}
                      header={
                        <Header variant="h3" actions={<Button onClick={() => setF({ ...f, integrations: f.integrations.filter((_, j) => j !== k), routes: f.routes.filter((r) => r.target !== i.key) })}>Remove</Button>}>
                          Integration {k + 1}
                        </Header>
                      }
                    >
                      <IntegrationFields f={i} set={(x) => setIntegration(k, { ...x, key: i.key })} />
                    </Container>
                  ))}
                  <Button
                    onClick={() => {
                      setF({ ...f, integrations: [...f.integrations, { ...defaultIntegration(), key: `i${counter}` }] });
                      setCounter(counter + 1);
                    }}
                  >
                    Add integration
                  </Button>
                </SpaceBetween>
              </Container>
              <Container header={<Header variant="h2">API details</Header>}>
                <SpaceBetween size="l">
                  <FormField label="API name">
                    <Input value={f.name} placeholder="my-http-api" onChange={({ detail }) => setF({ ...f, name: detail.value })} />
                  </FormField>
                  <FormField label="IP address type" description="Which IP addresses clients can use to call the API.">
                    <RadioGroup
                      value={f.ipAddressType}
                      onChange={({ detail }) => setF({ ...f, ipAddressType: detail.value as CreateApiForm["ipAddressType"] })}
                      items={[
                        { value: "ipv4", label: "IPv4" },
                        { value: "dualstack", label: "Dualstack", description: "IPv4 and IPv6." },
                      ]}
                    />
                  </FormField>
                </SpaceBetween>
              </Container>
            </SpaceBetween>
          ),
        },
        {
          title: "Configure routes",
          isOptional: true,
          errorText: stepError(1),
          content: (
            <Container header={<Header variant="h2" description="A route sends requests with a method and path to an integration. A path such as /pets/{id} has a variable; {proxy+} matches the rest of the path.">Configure routes</Header>}>
              <AttributeEditor
                items={f.routes}
                addButtonText="Add route"
                removeButtonText="Remove"
                disableAddButton={!targets.length}
                empty={targets.length ? "No routes" : "Add an integration in step 1 to route requests to it."}
                onAddButtonClick={() => setF({ ...f, routes: [...f.routes, { method: "GET", path: "/", target: targets[0].value }] })}
                onRemoveButtonClick={({ detail }) => setF({ ...f, routes: f.routes.filter((_, j) => j !== detail.itemIndex) })}
                definition={[
                  { label: "Method", control: (r, k) => <MethodSelect value={r.method} onChange={(method) => setF({ ...f, routes: f.routes.map((x, j) => (j === k ? { ...x, method } : x)) })} /> },
                  { label: "Resource path", control: (r, k) => <Input value={r.path} onChange={({ detail }) => setF({ ...f, routes: f.routes.map((x, j) => (j === k ? { ...x, path: detail.value } : x)) })} /> },
                  {
                    label: "Integration target",
                    control: (r, k) => (
                      <Select
                        selectedOption={targets.find((t) => t.value === r.target) ?? null}
                        options={targets}
                        onChange={({ detail }) => setF({ ...f, routes: f.routes.map((x, j) => (j === k ? { ...x, target: detail.selectedOption.value! } : x)) })}
                      />
                    ),
                  },
                ]}
              />
            </Container>
          ),
        },
        {
          title: "Define stages",
          isOptional: true,
          errorText: stepError(2),
          content: (
            <Container header={<Header variant="h2" description="A stage is a published copy of the API, such as dev or prod. The $default stage is served from the API's base URL.">Configure stages</Header>}>
              <AttributeEditor
                items={f.stages}
                addButtonText="Add stage"
                removeButtonText="Remove"
                empty="No stages: the API has no URL until you add one."
                onAddButtonClick={() => setF({ ...f, stages: [...f.stages, { name: "", autoDeploy: false }] })}
                onRemoveButtonClick={({ detail }) => setF({ ...f, stages: f.stages.filter((_, j) => j !== detail.itemIndex) })}
                definition={[
                  { label: "Stage name", control: (s, k) => <Input value={s.name} onChange={({ detail }) => setF({ ...f, stages: f.stages.map((x, j) => (j === k ? { ...x, name: detail.value } : x)) })} /> },
                  {
                    label: "Auto-deploy",
                    control: (s, k) => <Toggle checked={s.autoDeploy} onChange={({ detail }) => setF({ ...f, stages: f.stages.map((x, j) => (j === k ? { ...x, autoDeploy: detail.checked } : x)) })} />,
                  },
                ]}
              />
            </Container>
          ),
        },
        {
          title: "Review and create",
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2" actions={<Button onClick={() => setStep(0)}>Edit</Button>}>API name and integrations</Header>}>
                <SpaceBetween size="m">
                  <ColumnLayout columns={2} variant="text-grid">
                    <Field label="API name">{f.name}</Field>
                    <Field label="IP address type">{f.ipAddressType === "ipv4" ? "IPv4" : "Dualstack"}</Field>
                  </ColumnLayout>
                  {f.integrations.length ? f.integrations.map((i) => <Box key={i.key}>{label(i)}</Box>) : <Box color="text-body-secondary">No integrations</Box>}
                </SpaceBetween>
              </Container>
              <Table
                header={<Header actions={<Button onClick={() => setStep(1)}>Edit</Button>}>Routes</Header>}
                items={f.routes}
                empty={<Box textAlign="center">No routes</Box>}
                columnDefinitions={[
                  { id: "route", header: "Route", cell: (r) => routeKey(r.method, r.path) },
                  { id: "target", header: "Integration target", cell: (r) => targets.find((t) => t.value === r.target)?.label ?? "-" },
                ]}
              />
              <Table
                header={<Header actions={<Button onClick={() => setStep(2)}>Edit</Button>}>Stages</Header>}
                items={f.stages}
                empty={<Box textAlign="center">No stages</Box>}
                columnDefinitions={[
                  { id: "name", header: "Stage name", cell: (s) => s.name },
                  { id: "auto", header: "Auto-deploy", cell: (s) => (s.autoDeploy ? "Enabled" : "Disabled") },
                ]}
              />
              <ActionErrorAlert error={error} />
            </SpaceBetween>
          ),
        },
      ]}
    />
  );
}
