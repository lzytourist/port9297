"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Autosuggest from "@cloudscape-design/components/autosuggest";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown, { type ButtonDropdownProps } from "@cloudscape-design/components/button-dropdown";
import Checkbox from "@cloudscape-design/components/checkbox";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import Multiselect from "@cloudscape-design/components/multiselect";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select, { type SelectProps } from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Textarea from "@cloudscape-design/components/textarea";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { useAction, usePageChrome } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import {
  isTransitioning,
  keyPairNameError,
  MAX_TAGS,
  memoryLabel,
  newRule,
  parsePorts,
  peerOf,
  portLabel,
  protocolLabel,
  RULE_TYPES,
  ruleTypeOf,
  rulesError,
  STATE_LABELS,
  statusCheckLabel,
  tagsError,
  userDataError,
  type Direction,
  type InstanceDetails,
  type InstanceState,
  type InstanceSummary,
  type InstanceType,
  type SecurityGroup,
  type SgRule,
  type TagPair,
} from "@/lib/ec2";

// ---------- Data and navigation ----------

export const instanceHref = (id: string, tab?: string) => `/ec2/instances/instance?id=${encodeURIComponent(id)}${tab ? `&tab=${tab}` : ""}`;
export const groupHref = (id: string) => `/ec2/security-groups/group?id=${encodeURIComponent(id)}`;
export const imageHref = (id: string) => `/ec2/images/image?id=${encodeURIComponent(id)}`;
export const instancePath = (id: string, part?: string, query = "") => `/api/ec2/instance${part ? `/${part}` : ""}?id=${encodeURIComponent(id)}${query}`;

/** The account the emulator signs requests as: owner of "my" AMIs. */
export function useAccount(): string | undefined {
  return useApi<{ account: string }>("/api/whoami").data?.account;
}

export async function refreshInstances() {
  await Promise.all([invalidate("/api/ec2/instances"), invalidate("/api/ec2/instance"), invalidate("/api/ec2/dashboard")]);
}
export async function refreshGroups() {
  await Promise.all([invalidate("/api/ec2/security-groups"), invalidate("/api/ec2/security-group"), invalidate("/api/ec2/instance")]);
}

type Section =
  | "instances"
  | "launch-templates"
  | "images"
  | "security-groups"
  | "key-pairs"
  | "load-balancers"
  | "target-groups"
  | "auto-scaling";
const SECTIONS: Record<Section, { text: string; href: string }> = {
  instances: { text: "Instances", href: "/ec2/instances" },
  "launch-templates": { text: "Launch Templates", href: "/ec2/launch-templates" },
  images: { text: "AMIs", href: "/ec2/images" },
  "security-groups": { text: "Security Groups", href: "/ec2/security-groups" },
  "key-pairs": { text: "Key pairs", href: "/ec2/key-pairs" },
  "load-balancers": { text: "Load Balancers", href: "/ec2/load-balancers" },
  "target-groups": { text: "Target Groups", href: "/ec2/target-groups" },
  "auto-scaling": { text: "Auto Scaling Groups", href: "/ec2/auto-scaling" },
};

export function ec2Crumbs(section?: Section, ...pages: { text: string; href: string }[]) {
  return [{ text: "EC2", href: "/ec2" }, ...(section ? [SECTIONS[section]] : []), ...pages];
}

/** Downloads text as a file. */
export function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

// ---------- Status ----------

export function InstanceStateIndicator({ state }: { state: InstanceState }) {
  const s = STATE_LABELS[state] ?? { label: state, type: "pending" as const };
  return <StatusIndicator type={s.type}>{s.label}</StatusIndicator>;
}

export function StatusCheck({ instance }: { instance: Pick<InstanceSummary, "state" | "systemStatus" | "instanceStatus"> }) {
  const s = statusCheckLabel(instance);
  return s ? <StatusIndicator type={s.type}>{s.label}</StatusIndicator> : <>-</>;
}

/** Instances in a transition (pending, stopping, shutting-down) settle on their own: poll until they do. */
export const pollWhileChanging = (states: InstanceState[]) => (states.some(isTransitioning) ? 2000 : 0);

// ---------- Instance types ----------

export function useInstanceTypes() {
  return useApi<{ types: InstanceType[] }>("/api/ec2/instance-types");
}

export function typeOption(t: InstanceType): SelectProps.Option {
  return {
    value: t.type,
    label: t.type,
    labelTag: t.freeTier ? "Free tier eligible" : undefined,
    description: `Family: ${t.type.split(".")[0]}   ${t.vcpus} vCPU   ${memoryLabel(t.memoryMiB)} Memory   Current generation: ${t.currentGeneration}`,
    tags: t.network ? [t.network] : undefined,
  };
}

// ---------- Instance state ----------

export type StateAction = "stop" | "start" | "reboot" | "terminate";

