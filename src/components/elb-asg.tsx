"use client";

import { useState } from "react";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Textarea from "@cloudscape-design/components/textarea";
import CodeBlock from "@/components/CodeBlock";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { tagsError, type InstanceSummary } from "@/lib/ec2";
import {
  asgLifecycleIndicator,
  lbStateIndicator,
  listenerActionError,
  listenerRuleError,
  targetHealthIndicator,
  type AlbTestResult,
  type LbType,
  type ListenerActionConfig,
  type ListenerRuleCondition,
  type ListenerRuleSummary,
  type ListenerSummary,
  type RuleConditionField,
  type TagPair,
  type TargetGroupSummary,
  type TargetType,
  type TgProtocol,
} from "@/lib/elb-asg";

// ---------- Navigation & cache helpers ----------

export const lbHref = (arn: string, tab?: string) => `/ec2/load-balancers/load-balancer?arn=${encodeURIComponent(arn)}${tab ? `&tab=${tab}` : ""}`;
export const lbRulesHref = (lbArn: string, listenerArn: string) =>
  `/ec2/load-balancers/rules?lbArn=${encodeURIComponent(lbArn)}&listenerArn=${encodeURIComponent(listenerArn)}`;
export const tgHref = (arn: string, tab?: string) => `/ec2/target-groups/target-group?arn=${encodeURIComponent(arn)}${tab ? `&tab=${tab}` : ""}`;
export const ltHref = (id: string, tab?: string) => `/ec2/launch-templates/template?id=${encodeURIComponent(id)}${tab ? `&tab=${tab}` : ""}`;
export const asgHref = (name: string, tab?: string) => `/ec2/auto-scaling/group?name=${encodeURIComponent(name)}${tab ? `&tab=${tab}` : ""}`;
export const vpcHref = (id: string) => `/vpc/vpcs/vpc?id=${encodeURIComponent(id)}`;
export const subnetHref = (id: string) => `/vpc/subnets/subnet?id=${encodeURIComponent(id)}`;
export const alarmHref = (name: string) => `/cloudwatch/alarms/alarm?name=${encodeURIComponent(name)}`;

export async function refreshElbAsg() {
  await Promise.all([
    invalidate("/api/ec2/dashboard"),
    invalidate("/api/ec2/load-balancers"),
    invalidate("/api/ec2/load-balancer"),
    invalidate("/api/ec2/listeners"),
    invalidate("/api/ec2/target-groups"),
    invalidate("/api/ec2/target-group"),
    invalidate("/api/ec2/launch-templates"),
    invalidate("/api/ec2/launch-template"),
    invalidate("/api/ec2/auto-scaling"),
    invalidate("/api/ec2/auto-scaling/group"),
    invalidate("/api/ec2/instances"),
    invalidate("/api/overview"),
  ]);
}

export const copyable = (v?: string | number) =>
  v !== undefined && v !== "" ? (
    <CopyToClipboard variant="inline" textToCopy={String(v)} copySuccessText="Copied" copyErrorText="Couldn't copy" />
  ) : (
    "-"
  );

// ---------- Status Indicators ----------

export function LbStateIndicator({ state }: { state: string }) {
  const s = lbStateIndicator(state);
  return <StatusIndicator type={s.type}>{s.label}</StatusIndicator>;
}

export function TargetHealthIndicator({ state }: { state: string }) {
  const s = targetHealthIndicator(state);
  return <StatusIndicator type={s.type}>{s.label}</StatusIndicator>;
}

export function AsgLifecycleIndicator({ state }: { state: string }) {
  const s = asgLifecycleIndicator(state);
  return <StatusIndicator type={s.type}>{s.label}</StatusIndicator>;
}

// ---------- Action Editor (shared by Listener & Rule Modals) ----------

