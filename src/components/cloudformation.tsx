"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import FormField from "@cloudscape-design/components/form-field";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import CodeEditor from "@/components/CodeEditor";
import { invalidate } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import {
  CFN_CAPABILITIES,
  cfnStatusIndicator,
  driftIndicator,
  SAMPLE_TEMPLATES,
  stackPolicyError,
  type CfnCapability,
  type CfnWizardOptions,
  type StackParameterDef,
  type StackParameterVal,
  type StackResource,
} from "@/lib/cloudformation";

// ---------- Navigation & cache helpers ----------

export const stackHref = (id: string, tab?: string) => `/cloudformation/stack?id=${encodeURIComponent(id)}${tab ? `&tab=${tab}` : ""}`;
export const updateStackHref = (id: string, mode?: "direct" | "changeset") =>
  `/cloudformation/update?id=${encodeURIComponent(id)}${mode === "changeset" ? "&mode=changeset" : ""}`;
export const changeSetHref = (stackId: string, changeSetId: string) =>
  `/cloudformation/change-set?stackId=${encodeURIComponent(stackId)}&name=${encodeURIComponent(changeSetId)}`;

export function cfnCrumbs(section?: "stacks" | "exports", ...pages: { text: string; href: string }[]) {
  const base = [{ text: "CloudFormation", href: "/cloudformation" }];
  if (section === "stacks") return [...base, { text: "Stacks", href: "/cloudformation" }, ...pages];
  if (section === "exports") return [...base, { text: "Exports", href: "/cloudformation/exports" }, ...pages];
  return [...base, ...pages];
}

export async function refreshCfn() {
  await Promise.all([
    invalidate("/api/cloudformation/stacks"),
    invalidate("/api/cloudformation/stack"),
    invalidate("/api/cloudformation/stack/events"),
    invalidate("/api/cloudformation/stack/resources"),
    invalidate("/api/cloudformation/stack/template"),
    invalidate("/api/cloudformation/stack/policy"),
    invalidate("/api/cloudformation/stack/drift"),
    invalidate("/api/cloudformation/change-sets"),
    invalidate("/api/cloudformation/exports"),
    invalidate("/api/overview"),
  ]);
}

export const copyable = (v?: string) =>
  v ? <CopyToClipboard variant="inline" textToCopy={v} copySuccessText="Copied" copyErrorText="Couldn't copy" /> : "-";

export function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

// ---------- Indicators ----------

export function CfnStatusIndicator({ status }: { status: string }) {
  const s = cfnStatusIndicator(status);
  return <StatusIndicator type={s.type}>{s.label}</StatusIndicator>;
}

export function CfnDriftIndicator({ status }: { status?: string }) {
  const s = driftIndicator(status);
  return <StatusIndicator type={s.type}>{s.label}</StatusIndicator>;
}

// ---------- Template Source Editor ----------

export type TemplateSourceKind = "sample" | "inline" | "upload" | "s3";

export interface TemplateSourceState {
  source: TemplateSourceKind;
  sampleId: string;
  templateBody: string;
  templateUrl: string;
  fileName?: string;
}