export function stateItems(selected: readonly InstanceSummary[]): ButtonDropdownProps.Item[] {
  const all = (pred: (i: InstanceSummary) => boolean) => selected.length > 0 && selected.every(pred);
  return [
    { id: "stop", text: "Stop instance", disabled: !all((i) => i.state === "running" || i.state === "pending") || selected.some((i) => i.rootDeviceType !== "ebs") },
    { id: "start", text: "Start instance", disabled: !all((i) => i.state === "stopped") },
    { id: "reboot", text: "Reboot instance", disabled: !all((i) => i.state === "running") },
    { id: "hibernate", text: "Hibernate instance", disabled: true, disabledReason: "Hibernation isn't enabled for these instances." },
    { id: "terminate", text: "Terminate (delete) instance", disabled: !all((i) => i.state !== "terminated" && i.state !== "shutting-down") },
  ];
}

const STATE_DIALOGS: Record<StateAction, { title: string; button: string; verb: string; done: string }> = {
  stop: { title: "Stop instance?", button: "Stop", verb: "stop", done: "Successfully initiated stopping of" },
  start: { title: "Start instance?", button: "Start", verb: "start", done: "Successfully initiated starting of" },
  reboot: { title: "Reboot instance?", button: "Reboot", verb: "reboot", done: "Successfully initiated rebooting of" },
  terminate: { title: "Terminate (delete) instance?", button: "Terminate (delete)", verb: "terminate", done: "Successfully initiated termination (deletion) of" },
};

export function InstanceStateModal({ action, instances, onDismiss, onDone }: { action: StateAction; instances: readonly InstanceSummary[]; onDismiss: () => void; onDone: () => void }) {
  const run = useAction();
  const [busy, setBusy] = useState(false);
  const [skip, setSkip] = useState(false);
  const d = STATE_DIALOGS[action];
  const ids = instances.map((i) => i.id);
  const submit = async () => {
    setBusy(true);
    const r = await run(
      () => api("/api/ec2/instances", { method: "PUT", body: JSON.stringify({ ids, action, skipOsShutdown: skip }) }),
      `${d.done} ${ids.join(", ")}`,
    );
    setBusy(false);
    await refreshInstances();
    if (r.ok) onDone();
    else onDismiss();
  };
  return (
    <Modal
      visible
      header={d.title}
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={submit}>
              {d.button}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {action === "terminate" && (
          <Alert type="warning">
            Terminating an instance is permanent and can&apos;t be undone. Volumes set to delete on termination are deleted with it, and their data is lost.
          </Alert>
        )}
        {action === "stop" && <Box>A stopped instance keeps its EBS volumes, but loses its public IPv4 address. It gets a new one when you start it again.</Box>}
        <Table
          variant="embedded"
          items={[...instances]}
          columnDefinitions={[
            { id: "id", header: "Instance ID", cell: (i) => i.id },
            { id: "name", header: "Name", cell: (i) => i.name || "-" },
            { id: "state", header: "Instance state", cell: (i) => <InstanceStateIndicator state={i.state} /> },
          ]}
        />
        {(action === "stop" || action === "terminate") && (
          <Checkbox checked={skip} onChange={({ detail }) => setSkip(detail.checked)} description="The instance stops without a graceful OS shutdown. Data in memory or not written to disk may be lost.">
            Skip OS shutdown
          </Checkbox>
        )}
      </SpaceBetween>
    </Modal>
  );
}

// ---------- Actions ----------

export type InstanceAction =
  | "connect"
  | "details"
  | "instance-type"
  | "termination-protection"
  | "stop-protection"
  | "shutdown-behavior"
  | "user-data"
  | "tags"
  | "security-groups"
  | "iam-role"
  | "create-image"
  | "system-log"
  | "monitoring"
  | "metadata";

export function actionItems(selected: readonly InstanceSummary[], onDetails: boolean): ButtonDropdownProps.Items {
  const one = selected.length === 1 ? selected[0] : null;
  const live = one && one.state !== "terminated" && one.state !== "shutting-down";
  const stopped = one?.state === "stopped";
  const needOne = "Select one instance.";
  return [
    { id: "connect", text: "Connect", disabled: !one || one.state !== "running" },
    ...(onDetails ? [] : [{ id: "details", text: "View details", disabled: !one }]),
    {
      text: "Instance settings",
      items: [
        { id: "instance-type", text: "Change instance type", disabled: !stopped, disabledReason: one ? "Stop the instance to change its instance type." : needOne },
        { id: "termination-protection", text: "Change termination protection", disabled: !live },
        { id: "stop-protection", text: "Change stop protection", disabled: !live },
        { id: "shutdown-behavior", text: "Change shutdown behavior", disabled: !live },
        { id: "user-data", text: "Edit user data", disabled: !live },
        { id: "tags", text: "Manage tags", disabled: !live },
      ],
    },
    {
      text: "Security",
      items: [
        { id: "security-groups", text: "Change security groups", disabled: !live },
        { id: "iam-role", text: "Modify IAM role", disabled: !live },
      ],
    },
    {
      text: "Image and templates",
      items: [{ id: "create-image", text: "Create image", disabled: !live || one?.rootDeviceType !== "ebs" }],
    },
    {
      text: "Monitor and troubleshoot",
      items: [
        { id: "system-log", text: "Get system log", disabled: !one || one.state === "terminated" },
        { id: "monitoring", text: "Manage detailed monitoring", disabled: !live },
        { id: "metadata", text: "Modify instance metadata options", disabled: !live },
      ],
    },
  ];
}