export function ActionFields(props: {
  lbType: LbType;
  action: ListenerActionConfig;
  targetGroups: TargetGroupSummary[];
  onChange: (next: ListenerActionConfig) => void;
}) {
  const { lbType, action, targetGroups, onChange } = props;
  const tgOptions = targetGroups.map((g) => ({
    value: g.arn,
    label: g.name,
    description: `${g.targetType}${g.protocol ? ` · ${g.protocol}:${g.port}` : ""}`,
  }));

  return (
    <SpaceBetween size="m">
      {lbType === "application" && (
        <FormField label="Action type">
          <RadioGroup
            value={action.type}
            onChange={({ detail }) => {
              const t = detail.value;
              if (t === "fixed-response") {
                onChange({ type: "fixed-response", statusCode: "200", contentType: "application/json", messageBody: '{"ok":true}' });
              } else if (t === "redirect") {
                onChange({
                  type: "redirect",
                  protocol: "HTTPS",
                  port: "443",
                  host: "#{host}",
                  path: "/#{path}",
                  query: "#{query}",
                  statusCode: "HTTP_301",
                });
              } else {
                onChange({ type: "forward", targetGroupArn: targetGroups[0]?.arn ?? "" });
              }
            }}
            items={[
              { value: "forward", label: "Forward to target group" },
              { value: "fixed-response", label: "Return fixed response" },
              { value: "redirect", label: "Redirect to URL" },
            ]}
          />
        </FormField>
      )}

      {action.type === "forward" && (
        <FormField label="Target group">
          <Select
            selectedOption={tgOptions.find((o) => o.value === action.targetGroupArn) ?? null}
            options={tgOptions}
            placeholder="Select a target group"
            empty="No target groups available — create one first"
            onChange={({ detail }) => onChange({ type: "forward", targetGroupArn: detail.selectedOption.value ?? "" })}
          />
        </FormField>
      )}

      {action.type === "fixed-response" && (
        <SpaceBetween size="s">
          <ColumnLayout columns={2}>
            <FormField label="Response code">
              <Input
                value={action.statusCode}
                placeholder="200"
                onChange={({ detail }) => onChange({ ...action, statusCode: detail.value })}
              />
            </FormField>
            <FormField label="Content-Type">
              <Select
                selectedOption={{ value: action.contentType, label: action.contentType }}
                options={[
                  { value: "application/json", label: "application/json" },
                  { value: "text/plain", label: "text/plain" },
                  { value: "text/html", label: "text/html" },
                ]}
                onChange={({ detail }) => onChange({ ...action, contentType: detail.selectedOption.value ?? "text/plain" })}
              />
            </FormField>
          </ColumnLayout>
          <FormField label="Response body">
            <Textarea
              rows={4}
              value={action.messageBody}
              onChange={({ detail }) => onChange({ ...action, messageBody: detail.value })}
            />
          </FormField>
        </SpaceBetween>
      )}

      {action.type === "redirect" && (
        <SpaceBetween size="s">
          <ColumnLayout columns={3}>
            <FormField label="Protocol">
              <Select
                selectedOption={{ value: action.protocol, label: action.protocol }}
                options={[
                  { value: "HTTPS", label: "HTTPS" },
                  { value: "HTTP", label: "HTTP" },
                ]}
                onChange={({ detail }) => onChange({ ...action, protocol: detail.selectedOption.value ?? "HTTPS" })}
              />
            </FormField>
            <FormField label="Port">
              <Input value={action.port} onChange={({ detail }) => onChange({ ...action, port: detail.value })} />
            </FormField>
            <FormField label="Status code">
              <Select
                selectedOption={{ value: action.statusCode, label: action.statusCode === "HTTP_302" ? "302 Found" : "301 Permanently moved" }}
                options={[
                  { value: "HTTP_301", label: "301 Permanently moved" },
                  { value: "HTTP_302", label: "302 Found" },
                ]}
                onChange={({ detail }) =>
                  onChange({ ...action, statusCode: detail.selectedOption.value === "HTTP_302" ? "HTTP_302" : "HTTP_301" })
                }
              />
            </FormField>
          </ColumnLayout>
          <ColumnLayout columns={2}>
            <FormField label="Host">
              <Input value={action.host} onChange={({ detail }) => onChange({ ...action, host: detail.value })} />
            </FormField>
            <FormField label="Path">
              <Input value={action.path} onChange={({ detail }) => onChange({ ...action, path: detail.value })} />
            </FormField>
          </ColumnLayout>
        </SpaceBetween>
      )}
    </SpaceBetween>
  );
}

// ---------- Listener Modal ----------

