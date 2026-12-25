"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import FormField from "@cloudscape-design/components/form-field";
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator, { type StatusIndicatorProps } from "@cloudscape-design/components/status-indicator";
import CodeEditor from "@/components/CodeEditor";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { DEFAULT_INPUT, executionHref, inputError, nameError, type ExecutionStatus, type MachineType } from "@/lib/sfn";

export function sfnCrumbs(...pages: { text: string; href: string }[]) {
  return [{ text: "Step Functions", href: "/stepfunctions/state-machines" }, { text: "State machines", href: "/stepfunctions/state-machines" }, ...pages];
}

export const q = (arn: string) => `?arn=${encodeURIComponent(arn)}`;

/** Deleting is asynchronous: the state machine stays listed for a moment, so look again shortly after. */
export async function refreshAfterDelete() {
  await refreshSfn();
  setTimeout(() => void refreshSfn(), 2000);
}

export async function refreshSfn() {
  await Promise.all(
    ["/api/stepfunctions/state-machines", "/api/stepfunctions/state-machine", "/api/stepfunctions/executions", "/api/stepfunctions/execution", "/api/stepfunctions/versions", "/api/stepfunctions/aliases"].map((p) => invalidate(p)),
  );
}

const STATUS: Record<ExecutionStatus, { type: StatusIndicatorProps.Type; label: string }> = {
  RUNNING: { type: "in-progress", label: "Running" },
  SUCCEEDED: { type: "success", label: "Succeeded" },
  FAILED: { type: "error", label: "Failed" },
  TIMED_OUT: { type: "error", label: "Timed out" },
  ABORTED: { type: "stopped", label: "Aborted" },
  PENDING_REDRIVE: { type: "pending", label: "Pending redrive" },
};

export function ExecutionStatusBadge({ status }: { status: ExecutionStatus }) {
  const s = STATUS[status] ?? { type: "info", label: status };
  return <StatusIndicator type={s.type}>{s.label}</StatusIndicator>;
}

export const typeLabel = (t: MachineType) => (t === "EXPRESS" ? "Express" : "Standard");

/** Roles Step Functions can assume: those whose trust policy names states.amazonaws.com. */
export function RoleSelect({ value, onChange }: { value: string; onChange: (arn: string) => void }) {
  const { data, isLoading } = useApi<{ roles: { name: string; arn: string; trustedEntities: string[] }[] }>("/api/iam/roles");
  const options = (data?.roles ?? []).filter((r) => r.trustedEntities.some((e) => e === "AWS Service: states")).map((r) => ({ value: r.arn, label: r.name, description: r.arn }));
  return (
    <Select
      ariaLabel="Execution role"
      placeholder="Choose a role"
      filteringType="auto"
      statusType={isLoading ? "loading" : "finished"}
      empty="No roles trust Step Functions (states.amazonaws.com)."
      selectedOption={options.find((o) => o.value === value) ?? (value ? { value, label: value.split("/").pop() } : null)}
      options={options}
      onChange={({ detail }) => onChange(detail.selectedOption.value!)}
    />
  );
}

/**
 * The console's Start execution dialog: an optional name (a random ID by default) and JSON input.
 * Express executions have no history to open, so they stay on the page.
 */
export function StartExecutionModal({ arn, type, initialInput = DEFAULT_INPUT, onDismiss, onStarted }: { arn: string; type: MachineType; initialInput?: string; onDismiss: () => void; onStarted?: () => void }) {
  const router = useRouter();
  const [name, setName] = useState(() => crypto.randomUUID());
  const [input, setInput] = useState(initialInput);
  const problem = (name ? nameError(name, "execution name") : null) ?? inputError(input);
  return (
    <FormModal
      title="Start execution"
      submitLabel="Start execution"
      size="large"
      problem={problem}
      onDismiss={onDismiss}
      onSubmit={(x) =>
        x(
          () => api<{ arn: string }>(`/api/stepfunctions/executions${q(arn)}`, { method: "POST", body: JSON.stringify({ name, input }) }),
          type === "EXPRESS" ? `Started execution ${name}. Express executions are recorded only in CloudWatch Logs, when logging is on.` : `Successfully started execution ${name}.`,
          { inlineError: true, successPath: type === "EXPRESS" ? undefined : "/stepfunctions/execution" },
        ).then(async (r) => {
          if (r.ok) {
            await refreshSfn();
            onStarted?.();
            if (type !== "EXPRESS") router.push(executionHref(r.value.arn));
            else onDismiss();
          }
          return r;
        })
      }
    >
      <SpaceBetween size="l">
        <FormField label="Name - optional" description="Execution names must be unique for this state machine." constraintText="Up to 80 characters, without whitespace or special characters.">
          <Input value={name} onChange={({ detail }) => setName(detail.value)} />
        </FormField>
        <FormField label="Input - optional" description="Enter input values for this execution in JSON format.">
          <CodeEditor ariaLabel="Input" value={input} onChange={setInput} rows={10} />
        </FormField>
        {type === "EXPRESS" && <Box color="text-body-secondary">Express workflows don&apos;t keep execution history. Turn on logging to see executions in CloudWatch Logs.</Box>}
      </SpaceBetween>
    </FormModal>
  );
}