/** The page-level buttons for selected instances: Connect, Instance state and Actions, with their dialogs. */
export function InstanceButtons({ selected, onDetails = false, onDone }: { selected: readonly InstanceSummary[]; onDetails?: boolean; onDone?: () => void }) {
  const router = useRouter();
  const [state, setState] = useState<StateAction | null>(null);
  const [action, setAction] = useState<InstanceAction | null>(null);
  const one = selected.length === 1 ? selected[0] : null;
  const go = (a: InstanceAction) => {
    if (!one) return;
    if (a === "connect") router.push(`/ec2/instances/connect?id=${encodeURIComponent(one.id)}`);
    else if (a === "details") router.push(instanceHref(one.id));
    else if (a === "create-image") router.push(`/ec2/instances/create-image?id=${encodeURIComponent(one.id)}`);
    else if (a === "tags" && onDetails) router.push(instanceHref(one.id, "tags"));
    else setAction(a);
  };
  return (
    <>
      <Button disabled={!one || one.state !== "running"} onClick={() => go("connect")}>
        Connect
      </Button>
      <ButtonDropdown disabled={!selected.length} items={stateItems(selected)} onItemClick={({ detail }) => setState(detail.id as StateAction)}>
        Instance state
      </ButtonDropdown>
      <ButtonDropdown disabled={!selected.length} expandableGroups items={actionItems(selected, onDetails)} onItemClick={({ detail }) => go(detail.id as InstanceAction)}>
        Actions
      </ButtonDropdown>
      {state && (
        <InstanceStateModal
          action={state}
          instances={selected}
          onDismiss={() => setState(null)}
          onDone={() => {
            setState(null);
            onDone?.();
          }}
        />
      )}
      {action && one && <InstanceActionModal action={action} id={one.id} onDismiss={() => setAction(null)} />}
    </>
  );
}

/** The dialogs of the Actions menu. Loads the instance's details for the current settings. */
function InstanceActionModal({ action, id, onDismiss }: { action: InstanceAction; id: string; onDismiss: () => void }) {
  const { data: i } = useApi<InstanceDetails>(instancePath(id));
  if (!i) return null;
  const props = { i, onDismiss };
  switch (action) {
    case "instance-type":
      return <InstanceTypeModal {...props} />;
    case "termination-protection":
      return <ProtectionModal {...props} kind="termination" />;
    case "stop-protection":
      return <ProtectionModal {...props} kind="stop" />;
    case "shutdown-behavior":
      return <ShutdownBehaviorModal {...props} />;
    case "user-data":
      return <UserDataModal {...props} />;
    case "tags":
      return <TagsModal resourceId={i.id} tags={i.tags} title="Manage tags" onDismiss={onDismiss} onSaved={refreshInstances} />;
    case "security-groups":
      return <SecurityGroupsModal {...props} />;
    case "iam-role":
      return <IamRoleModal {...props} />;
    case "system-log":
      return <SystemLogModal {...props} />;
    case "monitoring":
      return <MonitoringModal {...props} />;
    case "metadata":
      return <MetadataModal {...props} />;
    default:
      return null;
  }
}

type ModalProps = { i: InstanceDetails; onDismiss: () => void };

/** Sends one change to the instance, then refreshes. */
function useChange(i: InstanceDetails, onDismiss: () => void) {
  return async (run: ReturnType<typeof useAction>, body: object, message: string) => {
    const r = await run(() => api(instancePath(i.id), { method: "PATCH", body: JSON.stringify(body) }), message, { inlineError: true });
    if (r.ok) {
      await refreshInstances();
      onDismiss();
    }
    return r;
  };
}

function InstanceTypeModal({ i, onDismiss }: ModalProps) {
  const types = useInstanceTypes();
  const [type, setType] = useState(i.type);
  const change = useChange(i, onDismiss);
  const options = (types.data?.types ?? []).filter((t) => t.architectures.includes(i.architecture)).map(typeOption);
  return (
    <FormModal title="Change instance type" submitLabel="Change" size="large" problem={type === i.type ? "Choose a different instance type." : null} onDismiss={onDismiss} onSubmit={(run) => change(run, { instanceType: type }, `Successfully changed the instance type of ${i.id} to ${type}.`)}>
      <FormField label="Instance ID">{i.id}</FormField>
      <FormField label="Current instance type">{i.type}</FormField>
      <FormField label="New instance type" description={`Only types for the AMI's architecture (${i.architecture}) are listed.`}>
        <Select
          selectedOption={options.find((o) => o.value === type) ?? null}
          options={options}
          filteringType="auto"
          statusType={types.isLoading ? "loading" : "finished"}
          onChange={({ detail }) => setType(detail.selectedOption.value!)}
          ariaLabel="New instance type"
        />
      </FormField>
    </FormModal>
  );
}