export function ListenerModal(props: {
  loadBalancerArn: string;
  lbType: LbType;
  targetGroups: TargetGroupSummary[];
  existing?: ListenerSummary;
  onDismiss: () => void;
  onDone: () => void;
}) {
  const protocols: TgProtocol[] = props.lbType === "network" ? ["TCP", "UDP", "TCP_UDP", "TLS"] : ["HTTP", "HTTPS"];
  const [protocol, setProtocol] = useState<TgProtocol>((props.existing?.protocol as TgProtocol) || protocols[0]);
  const [port, setPort] = useState(props.existing?.port ?? (props.lbType === "network" ? 8080 : 80));
  const [action, setAction] = useState<ListenerActionConfig>(
    props.existing?.defaultAction ?? { type: "forward", targetGroupArn: props.targetGroups[0]?.arn ?? "" },
  );

  const portErr = !Number.isInteger(port) || port < 1 || port > 65535 ? "Port must be between 1 and 65535." : null;
  const problem = portErr || listenerActionError(action);

  return (
    <FormModal
      title={props.existing ? `Edit listener (${props.existing.protocol}:${props.existing.port})` : "Add listener"}
      submitLabel={props.existing ? "Save changes" : "Add listener"}
      problem={problem}
      size="large"
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/ec2/listeners", {
              method: props.existing ? "PATCH" : "POST",
              body: JSON.stringify(
                props.existing
                  ? { kind: "listener", listenerArn: props.existing.arn, protocol, port, defaultAction: action }
                  : { kind: "listener", loadBalancerArn: props.loadBalancerArn, protocol, port, defaultAction: action },
              ),
            }),
          props.existing ? "Listener updated." : `Listener ${protocol}:${port} added.`,
          { inlineError: true },
        );
        if (res.ok) {
          await refreshElbAsg();
          props.onDone();
        }
        return res;
      }}
    >
      <ColumnLayout columns={2}>
        <FormField label="Protocol">
          <Select
            selectedOption={{ value: protocol, label: protocol }}
            options={protocols.map((p) => ({ value: p, label: p }))}
            onChange={({ detail }) => setProtocol((detail.selectedOption.value as TgProtocol) || protocols[0])}
          />
        </FormField>
        <FormField label="Port">
          <Input type="number" value={String(port)} onChange={({ detail }) => setPort(Number(detail.value))} />
        </FormField>
      </ColumnLayout>
      <ActionFields lbType={props.lbType} action={action} targetGroups={props.targetGroups} onChange={setAction} />
    </FormModal>
  );
}

// ---------- ALB Listener Rule Modal ----------

export function ListenerRuleModal(props: {
  listenerArn: string;
  targetGroups: TargetGroupSummary[];
  existing?: ListenerRuleSummary;
  nextPriority: number;
  onDismiss: () => void;
  onDone: () => void;
}) {
  const [priority, setPriority] = useState(props.existing ? Number(props.existing.priority) || 10 : props.nextPriority);
  const [field, setField] = useState<RuleConditionField>(props.existing?.conditions[0]?.field ?? "path-pattern");
  const [valuesText, setValuesText] = useState(props.existing?.conditions[0]?.values.join(", ") ?? "/api/*");
  const [action, setAction] = useState<ListenerActionConfig>(
    props.existing?.action ?? { type: "forward", targetGroupArn: props.targetGroups[0]?.arn ?? "" },
  );

  const conditions: ListenerRuleCondition[] = [
    {
      field,
      values: valuesText
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean),
    },
  ];
  const problem = props.existing
    ? !conditions[0].values.length
      ? "Enter at least one condition value."
      : listenerActionError(action)
    : listenerRuleError(priority, conditions, action);

  return (
    <FormModal
      title={props.existing ? `Edit rule (priority ${props.existing.priority})` : "Add listener rule"}
      submitLabel={props.existing ? "Save changes" : "Add rule"}
      problem={problem}
      size="large"
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/ec2/listeners", {
              method: props.existing ? "PATCH" : "POST",
              body: JSON.stringify(
                props.existing
                  ? { kind: "rule", ruleArn: props.existing.arn, conditions, action }
                  : { kind: "rule", listenerArn: props.listenerArn, priority, conditions, action },
              ),
            }),
          props.existing ? "Listener rule updated." : `Listener rule (priority ${priority}) created.`,
          { inlineError: true },
        );
        if (res.ok) {
          await refreshElbAsg();
          props.onDone();
        }
        return res;
      }}
    >
      {!props.existing && (
        <FormField label="Priority" description="1 to 50,000. Lower numbers are evaluated first.">
          <Input type="number" value={String(priority)} onChange={({ detail }) => setPriority(Number(detail.value))} />
        </FormField>
      )}
      <ColumnLayout columns={2}>
        <FormField label="Condition field">
          <Select
            selectedOption={{
              value: field,
              label: field === "path-pattern" ? "Path" : field === "host-header" ? "Host header" : "HTTP request method",
            }}
            options={[
              { value: "path-pattern", label: "Path" },
              { value: "host-header", label: "Host header" },
              { value: "http-request-method", label: "HTTP request method" },
            ]}
            onChange={({ detail }) => setField((detail.selectedOption.value as RuleConditionField) ?? "path-pattern")}
          />
        </FormField>
        <FormField
          label="Condition values (comma-separated)"
          description={field === "path-pattern" ? "e.g. /ping, /api/*" : field === "host-header" ? "e.g. api.example.com" : "e.g. GET, POST"}
        >
          <Input value={valuesText} onChange={({ detail }) => setValuesText(detail.value)} />
        </FormField>
      </ColumnLayout>
      <ActionFields lbType="application" action={action} targetGroups={props.targetGroups} onChange={setAction} />
    </FormModal>
  );
}

