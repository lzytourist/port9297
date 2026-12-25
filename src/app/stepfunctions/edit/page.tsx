"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Tiles from "@cloudscape-design/components/tiles";
import Toggle from "@cloudscape-design/components/toggle";
import { LogGroupSelect } from "@/components/apigw";
import CodeEditor from "@/components/CodeEditor";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { q, refreshSfn, RoleSelect, sfnCrumbs } from "@/components/sfn";
import { api } from "@/lib/api";
import {
  configError,
  defaultMachine,
  definitionError,
  machineFormFrom,
  machineHref,
  newLogGroupName,
  statesOf,
  taskPermissions,
  TEMPLATES,
  type Diagnostic,
  type LogLevel,
  type MachineForm,
  type StateMachineDetails,
} from "@/lib/sfn";

export default function EditPage() {
  return (
    <Suspense>
      <Editor />
    </Suspense>
  );
}

function Editor() {
  const params = useSearchParams();
  const arn = params.get("arn");
  const template = params.get("template");
  const { data: machine, error } = useApi<StateMachineDetails>(arn ? `/api/stepfunctions/state-machine${q(arn)}` : null);
  const { data: functions } = useApi<{ functions: { arn: string }[] }>(arn ? null : "/api/lambda/functions");
  if (error) return <Alert type="error" header="Couldn't load the state machine">{error.message}</Alert>;
  if (arn && !machine) return <StatusIndicator type="loading">Loading state machine</StatusIndicator>;
  if (!arn && !functions) return <StatusIndicator type="loading">Loading</StatusIndicator>;
  const t = TEMPLATES.find((x) => x.id === template) ?? TEMPLATES[0];
  const initial = machine ? machineFormFrom(machine) : { ...defaultMachine(JSON.stringify(t.definition(functions?.functions[0]?.arn), null, 2)) };
  return <EditorForm key={machine?.revisionId ?? arn ?? template ?? "new"} initial={initial} machine={machine} />;
}

const LOG_LEVELS: { value: LogLevel; label: string; description: string }[] = [
  { value: "OFF", label: "OFF", description: "No logs" },
  { value: "ALL", label: "ALL", description: "Every event" },
  { value: "ERROR", label: "ERROR", description: "Errors only" },
  { value: "FATAL", label: "FATAL", description: "Execution failures only" },
];