function ProtectionModal({ i, onDismiss, kind }: ModalProps & { kind: "termination" | "stop" }) {
  const current = kind === "termination" ? i.terminationProtection : i.stopProtection;
  const [enabled, setEnabled] = useState(current);
  const change = useChange(i, onDismiss);
  const label = kind === "termination" ? "Termination protection" : "Stop protection";
  return (
    <FormModal
      title={`Change ${label.toLowerCase()}`}
      submitLabel="Save"
      onDismiss={onDismiss}
      onSubmit={(run) => change(run, kind === "termination" ? { terminationProtection: enabled } : { stopProtection: enabled }, `Successfully ${enabled ? "enabled" : "disabled"} ${label.toLowerCase()} for ${i.id}.`)}
    >
      <FormField label="Instance ID">{i.id}</FormField>
      <FormField
        label={label}
        description={kind === "termination" ? "Prevents the instance from being terminated from the console, CLI or API." : "Prevents the instance from being stopped (and terminated) from the console, CLI or API."}
      >
        <Checkbox checked={enabled} onChange={({ detail }) => setEnabled(detail.checked)}>
          Enable
        </Checkbox>
      </FormField>
    </FormModal>
  );
}

function ShutdownBehaviorModal({ i, onDismiss }: ModalProps) {
  const [value, setValue] = useState(i.shutdownBehavior);
  const change = useChange(i, onDismiss);
  return (
    <FormModal title="Change shutdown behavior" submitLabel="Save" onDismiss={onDismiss} onSubmit={(run) => change(run, { shutdownBehavior: value }, `Successfully changed the shutdown behavior of ${i.id}.`)}>
      <FormField label="Instance ID">{i.id}</FormField>
      <FormField label="Shutdown behavior" description="What happens when the instance shuts down from inside the operating system.">
        <Select
          selectedOption={{ value, label: value === "stop" ? "Stop" : "Terminate" }}
          options={[
            { value: "stop", label: "Stop" },
            { value: "terminate", label: "Terminate" },
          ]}
          onChange={({ detail }) => setValue(detail.selectedOption.value as "stop" | "terminate")}
          ariaLabel="Shutdown behavior"
        />
      </FormField>
    </FormModal>
  );
}

function UserDataModal({ i, onDismiss }: ModalProps) {
  const [value, setValue] = useState(i.userData);
  const change = useChange(i, onDismiss);
  const stopped = i.state === "stopped";
  return (
    <FormModal
      title="Edit user data"
      submitLabel="Save"
      size="large"
      problem={!stopped ? "Stop the instance to edit its user data." : userDataError(value)}
      onDismiss={onDismiss}
      onSubmit={(run) => change(run, { userData: value }, `Successfully updated the user data of ${i.id}.`)}
    >
      <FormField label="Instance ID">{i.id}</FormField>
      {!stopped && <Alert type="info">You can view the user data now. To change it, stop the instance first.</Alert>}
      <FormField label="New user data" description="Commands or a script that run when the instance starts.">
        <Textarea value={value} rows={12} disabled={!stopped} onChange={({ detail }) => setValue(detail.value)} ariaLabel="User data" />
      </FormField>
    </FormModal>
  );
}

function SecurityGroupsModal({ i, onDismiss }: ModalProps) {
  const groups = useApi<{ groups: SecurityGroup[] }>("/api/ec2/security-groups");
  const [ids, setIds] = useState(i.securityGroups.map((g) => g.id));
  const change = useChange(i, onDismiss);
  const inVpc = (groups.data?.groups ?? []).filter((g) => g.vpcId === i.vpcId);
  const options = inVpc.map((g) => ({ value: g.id, label: g.name, description: g.id }));
  return (
    <FormModal
      title="Change security groups"
      submitLabel="Save"
      size="large"
      problem={ids.length ? null : "An instance needs at least one security group."}
      onDismiss={onDismiss}
      onSubmit={(run) => change(run, { securityGroupIds: ids }, `Successfully changed the security groups of ${i.id}.`)}
    >
      <FormField label="Instance ID">{i.id}</FormField>
      <FormField label="Associated security groups" description={`Security groups in the instance's VPC (${i.vpcId}).`}>
        <Multiselect
          selectedOptions={options.filter((o) => ids.includes(o.value))}
          options={options}
          filteringType="auto"
          statusType={groups.isLoading ? "loading" : "finished"}
          placeholder="Select security groups"
          onChange={({ detail }) => setIds(detail.selectedOptions.map((o) => o.value!))}
          ariaLabel="Security groups"
        />
      </FormField>
    </FormModal>
  );
}