export function TemplateSourceEditor(props: {
  value: TemplateSourceState;
  onChange: (next: TemplateSourceState) => void;
  options?: CfnWizardOptions;
}) {
  const { value, onChange, options } = props;
  const s3Items = options?.s3Templates ?? [];

  async function handleFile(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    onChange({ ...value, source: "upload", templateBody: text, fileName: file.name });
  }

  return (
    <SpaceBetween size="m">
      <FormField label="Template source">
        <RadioGroup
          value={value.source}
          onChange={({ detail }) => {
            const nextSource = detail.value as TemplateSourceKind;
            if (nextSource === "sample") {
              const sample = SAMPLE_TEMPLATES.find((s) => s.id === value.sampleId) ?? SAMPLE_TEMPLATES[0];
              onChange({ ...value, source: "sample", sampleId: sample.id, templateBody: sample.body });
            } else {
              onChange({ ...value, source: nextSource });
            }
          }}
          items={[
            { value: "sample", label: "Choose a sample template", description: "Start from a verified Port9297 YAML template ready for AWS Emulator." },
            { value: "inline", label: "Paste or edit template inline", description: "Write or paste a YAML or JSON CloudFormation template directly." },
            { value: "upload", label: "Upload a template file", description: "Load a local .yaml, .yml, .json, or .template file." },
            { value: "s3", label: "Amazon S3 URL", description: "Reference a template stored in an emulator S3 bucket." },
          ]}
        />
      </FormField>

      {value.source === "sample" && (
        <FormField label="Sample template">
          <Select
            selectedOption={
              (() => {
                const s = SAMPLE_TEMPLATES.find((x) => x.id === value.sampleId) ?? SAMPLE_TEMPLATES[0];
                return { value: s.id, label: s.name, description: s.description };
              })()
            }
            options={SAMPLE_TEMPLATES.map((s) => ({ value: s.id, label: s.name, description: s.description }))}
            onChange={({ detail }) => {
              const s = SAMPLE_TEMPLATES.find((x) => x.id === detail.selectedOption.value) ?? SAMPLE_TEMPLATES[0];
              onChange({ ...value, sampleId: s.id, templateBody: s.body });
            }}
          />
        </FormField>
      )}

      {value.source === "upload" && (
        <FormField label="Template file" description={value.fileName ? `Loaded: ${value.fileName}` : "Select a .yaml, .yml, .json, or .template file."}>
          <input
            type="file"
            accept=".yaml,.yml,.json,.template,.txt"
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
        </FormField>
      )}

      {value.source === "s3" ? (
        <SpaceBetween size="m">
          {s3Items.length > 0 && (
            <FormField label="Pick a template from your S3 buckets">
              <Select
                selectedOption={
                  s3Items.find((x) => x.url === value.templateUrl)
                    ? { value: value.templateUrl, label: value.templateUrl }
                    : null
                }
                placeholder="Choose an S3 template object"
                options={s3Items.map((x) => ({ value: x.url, label: `${x.bucket}/${x.key}`, description: x.url }))}
                onChange={({ detail }) => onChange({ ...value, templateUrl: detail.selectedOption.value ?? "" })}
              />
            </FormField>
          )}
          <FormField
            label="Amazon S3 URL"
            description="Accepts https://<bucket>.s3.amazonaws.com/<key>, https://s3.<region>.amazonaws.com/<bucket>/<key>, or s3://<bucket>/<key>."
          >
            <Input
              value={value.templateUrl}
              placeholder="https://my-bucket.s3.amazonaws.com/template.yaml"
              onChange={({ detail }) => onChange({ ...value, templateUrl: detail.value })}
            />
          </FormField>
        </SpaceBetween>
      ) : (
        <FormField label="Template body (YAML or JSON)">
          <CodeEditor
            ariaLabel="CloudFormation template body"
            value={value.templateBody}
            onChange={(templateBody) => onChange({ ...value, templateBody })}
            rows={18}
          />
        </FormField>
      )}
    </SpaceBetween>
  );
}

// ---------- Dynamic Parameters & Capabilities ----------

export function ParametersFields(props: {
  defs: StackParameterDef[];
  values: Record<string, StackParameterVal>;
  onChange: (next: Record<string, StackParameterVal>) => void;
  allowUsePrevious?: boolean;
}) {
  const { defs, values, onChange, allowUsePrevious } = props;
  if (!defs.length) {
    return <Box color="text-body-secondary">This template does not define any parameters.</Box>;
  }

  const update = (key: string, patch: Partial<StackParameterVal>) => {
    const cur = values[key] ?? { key, value: "", usePreviousValue: false };
    onChange({ ...values, [key]: { ...cur, ...patch } });
  };

  return (
    <SpaceBetween size="m">
      {defs.map((p) => {
        const current = values[p.key] ?? { key: p.key, value: p.defaultValue ?? "", usePreviousValue: false };
        return (
          <FormField
            key={p.key}
            label={`${p.key} (${p.type})`}
            description={p.description}
            constraintText={p.defaultValue !== undefined ? `Default: ${p.noEcho ? "********" : p.defaultValue}` : undefined}
          >
            <SpaceBetween size="xs">
              {allowUsePrevious && (
                <Checkbox
                  checked={Boolean(current.usePreviousValue)}
                  onChange={({ detail }) => update(p.key, { usePreviousValue: detail.checked })}
                >
                  Use previous value
                </Checkbox>
              )}
              {!current.usePreviousValue &&
                (p.allowedValues?.length ? (
                  <Select
                    selectedOption={current.value ? { value: current.value, label: current.value } : null}
                    options={p.allowedValues.map((v) => ({ value: v, label: v }))}
                    placeholder="Select value"
                    onChange={({ detail }) => update(p.key, { value: detail.selectedOption.value ?? "" })}
                  />
                ) : (
                  <Input
                    type={p.noEcho ? "password" : "text"}
                    value={current.value}
                    placeholder={p.defaultValue !== undefined ? String(p.defaultValue) : `Enter ${p.key}`}
                    onChange={({ detail }) => update(p.key, { value: detail.value })}
                  />
                ))}
            </SpaceBetween>
          </FormField>
        );
      })}
    </SpaceBetween>
  );
}

export function CapabilitiesSection(props: {
  required: string[];
  reason?: string;
  selected: CfnCapability[];
  onChange: (next: CfnCapability[]) => void;
}) {
  const { required, reason, selected, onChange } = props;
  return (
    <SpaceBetween size="s">
      {required.length > 0 && (
        <Alert type="info" header={`Capabilities required: ${required.join(", ")}`}>
          {reason || "Acknowledge the required capabilities below so CloudFormation can provision IAM resources or expand transforms."}
        </Alert>
      )}
      {CFN_CAPABILITIES.map((cap) => (
        <Checkbox
          key={cap.id}
          checked={selected.includes(cap.id)}
          description={cap.description}
          onChange={({ detail }) =>
            onChange(detail.checked ? [...selected, cap.id] : selected.filter((x) => x !== cap.id))
          }
        >
          {cap.label}
        </Checkbox>
      ))}
    </SpaceBetween>
  );
}