function EditorForm({ initial, machine }: { initial: MachineForm; machine?: StateMachineDetails }) {
  const router = useRouter();
  const run = useAction();
  const editing = !!machine;
  useBreadcrumbs(editing ? sfnCrumbs({ text: machine.name, href: machineHref(machine.arn) }, { text: "Edit", href: "#" }) : sfnCrumbs({ text: "Create state machine", href: "/stepfunctions/create" }));
  // A new state machine gets a random default name, as in the console.
  const [f, setF] = useState<MachineForm>(() => (initial.name ? initial : { ...initial, name: `MyStateMachine-${Math.random().toString(36).slice(2, 10)}` }));
  const [mode, setMode] = useState<"code" | "config">("code");
  const [diagnostics, setDiagnostics] = useState<Diagnostic[] | null>(null);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const localProblem = definitionError(f.definition);

  // The service's own checks, run a moment after typing stops.
  useEffect(() => {
    if (localProblem) return;
    const timer = setTimeout(() => {
      api<{ diagnostics: Diagnostic[] }>("/api/stepfunctions/validate", { method: "POST", body: JSON.stringify({ definition: f.definition, type: f.type }) })
        .then((r) => setDiagnostics(r.diagnostics))
        .catch(() => setDiagnostics(null));
    }, 600);
    return () => clearTimeout(timer);
  }, [f.definition, f.type, localProblem]);

  const errors = localProblem ? [{ severity: "ERROR", code: "", message: localProblem }] : (diagnostics ?? []).filter((d) => d.severity === "ERROR");
  const warnings = localProblem ? [] : (diagnostics ?? []).filter((d) => d.severity !== "ERROR");
  const problem = errors.length ? "Fix the errors in the definition first." : configError(f, editing);
  const states = statesOf(f.definition);
  const permissions = taskPermissions(f.definition, "us-east-1", "000000000000");

  const submit = async () => {
    setTouched(true);
    if (problem) {
      if (!errors.length) setMode("config");
      return;
    }
    setBusy(true);
    const done = editing
      ? await run(() => api(`/api/stepfunctions/state-machine${q(machine.arn)}`, { method: "PUT", body: JSON.stringify({ form: f }) }), `Successfully updated state machine ${machine.name}.`, { inlineError: true, successPath: "/stepfunctions/state-machine" })
      : await run(
          () => api<{ arn: string }>("/api/stepfunctions/state-machines", { method: "POST", body: JSON.stringify({ form: f }) }),
          f.roleMode === "new" ? `Successfully created state machine ${f.name} and its execution role.` : `Successfully created state machine ${f.name}.`,
          { inlineError: true, successPath: "/stepfunctions/state-machine" },
        );
    setBusy(false);
    if (!done.ok) {
      setFailure(done.error);
      return;
    }
    await refreshSfn();
    router.push(machineHref(editing ? machine.arn : (done.value as { arn: string }).arn));
  };

  return (
    <Form
      header={
        <Header
          variant="h1"
          description={editing ? "Edit the definition in Code, and the role, logging and tracing in Config." : "Write the definition in Code, then name the state machine and choose its role in Config."}
        >
          {editing ? machine.name : f.name || "New state machine"}
        </Header>
      }
      errorText={touched ? problem : undefined}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push(editing ? machineHref(machine.arn) : "/stepfunctions/state-machines")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            {editing ? "Save" : "Create"}
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <SegmentedControl
          label="Mode"
          selectedId={mode}
          onChange={({ detail }) => setMode(detail.selectedId as "code" | "config")}
          options={[
            { id: "code", text: "Code" },
            { id: "config", text: "Config" },
          ]}
        />
        {mode === "code" ? (
          <ColumnLayout columns={2}>
            <Container header={<Header variant="h2" description="Amazon States Language, in JSON.">Definition</Header>}>
              <CodeEditor ariaLabel="Definition" value={f.definition} onChange={(definition) => setF({ ...f, definition })} rows={32} />
            </Container>
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Checks</Header>}>
                {errors.length || warnings.length ? (
                  <SpaceBetween size="xs">
                    {[...errors, ...warnings].map((d, i) => (
                      <StatusIndicator key={i} type={d.severity === "ERROR" ? "error" : "warning"}>
                        {d.message}
                        {d.location ? ` (${d.location})` : ""}
                      </StatusIndicator>
                    ))}
                  </SpaceBetween>
                ) : diagnostics ? (
                  <StatusIndicator type="success">The definition is valid.</StatusIndicator>
                ) : (
                  <StatusIndicator type="loading">Checking</StatusIndicator>
                )}
              </Container>
              <Container header={<Header variant="h2" counter={`(${states.length})`}>States</Header>}>
                {states.length ? (
                  <SpaceBetween size="xs">
                    {states.map((s, i) => (
                      <Box key={`${s.name}-${i}`} padding={{ left: s.depth ? "l" : "n" }}>
                        <b>{s.name}</b> <Box variant="span" color="text-body-secondary">{s.type}</Box>
                        {s.resource && <Box variant="small" display="block">{s.resource}</Box>}
                        {s.next.length > 0 && <Box variant="small" display="block" color="text-body-secondary">Next: {s.next.join(", ")}</Box>}
                      </Box>
                    ))}
                  </SpaceBetween>
                ) : (
                  <Box color="text-body-secondary">No states</Box>
                )}
              </Container>
            </SpaceBetween>
          </ColumnLayout>
        ) : (
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">State machine configuration</Header>}>
              <SpaceBetween size="l">
                <FormField label="State machine name" description={editing ? "The name can't be changed." : undefined} constraintText="Up to 80 characters, without whitespace or special characters.">
                  <Input value={f.name} disabled={editing} onChange={({ detail }) => setF({ ...f, name: detail.value })} />
                </FormField>
                <FormField label="State machine type" description={editing ? "The type can't be changed." : "The type can't be changed after creation."}>
                  <Tiles
                    value={f.type}
                    onChange={({ detail }) => {
                      const type = detail.value as MachineForm["type"];
                      // Express workflows keep no history, so the console turns logging on for them.
                      setF({ ...f, type, logLevel: type === "EXPRESS" && f.logLevel === "OFF" ? "ALL" : f.logLevel });
                    }}
                    items={[
                      { value: "STANDARD", label: "Standard", description: "Long-running, exactly-once workflows, with execution history for 90 days.", disabled: editing },
                      { value: "EXPRESS", label: "Express", description: "Short, high-volume, at-least-once workflows of up to 5 minutes. History is in CloudWatch Logs only.", disabled: editing },
                    ]}
                  />
                </FormField>
              </SpaceBetween>
            </Container>
            <Container header={<Header variant="h2" description="The role Step Functions assumes to call the services in your definition.">Permissions</Header>}>
              <SpaceBetween size="l">
                <RadioGroup
                  value={f.roleMode}
                  onChange={({ detail }) => setF({ ...f, roleMode: detail.value as MachineForm["roleMode"] })}
                  items={[
                    { value: "new", label: "Create new role", description: "A role with permissions for the services in the definition." },
                    { value: "existing", label: "Choose an existing role" },
                  ]}
                />
                {f.roleMode === "new" ? (
                  <Box color="text-body-secondary">
                    {permissions.length || f.logLevel !== "OFF" || f.tracing ? (
                      <>
                        The new role gets:{" "}
                        {[...permissions.map((p) => `${p.statement.Action.join(", ")} on ${p.statement.Resource.join(", ")}`), ...(f.logLevel !== "OFF" ? ["CloudWatch Logs delivery"] : []), ...(f.tracing ? ["X-Ray tracing"] : [])].join("; ")}.
                      </>
                    ) : (
                      "The definition calls no other services, so the new role gets no policies."
                    )}
                  </Box>
                ) : (
                  <FormField label="Execution role">
                    <RoleSelect value={f.roleArn} onChange={(roleArn) => setF({ ...f, roleArn })} />
                  </FormField>
                )}
              </SpaceBetween>
            </Container>
            <Container header={<Header variant="h2" description="Send execution history to CloudWatch Logs.">Logging</Header>}>
              <SpaceBetween size="l">
                <FormField label="Log level">
                  <Select
                    ariaLabel="Log level"
                    selectedOption={LOG_LEVELS.find((l) => l.value === f.logLevel)!}
                    options={LOG_LEVELS}
                    onChange={({ detail }) => setF({ ...f, logLevel: detail.selectedOption.value as LogLevel })}
                  />
                </FormField>
                {f.logLevel !== "OFF" && (
                  <>
                    <Checkbox checked={f.includeExecutionData} onChange={({ detail }) => setF({ ...f, includeExecutionData: detail.checked })} description="Logs each state's input and output too.">
                      Include execution data
                    </Checkbox>
                    <FormField label="Log destination">
                      <SpaceBetween size="s">
                        <RadioGroup
                          value={f.logGroupMode}
                          onChange={({ detail }) => setF({ ...f, logGroupMode: detail.value as MachineForm["logGroupMode"] })}
                          items={[
                            { value: "new", label: "Create new log group", description: newLogGroupName(f.name) },
                            { value: "existing", label: "Select an existing log group" },
                          ]}
                        />
                        {f.logGroupMode === "existing" && <LogGroupSelect value={f.logGroupArn} onChange={(logGroupArn) => setF({ ...f, logGroupArn })} />}
                      </SpaceBetween>
                    </FormField>
                    {f.roleMode === "existing" && <Alert type="info">The execution role needs CloudWatch Logs delivery permissions, or saving fails.</Alert>}
                  </>
                )}
              </SpaceBetween>
            </Container>
            <ExpandableSection variant="container" headerText="Additional configuration">
              <SpaceBetween size="l">
                <Toggle checked={f.tracing} onChange={({ detail }) => setF({ ...f, tracing: detail.checked })}>
                  Enable X-Ray tracing
                </Toggle>
                <Toggle checked={f.publish} onChange={({ detail }) => setF({ ...f, publish: detail.checked })} description="A version is a read-only snapshot you can point aliases at.">
                  {editing ? "Publish a version when saving" : "Publish version on creation"}
                </Toggle>
                {f.publish && (
                  <FormField label="Version description - optional">
                    <Input value={f.versionDescription} onChange={({ detail }) => setF({ ...f, versionDescription: detail.value })} />
                  </FormField>
                )}
                {!editing && (
                  <FormField label="Tags - optional">
                    <S3TagsEditor tags={f.tags} onChange={(tags) => setF({ ...f, tags })} max={50} />
                  </FormField>
                )}
              </SpaceBetween>
            </ExpandableSection>
          </SpaceBetween>
        )}
        <ActionErrorAlert error={failure} />
      </SpaceBetween>
    </Form>
  );
}