function IamRoleModal({ i, onDismiss }: ModalProps) {
  const profiles = useApi<{ profiles: { name: string; arn: string; roles: string[] }[] }>("/api/ec2/instance-profiles");
  const current = i.iamProfileArn?.split("/").pop() ?? "";
  const [name, setName] = useState(current);
  const change = useChange(i, onDismiss);
  const options: SelectProps.Option[] = [
    { value: "", label: "No IAM role" },
    ...(profiles.data?.profiles ?? []).map((p) => ({ value: p.name, label: p.name, description: p.roles.length ? `Role: ${p.roles.join(", ")}` : "No role" })),
  ];
  return (
    <FormModal
      title="Modify IAM role"
      submitLabel="Update IAM role"
      problem={name === current ? "Choose a different IAM role." : null}
      onDismiss={onDismiss}
      onSubmit={(run) => change(run, { iamProfile: name }, name ? `Successfully attached ${name} to instance ${i.id}.` : `Successfully detached the IAM role from instance ${i.id}.`)}
    >
      <FormField label="Instance ID">{i.id}</FormField>
      <FormField label="IAM role" description="Choose the instance profile that holds the role. Creating an IAM role for EC2 in IAM also creates its instance profile.">
        <Select
          selectedOption={options.find((o) => o.value === name) ?? null}
          options={options}
          statusType={profiles.isLoading ? "loading" : "finished"}
          onChange={({ detail }) => setName(detail.selectedOption.value!)}
          ariaLabel="IAM role"
        />
      </FormField>
    </FormModal>
  );
}

function SystemLogModal({ i, onDismiss }: ModalProps) {
  const { data, isLoading, mutate } = useApi<{ output: string; timestamp?: string }>(instancePath(i.id, "log"));
  return (
    <Modal
      visible
      size="max"
      header={`Get system log: ${i.id}${i.name ? ` (${i.name})` : ""}`}
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="download" disabled={!data?.output} onClick={() => downloadText(`${i.id}.log`, data!.output)}>
              Download
            </Button>
            <Button iconName="refresh" onClick={() => mutate()}>
              Refresh
            </Button>
            <Button variant="primary" onClick={onDismiss}>
              Close
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      {isLoading ? (
        <StatusIndicator type="loading">Loading system log</StatusIndicator>
      ) : data?.output ? (
        <pre style={{ margin: 0, maxHeight: "60vh", overflow: "auto", fontSize: 12, whiteSpace: "pre-wrap" }}>{data.output}</pre>
      ) : (
        <Box color="text-status-inactive">No system log is available yet.</Box>
      )}
    </Modal>
  );
}

function MonitoringModal({ i, onDismiss }: ModalProps) {
  const [enabled, setEnabled] = useState(i.monitoring === "enabled" || i.monitoring === "pending");
  const change = useChange(i, onDismiss);
  return (
    <FormModal title="Manage detailed monitoring" submitLabel="Confirm" onDismiss={onDismiss} onSubmit={(run) => change(run, { monitoring: enabled }, `Successfully ${enabled ? "enabled" : "disabled"} detailed monitoring for ${i.id}.`)}>
      <FormField label="Instance ID">{i.id}</FormField>
      <FormField label="Detailed monitoring" description="Sends metrics to CloudWatch every minute instead of every five minutes.">
        <Checkbox checked={enabled} onChange={({ detail }) => setEnabled(detail.checked)}>
          Enable
        </Checkbox>
      </FormField>
    </FormModal>
  );
}

function MetadataModal({ i, onDismiss }: ModalProps) {
  const [m, setM] = useState({ accessible: i.metadata.endpoint === "enabled", version: i.metadata.tokens === "optional" ? "optional" : "required", hopLimit: String(i.metadata.hopLimit), tags: i.metadata.tags === "enabled" });
  const change = useChange(i, onDismiss);
  const hop = Number(m.hopLimit);
  return (
    <FormModal
      title="Modify instance metadata options"
      submitLabel="Save"
      problem={!Number.isInteger(hop) || hop < 1 || hop > 64 ? "The metadata response hop limit must be between 1 and 64." : null}
      onDismiss={onDismiss}
      onSubmit={(run) => change(run, { metadata: { ...m, hopLimit: hop } }, `Successfully modified the instance metadata options of ${i.id}.`)}
    >
      <FormField label="Instance ID">{i.id}</FormField>
      <FormField label="Instance metadata service">
        <Checkbox checked={m.accessible} onChange={({ detail }) => setM({ ...m, accessible: detail.checked })}>
          Enable
        </Checkbox>
      </FormField>
      <FormField label="IMDSv2">
        <RadioGroup
          value={m.version}
          onChange={({ detail }) => setM({ ...m, version: detail.value })}
          items={[
            { value: "optional", label: "Optional" },
            { value: "required", label: "Required" },
          ]}
        />
      </FormField>
      <FormField label="Metadata response hop limit">
        <Input type="number" value={m.hopLimit} onChange={({ detail }) => setM({ ...m, hopLimit: detail.value })} ariaLabel="Metadata response hop limit" />
      </FormField>
      <FormField label="Allow tags in instance metadata">
        <Checkbox checked={m.tags} onChange={({ detail }) => setM({ ...m, tags: detail.checked })}>
          Allow
        </Checkbox>
      </FormField>
    </FormModal>
  );
}