// ---------- Test Live ALB Endpoint Modal ----------

export function TestAlbModal(props: { arn: string; name: string; dnsName: string; onDismiss: () => void }) {
  const run = useAction();
  const [method, setMethod] = useState("GET");
  const [path, setPath] = useState("/");
  const [hostHeader, setHostHeader] = useState("");
  const [reqBody, setReqBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [result, setResult] = useState<AlbTestResult | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    const res = await run(
      () =>
        api<AlbTestResult>("/api/ec2/load-balancer", {
          method: "POST",
          body: JSON.stringify({
            arn: props.arn,
            action: "test",
            method,
            path,
            hostHeader: hostHeader.trim() || undefined,
            body: method === "POST" || method === "PUT" ? reqBody : undefined,
          }),
        }),
      undefined,
      { inlineError: true },
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      setResult(null);
      return;
    }
    setResult(res.value);
  }

  return (
    <Modal
      visible
      size="large"
      header={`Test HTTP endpoint: ${props.name}`}
      onDismiss={props.onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={props.onDismiss}>
              Close
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void send()}>
              Send request
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box color="text-body-secondary">
          Sends a real HTTP request to the emulator&apos;s local ALB listener at <b>http://{props.dnsName}</b> (evaluating listener rules, fixed responses, redirects, and Lambda targets).
        </Box>
        <ColumnLayout columns={3}>
          <FormField label="Method">
            <Select
              selectedOption={{ value: method, label: method }}
              options={["GET", "POST", "PUT", "DELETE", "HEAD"].map((m) => ({ value: m, label: m }))}
              onChange={({ detail }) => setMethod(detail.selectedOption.value ?? "GET")}
            />
          </FormField>
          <FormField label="Path">
            <Input value={path} placeholder="/ping" onChange={({ detail }) => setPath(detail.value)} />
          </FormField>
          <FormField label="Host header (optional)">
            <Input value={hostHeader} placeholder="api.example.com" onChange={({ detail }) => setHostHeader(detail.value)} />
          </FormField>
        </ColumnLayout>
        {(method === "POST" || method === "PUT") && (
          <FormField label="Request body (optional)">
            <Textarea rows={3} value={reqBody} onChange={({ detail }) => setReqBody(detail.value)} />
          </FormField>
        )}
        <ActionErrorAlert error={error} />
        {result && (
          <SpaceBetween size="s">
            <Alert type={result.status >= 200 && result.status < 400 ? "success" : "warning"}>
              HTTP {result.status} {result.statusText} · {result.durationMs} ms · {result.url}
            </Alert>
            <CodeBlock label="Response headers" code={JSON.stringify(result.headers, null, 2)} />
            <CodeBlock label="Response body" code={result.body || "(empty body)"} />
          </SpaceBetween>
        )}
      </SpaceBetween>
    </Modal>
  );
}

// ---------- Register Targets Modal ----------