// ---------- Modals ----------

export function DeleteStackModal(props: {
  stack: { id: string; name: string; status: string; terminationProtection?: boolean };
  failedResources?: StackResource[];
  afterDeletePath?: string;
  onDismiss: () => void;
  onDone?: () => void;
}) {
  const router = useRouter();
  const run = useAction();
  const { stack } = props;
  const [retain, setRetain] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const blocked = Boolean(stack.terminationProtection);
  const showRetain = stack.status === "DELETE_FAILED" && (props.failedResources?.length ?? 0) > 0;

  async function onDelete() {
    setBusy(true);
    setError(null);
    const qs = new URLSearchParams({ id: stack.id, ...(retain.length ? { retain: retain.join(",") } : {}) });
    const res = await run(
      () => api(`/api/cloudformation/stack?${qs.toString()}`, { method: "DELETE" }),
      `Deletion initiated for stack ${stack.name}.`,
      { inlineError: true, successPath: props.afterDeletePath },
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    await refreshCfn();
    props.onDone?.();
    if (props.afterDeletePath) router.push(props.afterDeletePath);
  }

  return (
    <Modal
      visible
      onDismiss={props.onDismiss}
      header={`Delete stack ${stack.name}?`}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={props.onDismiss}>
              Cancel
            </Button>
            <Button variant="primary" disabled={blocked} loading={busy} onClick={onDelete}>
              Delete
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {blocked && (
          <Alert type="warning" header="Termination protection is activated">
            Disable termination protection from Stack actions before deleting <b>{stack.name}</b>.
          </Alert>
        )}
        <Box>
          Deleting stack <b>{stack.name}</b> removes all resources provisioned by this stack (except any with a Retain policy).
        </Box>
        {showRetain && (
          <FormField label="Resources to retain (DELETE_FAILED recovery)" description="Select resources that failed to delete to keep them while removing the stack.">
            <SpaceBetween size="xs">
              {props.failedResources!.map((r) => (
                <Checkbox
                  key={r.logicalId}
                  checked={retain.includes(r.logicalId)}
                  onChange={({ detail }) =>
                    setRetain(detail.checked ? [...retain, r.logicalId] : retain.filter((x) => x !== r.logicalId))
                  }
                >
                  {r.logicalId} ({r.resourceType})
                </Checkbox>
              ))}
            </SpaceBetween>
          </FormField>
        )}
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Modal>
  );
}

export function TerminationProtectionModal(props: {
  stackId: string;
  stackName: string;
  current: boolean;
  onDismiss: () => void;
  onDone: () => void;
}) {
  const [enabled, setEnabled] = useState(props.current);
  return (
    <FormModal
      title={`Edit termination protection for ${props.stackName}`}
      submitLabel="Save"
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/cloudformation/stack", {
              method: "POST",
              body: JSON.stringify({ id: props.stackId, action: "termination-protection", enabled }),
            }),
          `Termination protection ${enabled ? "activated" : "deactivated"} on ${props.stackName}.`,
          { inlineError: true },
        );
        if (res.ok) {
          await refreshCfn();
          props.onDone();
        }
        return res;
      }}
    >
      <FormField label="Termination protection">
        <RadioGroup
          value={enabled ? "on" : "off"}
          onChange={({ detail }) => setEnabled(detail.value === "on")}
          items={[
            { value: "off", label: "Deactivated", description: "The stack can be deleted." },
            { value: "on", label: "Activated", description: "Prevents accidental deletion of the stack until deactivated." },
          ]}
        />
      </FormField>
    </FormModal>
  );
}

const DEFAULT_POLICY_SAMPLE = JSON.stringify(
  {
    Statement: [
      {
        Effect: "Allow",
        Action: "Update:*",
        Principal: "*",
        Resource: "*",
      },
    ],
  },
  null,
  2,
);

export function StackPolicyModal(props: {
  stackId: string;
  stackName: string;
  initialPolicy: string;
  onDismiss: () => void;
  onDone: () => void;
}) {
  const [policy, setPolicy] = useState(props.initialPolicy || DEFAULT_POLICY_SAMPLE);
  const problem = !policy.trim() ? "Enter a JSON stack policy." : stackPolicyError(policy);
  return (
    <FormModal
      title={`Edit stack policy for ${props.stackName}`}
      submitLabel="Save policy"
      size="large"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/cloudformation/stack/policy", {
              method: "PUT",
              body: JSON.stringify({ id: props.stackId, policyBody: policy }),
            }),
          `Stack policy updated for ${props.stackName}.`,
          { inlineError: true },
        );
        if (res.ok) {
          await refreshCfn();
          props.onDone();
        }
        return res;
      }}
    >
      <FormField label="Stack policy (JSON)" description="Controls which resources can be modified or replaced during stack updates.">
        <CodeEditor ariaLabel="Stack policy JSON" value={policy} onChange={setPolicy} rows={14} />
      </FormField>
    </FormModal>
  );
}