// ---------- Tags ----------

export function TagsModal({ resourceId, tags, title, onDismiss, onSaved }: { resourceId: string; tags: TagPair[]; title: string; onDismiss: () => void; onSaved: () => Promise<unknown> }) {
  const [value, setValue] = useState(tags);
  return (
    <FormModal
      title={title}
      submitLabel="Save"
      size="large"
      problem={tagsError(value)}
      onDismiss={onDismiss}
      onSubmit={async (run) => {
        const r = await run(() => api(`/api/ec2/tags?id=${encodeURIComponent(resourceId)}`, { method: "PUT", body: JSON.stringify({ tags: value }) }), `Successfully saved the tags of ${resourceId}.`, { inlineError: true });
        if (r.ok) {
          await onSaved();
          onDismiss();
        }
        return r;
      }}
    >
      <Box>A tag is a label you assign to an AWS resource. Each tag has a key and an optional value.</Box>
      <S3TagsEditor tags={value} onChange={setValue} max={MAX_TAGS} />
    </FormModal>
  );
}

export function TagsTable({ tags, onManage }: { tags: TagPair[]; onManage?: () => void }) {
  return (
    <Table
      items={tags}
      header={
        <Header variant="h2" counter={`(${tags.length})`} actions={onManage && <Button onClick={onManage}>Manage tags</Button>}>
          Tags
        </Header>
      }
      columnDefinitions={[
        { id: "key", header: "Key", cell: (t) => t.key },
        { id: "value", header: "Value", cell: (t) => t.value || "-" },
      ]}
      empty={<Box textAlign="center" color="inherit">No tags</Box>}
    />
  );
}

// ---------- Key pairs ----------

export type KeyPairForm = { name: string; type: "rsa" | "ed25519"; format: "pem" | "ppk"; tags: TagPair[] };
export const DEFAULT_KEY_PAIR: KeyPairForm = { name: "", type: "rsa", format: "pem", tags: [] };

/** Name, Key pair type and Private key file format, as on Create key pair. */
export function KeyPairFields({ value: f, set, touched }: { value: KeyPairForm; set: (f: KeyPairForm) => void; touched: boolean }) {
  return (
    <SpaceBetween size="l">
      <FormField label="Name" constraintText="The name can include up to 255 ASCII characters. It can't include leading or trailing spaces." errorText={touched ? keyPairNameError(f.name) : null}>
        <Input value={f.name} placeholder="Enter key pair name" onChange={({ detail }) => set({ ...f, name: detail.value })} ariaLabel="Key pair name" />
      </FormField>
      <FormField label="Key pair type">
        <RadioGroup
          value={f.type}
          onChange={({ detail }) => set({ ...f, type: detail.value as KeyPairForm["type"] })}
          items={[
            { value: "rsa", label: "RSA", description: "RSA encrypted private and public key pair" },
            { value: "ed25519", label: "ED25519", description: "ED25519 encrypted private and public key pair" },
          ]}
        />
      </FormField>
      <FormField label="Private key file format">
        <RadioGroup
          value={f.format}
          onChange={({ detail }) => set({ ...f, format: detail.value as KeyPairForm["format"] })}
          items={[
            { value: "pem", label: ".pem", description: "For use with OpenSSH" },
            { value: "ppk", label: ".ppk", description: "For use with PuTTY" },
          ]}
        />
      </FormField>
    </SpaceBetween>
  );
}

/** Creates the key pair and downloads its private key: the only chance to save it. */
export async function createKeyPair(run: ReturnType<typeof useAction>, f: KeyPairForm, successPath?: string) {
  const r = await run(
    () => api<{ name: string; material: string }>("/api/ec2/key-pairs", { method: "POST", body: JSON.stringify(f) }),
    `Successfully created key pair ${f.name}.`,
    { inlineError: true, successPath },
  );
  if (r.ok) {
    downloadText(`${f.name}.${f.format}`, r.value.material);
    await invalidate("/api/ec2/key-pairs");
  }
  return r;
}

export function CreateKeyPairModal({ onDismiss, onCreated }: { onDismiss: () => void; onCreated: (name: string) => void }) {
  const [f, setF] = useState(DEFAULT_KEY_PAIR);
  const [touched, setTouched] = useState(false);
  return (
    <FormModal
      title="Create key pair"
      submitLabel="Create key pair"
      problem={keyPairNameError(f.name)}
      onDismiss={onDismiss}
      onSubmit={async (run) => {
        setTouched(true);
        const r = await createKeyPair(run, f);
        if (r.ok) onCreated(f.name);
        return r;
      }}
    >
      <Alert type="info">Key pairs let you connect to your instance securely. Store the private key file in a secure and accessible place: you can download it only now.</Alert>
      <KeyPairFields value={f} set={setF} touched={touched} />
    </FormModal>
  );
}

// ---------- Security group rules ----------