export function RegisterTargetsModal(props: {
  targetGroupArn: string;
  targetType: TargetType;
  defaultPort?: number;
  vpcId?: string;
  onDismiss: () => void;
  onDone: () => void;
}) {
  const { data: instData } = useApi<{ instances: InstanceSummary[] }>(props.targetType === "instance" ? "/api/ec2/instances" : null);
  const { data: fnData } = useApi<{ functions: { name: string; arn: string; runtime?: string }[] }>(
    props.targetType === "lambda" ? "/api/lambda/functions" : null,
  );

  const [selectedInstances, setSelectedInstances] = useState<InstanceSummary[]>([]);
  const [port, setPort] = useState(props.defaultPort ?? 80);
  const [ipText, setIpText] = useState("");
  const [lambdaArn, setLambdaArn] = useState("");

  const availableInstances = (instData?.instances ?? []).filter(
    (i) => i.state !== "terminated" && (!props.vpcId || i.vpcId === props.vpcId),
  );
  const fnOptions = (fnData?.functions ?? []).map((f) => ({
    value: f.arn,
    label: f.name,
    description: `${f.runtime ?? ""} · ${f.arn}`,
  }));

  const targetsToRegister =
    props.targetType === "instance"
      ? selectedInstances.map((i) => ({ id: i.id, port }))
      : props.targetType === "ip"
        ? ipText
            .split(/[\n,]+/)
            .map((s) => s.trim())
            .filter(Boolean)
            .map((id) => ({ id, port }))
        : lambdaArn
          ? [{ id: lambdaArn }]
          : [];

  const problem = !targetsToRegister.length ? "Select or enter at least one target to register." : null;

  return (
    <FormModal
      title="Register targets"
      submitLabel="Register targets"
      problem={problem}
      size="large"
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/ec2/target-group", {
              method: "POST",
              body: JSON.stringify({
                arn: props.targetGroupArn,
                action: "register",
                targetType: props.targetType,
                targets: targetsToRegister,
              }),
            }),
          `Registered ${targetsToRegister.length} target(s).`,
          { inlineError: true },
        );
        if (res.ok) {
          await refreshElbAsg();
          props.onDone();
        }
        return res;
      }}
    >
      {props.targetType === "instance" && (
        <SpaceBetween size="m">
          <FormField label="Target port">
            <Input type="number" value={String(port)} onChange={({ detail }) => setPort(Number(detail.value))} />
          </FormField>
          <Table
            items={availableInstances}
            trackBy="id"
            selectionType="multi"
            selectedItems={selectedInstances}
            onSelectionChange={({ detail }) => setSelectedInstances(detail.selectedItems)}
            header={<Header counter={`(${availableInstances.length})`}>Available EC2 instances</Header>}
            columnDefinitions={[
              { id: "id", header: "Instance ID", cell: (i) => i.id },
              { id: "name", header: "Name", cell: (i) => i.name || "-" },
              { id: "state", header: "State", cell: (i) => i.state },
              { id: "az", header: "AZ", cell: (i) => i.az },
              { id: "ip", header: "Private IP", cell: (i) => i.privateIp ?? "-" },
            ]}
            empty={<Box textAlign="center">No running or stopped EC2 instances in this VPC.</Box>}
          />
        </SpaceBetween>
      )}

      {props.targetType === "ip" && (
        <SpaceBetween size="m">
          <FormField label="Target port">
            <Input type="number" value={String(port)} onChange={({ detail }) => setPort(Number(detail.value))} />
          </FormField>
          <FormField label="IPv4 addresses (comma or newline separated)">
            <Textarea rows={4} value={ipText} placeholder="10.0.1.15" onChange={({ detail }) => setIpText(detail.value)} />
          </FormField>
        </SpaceBetween>
      )}

      {props.targetType === "lambda" && (
        <FormField
          label="Lambda function"
          description="Port9297 automatically grants elasticloadbalancing.amazonaws.com permission to invoke the selected function."
        >
          <Select
            selectedOption={fnOptions.find((o) => o.value === lambdaArn) ?? null}
            options={fnOptions}
            placeholder="Select a Lambda function"
            empty="No Lambda functions created yet"
            onChange={({ detail }) => setLambdaArn(detail.selectedOption.value ?? "")}
          />
        </FormField>
      )}
    </FormModal>
  );
}

// ---------- ELB Tags Tab ----------

export function ElbTagsTab(props: { endpoint: "/api/ec2/load-balancer" | "/api/ec2/target-group"; arn: string; tags: TagPair[]; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<TagPair[]>(props.tags);
  return (
    <>
      <Table
        items={props.tags}
        header={
          <Header
            variant="h2"
            counter={`(${props.tags.length})`}
            actions={
              <Button
                onClick={() => {
                  setDraft(props.tags.map((t) => ({ ...t })));
                  setEditing(true);
                }}
              >
                Manage tags
              </Button>
            }
          >
            Tags
          </Header>
        }
        columnDefinitions={[
          { id: "key", header: "Key", cell: (t) => t.key },
          { id: "value", header: "Value", cell: (t) => t.value || "-" },
        ]}
        empty={<Box textAlign="center">No tags.</Box>}
      />
      {editing && (
        <FormModal
          title="Manage tags"
          submitLabel="Save"
          size="large"
          problem={tagsError(draft)}
          onDismiss={() => setEditing(false)}
          onSubmit={async (run) => {
            const res = await run(
              () => api(props.endpoint, { method: "POST", body: JSON.stringify({ arn: props.arn, action: "tags", tags: draft }) }),
              "Tags updated.",
              { inlineError: true },
            );
            if (res.ok) {
              setEditing(false);
              props.onSaved();
            }
            return res;
          }}
        >
          <S3TagsEditor tags={draft} onChange={setDraft} max={50} />
        </FormModal>
      )}
    </>
  );
}