/** A read-only rules table, as on the Inbound rules and Outbound rules tabs. */
export function RulesTable({ rules, direction, header, groupName }: { rules: SgRule[]; direction: Direction; header?: React.ReactNode; groupName?: string }) {
  return (
    <Table
      items={rules}
      header={header}
      variant={header ? "container" : "embedded"}
      columnDefinitions={[
        ...(groupName ? [{ id: "group", header: "Security group", cell: () => groupName }] : []),
        { id: "id", header: "Security group rule ID", cell: (r) => r.id },
        { id: "type", header: "Type", cell: (r) => ruleTypeOf(r).label },
        { id: "protocol", header: "Protocol", cell: (r) => protocolLabel(r.protocol) },
        { id: "port", header: "Port range", cell: (r) => portLabel(r) },
        { id: "peer", header: direction === "inbound" ? "Source" : "Destination", cell: (r) => r.peer.value },
        { id: "description", header: "Description", cell: (r) => r.description || "-" },
      ]}
      empty={<Box textAlign="center" color="inherit">No security group rules found</Box>}
    />
  );
}

type PeerChoice = "custom" | "anywhere4" | "anywhere6" | "myip";

/** The rule editor's columns: rule ID, Type, Protocol, Port range, Source type, Source, Description, Delete. */
const RULE_GRID: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "minmax(140px, 1fr) minmax(150px, 1.2fr) 60px minmax(90px, 0.7fr) minmax(140px, 1fr) minmax(170px, 1.3fr) minmax(130px, 1fr) auto",
  gap: 12,
  alignItems: "start",
};

function RuleRow({ rule: r, direction, onChange, onRemove, groups }: { rule: SgRule; direction: Direction; onChange: (r: SgRule) => void; onRemove: () => void; groups: SecurityGroup[] }) {
  const type = ruleTypeOf(r);
  const [ports, setPorts] = useState(portLabel(r).replace(/ /g, ""));
  const fixed = Boolean(RULE_TYPES.find((t) => t.id === type.id)?.ports);
  const choice: PeerChoice = r.peer.value === "0.0.0.0/0" ? "anywhere4" : r.peer.value === "::/0" ? "anywhere6" : r.peer.value === "127.0.0.1/32" ? "myip" : "custom";
  const setPeer = (value: string) => onChange({ ...r, peer: peerOf(value) ?? { kind: "cidr4", value } });
  const peerOptions: SelectProps.Option[] = [
    { value: "custom", label: "Custom" },
    { value: "anywhere4", label: "Anywhere-IPv4" },
    { value: "anywhere6", label: "Anywhere-IPv6" },
    { value: "myip", label: "My IP" },
  ];
  const typeOptions = RULE_TYPES.map((t) => ({ value: t.id, label: t.label }));
  const groupOptions = groups.map((g) => ({ value: g.id, label: g.id, description: g.name }));
  const exposed = direction === "inbound" && (choice === "anywhere4" || choice === "anywhere6") && (type.id === "ssh" || type.id === "rdp");
  return (
    <SpaceBetween size="xxs">
      <div style={RULE_GRID}>
        <Box fontSize="body-s" color="text-status-inactive" padding={{ top: "xs" }}>
          {r.id || "-"}
        </Box>
        <Select
          selectedOption={typeOptions.find((o) => o.value === type.id) ?? { value: type.id, label: type.label }}
          options={typeOptions}
          filteringType="auto"
          ariaLabel="Type"
          onChange={({ detail }) => {
            const t = RULE_TYPES.find((x) => x.id === detail.selectedOption.value)!;
            const next = { ...r, protocol: t.protocol, from: t.ports?.[0] ?? (t.protocol === "icmp" ? -1 : 0), to: t.ports?.[1] ?? (t.protocol === "icmp" ? -1 : 0) };
            setPorts(t.ports ? portLabel(next) : "");
            onChange(next);
          }}
        />
        <Box padding={{ top: "xs" }}>{protocolLabel(r.protocol)}</Box>
        <Input
          value={fixed ? portLabel(r) : ports}
          disabled={fixed}
          placeholder={r.protocol === "icmp" ? "Type" : "0"}
          ariaLabel="Port range"
          onChange={({ detail }) => {
            setPorts(detail.value);
            const p = r.protocol === "icmp" ? (/^\d+$/.test(detail.value) ? ([Number(detail.value), -1] as [number, number]) : null) : parsePorts(detail.value);
            onChange({ ...r, from: p ? p[0] : NaN, to: p ? p[1] : NaN });
          }}
        />
        <Select
          selectedOption={peerOptions.find((o) => o.value === choice)!}
          options={peerOptions}
          ariaLabel={direction === "inbound" ? "Source type" : "Destination type"}
          onChange={({ detail }) => {
            const v = detail.selectedOption.value as PeerChoice;
            setPeer(v === "anywhere4" ? "0.0.0.0/0" : v === "anywhere6" ? "::/0" : v === "myip" ? "127.0.0.1/32" : "");
          }}
        />
        {choice === "custom" ? (
          <Autosuggest
            value={r.peer.value}
            options={groupOptions}
            placeholder="CIDR, security group or prefix list"
            enteredTextLabel={(v) => `Use: "${v}"`}
            ariaLabel={direction === "inbound" ? "Source" : "Destination"}
            onChange={({ detail }) => setPeer(detail.value.trim())}
          />
        ) : (
          <Input value={r.peer.value} disabled ariaLabel={direction === "inbound" ? "Source" : "Destination"} />
        )}
        <Input value={r.description} ariaLabel="Description" onChange={({ detail }) => onChange({ ...r, description: detail.value })} />
        <Button onClick={onRemove}>Delete</Button>
      </div>
      {exposed && <Alert type="warning">Rules with source of {r.peer.value} allow all IP addresses to access your instance. Allow only known IP addresses.</Alert>}
    </SpaceBetween>
  );
}

/** The rule list of Create security group and Edit inbound/outbound rules. */
export function RulesEditor({ rules, direction, onChange, touched }: { rules: SgRule[]; direction: Direction; onChange: (rules: SgRule[]) => void; touched: boolean }) {
  const groups = useApi<{ groups: SecurityGroup[] }>("/api/ec2/security-groups");
  const [keys, setKeys] = useState(() => rules.map((_, i) => i));
  const [next, setNext] = useState(rules.length);
  const error = touched ? rulesError(rules, direction) : null;
  const heads = ["Security group rule ID", "Type", "Protocol", "Port range", direction === "inbound" ? "Source type" : "Destination type", direction === "inbound" ? "Source" : "Destination", "Description - optional", ""];
  return (
    <SpaceBetween size="m">
      {rules.length > 0 && (
        <div style={RULE_GRID}>
          {heads.map((h, i) => (
            <Box key={i} variant="awsui-key-label">
              {h}
            </Box>
          ))}
        </div>
      )}
      {rules.map((r, i) => (
        <RuleRow
          key={keys[i]}
          rule={r}
          direction={direction}
          groups={groups.data?.groups ?? []}
          onChange={(nr) => onChange(rules.map((x, j) => (j === i ? nr : x)))}
          onRemove={() => {
            onChange(rules.filter((_, j) => j !== i));
            setKeys(keys.filter((_, j) => j !== i));
          }}
        />
      ))}
      {rules.length === 0 && <Box color="text-status-inactive">This security group has no {direction} rules.</Box>}
      <div>
        <Button
          onClick={() => {
            onChange([...rules, newRule("custom-tcp", direction === "outbound" ? { kind: "cidr4", value: "0.0.0.0/0" } : { kind: "cidr4", value: "" })]);
            setKeys([...keys, next]);
            setNext(next + 1);
          }}
        >
          Add rule
        </Button>
      </div>
      {error && <StatusIndicator type="error">{error}</StatusIndicator>}
    </SpaceBetween>
  );
}

// ---------- Delete security groups ----------

export function DeleteGroupsModal({ groups, onDismiss, onDone }: { groups: readonly SecurityGroup[]; onDismiss: () => void; onDone: () => void }) {
  const run = useAction();
  const { flash } = usePageChrome();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ id: string; message: string }[]>([]);
  const defaults = groups.filter((g) => g.name === "default");
  return (
    <Modal
      visible
      header="Delete security groups"
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={defaults.length === groups.length}
              onClick={async () => {
                setBusy(true);
                const ids = groups.filter((g) => g.name !== "default").map((g) => g.id);
                const r = await run(() => api<{ failed: { id: string; message: string }[] }>("/api/ec2/security-groups", { method: "DELETE", body: JSON.stringify({ ids }) }), undefined, { inlineError: true });
                setBusy(false);
                await refreshGroups();
                await invalidate("/api/ec2/dashboard");
                if (r.ok && r.value.failed.length) setFailed(r.value.failed);
                else if (r.ok) {
                  flash({ type: "success", content: `Successfully deleted ${ids.length} security group${ids.length > 1 ? "s" : ""}: ${ids.join(", ")}` }, { path: "/ec2/security-groups" });
                  onDone();
                }
              }}
            >
              Delete
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box>Delete the following security groups? Deleting a security group can&apos;t be undone.</Box>
        <Table
          variant="embedded"
          items={[...groups]}
          columnDefinitions={[
            { id: "id", header: "Security group ID", cell: (g) => g.id },
            { id: "name", header: "Security group name", cell: (g) => g.name },
            {
              id: "status",
              header: "Status",
              cell: (g) => {
                const f = failed.find((x) => x.id === g.id);
                if (g.name === "default") return <StatusIndicator type="warning">A VPC&apos;s default security group can&apos;t be deleted</StatusIndicator>;
                return f ? <StatusIndicator type="error">{f.message}</StatusIndicator> : "-";
              },
            },
          ]}
        />
        {failed.length > 0 && <Alert type="error">Some security groups couldn&apos;t be deleted. A group that an instance (or another group&apos;s rule) uses can&apos;t be deleted until you remove it from there.</Alert>}
      </SpaceBetween>
    </Modal>
  );
}
