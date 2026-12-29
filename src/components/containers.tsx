"use client";

import { useState } from "react";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import Multiselect from "@cloudscape-design/components/multiselect";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import CodeBlock from "@/components/CodeBlock";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { tagsError, type SecurityGroup, type Subnet, type Vpc } from "@/lib/ec2";
import {
  ecrImageTagError,
  ecsStatusIndicator,
  type EcrPushCommands,
  type EcsTaskDefRevisionItem,
  type TagPair,
} from "@/lib/containers";

// ---------- Breadcrumbs & Navigation Helpers ----------

export function ecrCrumbs(...pages: { text: string; href: string }[]) {
  return [{ text: "Amazon ECR", href: "/ecr" }, ...pages];
}

export function ecsCrumbs(section?: "clusters" | "task-definitions", ...pages: { text: string; href: string }[]) {
  return [
    { text: "Amazon ECS", href: "/ecs" },
    ...(section === "task-definitions" ? [{ text: "Task definitions", href: "/ecs/task-definitions" }] : []),
    ...pages,
  ];
}

export const ecrRepoHref = (name: string, tab?: string) =>
  `/ecr/repository?name=${encodeURIComponent(name)}${tab ? `&tab=${tab}` : ""}`;

export const ecsClusterHref = (name: string, tab?: string) =>
  `/ecs/clusters/cluster?name=${encodeURIComponent(name)}${tab ? `&tab=${tab}` : ""}`;

export const ecsTaskDefFamilyHref = (family: string) =>
  `/ecs/task-definitions/family?family=${encodeURIComponent(family)}`;

export const ecsTaskDefHref = (id: string, tab?: string) =>
  `/ecs/task-definitions/revision?id=${encodeURIComponent(id)}${tab ? `&tab=${tab}` : ""}`;

export const ecsServiceHref = (cluster: string, service: string, tab?: string) =>
  `/ecs/services/service?cluster=${encodeURIComponent(cluster)}&service=${encodeURIComponent(service)}${tab ? `&tab=${tab}` : ""}`;

export const logGroupHref = (name: string) => `/logs/groups/details?name=${encodeURIComponent(name)}`;

export const iamRoleHref = (arn: string) => {
  const name = arn.includes("/") ? arn.slice(arn.lastIndexOf("/") + 1) : arn;
  return `/iam/roles/details/${encodeURIComponent(name)}`;
};

export async function refreshContainers() {
  await Promise.all([
    invalidate("/api/ecr/repositories"),
    invalidate("/api/ecr/repository"),
    invalidate("/api/ecs/clusters"),
    invalidate("/api/ecs/cluster"),
    invalidate("/api/ecs/task-definitions"),
    invalidate("/api/ecs/task-definition"),
    invalidate("/api/ecs/service"),
    invalidate("/api/ec2/target-group"),
    invalidate("/api/overview"),
  ]);
}

export const copyable = (v?: string | number) =>
  v !== undefined && v !== "" ? (
    <CopyToClipboard variant="inline" textToCopy={String(v)} copySuccessText="Copied" copyErrorText="Couldn't copy" />
  ) : (
    "-"
  );

export function EcsStatusIndicator({ status }: { status: string }) {
  const s = ecsStatusIndicator(status);
  return <StatusIndicator type={s.type}>{s.label}</StatusIndicator>;
}

// ---------- ECR Modals ----------

export function ViewPushCommandsModal(props: {
  name: string;
  commands: EcrPushCommands;
  onDismiss: () => void;
}) {
  return (
    <Modal
      visible
      size="large"
      header={`Push commands for ${props.name}`}
      onDismiss={props.onDismiss}
      footer={
        <Box float="right">
          <Button variant="primary" onClick={props.onDismiss}>
            Close
          </Button>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box color="text-body-secondary">
          Authenticate Docker with this local emulator&apos;s ECR registry, then build, tag, and push your image. Or use <b>Push sample image</b> directly from Port9297 without Docker installed.
        </Box>
        <CodeBlock label="1. Retrieve an authentication token and authenticate Docker" code={props.commands.login} />
        <CodeBlock label="2. Build your Docker image" code={props.commands.build} />
        <CodeBlock label="3. Tag your image" code={props.commands.tag} />
        <CodeBlock label="4. Push this image to your ECR repository" code={props.commands.push} />
      </SpaceBetween>
    </Modal>
  );
}

export function PushSampleImageModal(props: {
  repositoryName: string;
  onDismiss: () => void;
  onDone: () => void;
}) {
  const [imageTag, setImageTag] = useState("v1.0.0");
  const [architecture, setArchitecture] = useState<"amd64" | "arm64">("amd64");
  const [exposedPort, setExposedPort] = useState(8080);
  const [label, setLabel] = useState("");

  const portErr = !Number.isInteger(exposedPort) || exposedPort < 1 || exposedPort > 65535 ? "Port must be between 1 and 65535." : null;
  const problem = ecrImageTagError(imageTag.trim()) || portErr;

  return (
    <FormModal
      title={`Push sample OCI image to ${props.repositoryName}`}
      submitLabel="Push image"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api<{ digest: string; imageTag: string }>("/api/ecr/repository", {
              method: "POST",
              body: JSON.stringify({
                action: "push-sample",
                name: props.repositoryName,
                imageTag: imageTag.trim(),
                architecture,
                exposedPort,
                label: label.trim() || undefined,
              }),
            }),
          (r) => `Pushed ${props.repositoryName}:${r.imageTag} (${r.digest.slice(0, 19)}…).`,
          { inlineError: true },
        );
        if (res.ok) {
          await refreshContainers();
          props.onDone();
        }
        return res;
      }}
    >
      <Box color="text-body-secondary">
        Uploads real OCI config and layer blobs through <code>InitiateLayerUpload</code>, <code>UploadLayerPart</code>, <code>CompleteLayerUpload</code>, and <code>PutImage</code> so you can deploy this repository URI in Amazon ECS right away.
      </Box>
      <ColumnLayout columns={3}>
        <FormField label="Image tag">
          <Input value={imageTag} placeholder="latest" onChange={({ detail }) => setImageTag(detail.value)} />
        </FormField>
        <FormField label="Architecture">
          <Select
            selectedOption={{ value: architecture, label: architecture }}
            options={[
              { value: "amd64", label: "linux/amd64" },
              { value: "arm64", label: "linux/arm64" },
            ]}
            onChange={({ detail }) => setArchitecture(detail.selectedOption.value === "arm64" ? "arm64" : "amd64")}
          />
        </FormField>
        <FormField label="Exposed port">
          <Input type="number" value={String(exposedPort)} onChange={({ detail }) => setExposedPort(Number(detail.value))} />
        </FormField>
      </ColumnLayout>
      <FormField label="Release note / label (optional)">
        <Input value={label} placeholder="Initial build" onChange={({ detail }) => setLabel(detail.value)} />
      </FormField>
    </FormModal>
  );
}

// ---------- ECS Run Task Modal ----------

export function RunTaskModal(props: {
  clusterName: string;
  defaultTaskDef?: string;
  onDismiss: () => void;
  onDone: () => void;
}) {
  const { data: tdData } = useApi<{ revisions: EcsTaskDefRevisionItem[] }>("/api/ecs/task-definitions");
  const { data: net } = useApi<{ vpcs: Vpc[]; subnets: Subnet[] }>("/api/ec2/network");
  const { data: sgData } = useApi<{ groups: SecurityGroup[] }>("/api/ec2/security-groups");

  const [taskDef, setTaskDef] = useState(props.defaultTaskDef ?? "");
  const [count, setCount] = useState(1);
  const [vpcId, setVpcId] = useState("");
  const [subnetIds, setSubnetIds] = useState<string[]>([]);
  const [sgIds, setSgIds] = useState<string[]>([]);
  const [assignPublicIp, setAssignPublicIp] = useState(true);

  const revisions = tdData?.revisions ?? [];
  const activeTaskDef = taskDef || revisions[0]?.arn || "";
  const vpcs = net?.vpcs ?? [];
  const activeVpcId = vpcId || vpcs.find((v) => v.isDefault)?.id || vpcs[0]?.id || "";
  const vpcSubnets = (net?.subnets ?? []).filter((s) => s.vpcId === activeVpcId);
  const effectiveSubnets = subnetIds.length ? subnetIds : vpcSubnets[0] ? [vpcSubnets[0].id] : [];
  const vpcSgs = (sgData?.groups ?? []).filter((g) => g.vpcId === activeVpcId);

  const problem =
    (!activeTaskDef ? "Select a task definition (register one first if none exist)." : null) ||
    (!effectiveSubnets.length ? "Select at least one subnet." : null) ||
    (!Number.isInteger(count) || count < 1 || count > 10 ? "Desired tasks must be between 1 and 10." : null);

  const tdOptions = revisions.map((r) => ({ value: r.arn, label: `${r.family}:${r.revision}` }));
  const subnetOptions = vpcSubnets.map((s) => ({ value: s.id, label: `${s.az} — ${s.id}`, description: s.cidr }));
  const sgOptions = vpcSgs.map((g) => ({ value: g.id, label: `${g.name} (${g.id})`, description: g.description }));

  return (
    <FormModal
      title={`Run new task in ${props.clusterName}`}
      submitLabel="Run task"
      size="large"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api<{ taskArns: string[] }>("/api/ecs/tasks", {
              method: "POST",
              body: JSON.stringify({
                action: "run",
                cluster: props.clusterName,
                taskDefinition: activeTaskDef,
                count,
                subnetIds: effectiveSubnets,
                securityGroupIds: sgIds,
                assignPublicIp,
              }),
            }),
          (r) => `Started ${r.taskArns.length} Fargate task(s) in ${props.clusterName}.`,
          { inlineError: true },
        );
        if (res.ok) {
          await refreshContainers();
          props.onDone();
        }
        return res;
      }}
    >
      <ColumnLayout columns={2}>
        <FormField label="Task definition">
          <Select
            selectedOption={tdOptions.find((o) => o.value === activeTaskDef || o.label === activeTaskDef) ?? null}
            options={tdOptions}
            placeholder="Select task definition"
            empty="No active task definitions"
            onChange={({ detail }) => setTaskDef(detail.selectedOption.value ?? "")}
          />
        </FormField>
        <FormField label="Desired tasks (1–10)">
          <Input type="number" value={String(count)} onChange={({ detail }) => setCount(Number(detail.value))} />
        </FormField>
      </ColumnLayout>

      <FormField label="VPC">
        <Select
          selectedOption={
            vpcs.find((v) => v.id === activeVpcId)
              ? { value: activeVpcId, label: `${activeVpcId} (${vpcs.find((v) => v.id === activeVpcId)!.cidr})` }
              : null
          }
          options={vpcs.map((v) => ({ value: v.id, label: `${v.id} (${v.cidr})${v.isDefault ? " · default" : ""}` }))}
          onChange={({ detail }) => {
            setVpcId(detail.selectedOption.value ?? "");
            setSubnetIds([]);
            setSgIds([]);
          }}
        />
      </FormField>

      <FormField label="Subnets">
        <Multiselect
          selectedOptions={subnetOptions.filter((o) => effectiveSubnets.includes(o.value))}
          options={subnetOptions}
          onChange={({ detail }) => setSubnetIds(detail.selectedOptions.map((o) => o.value!).filter(Boolean))}
        />
      </FormField>

      <FormField label="Security groups (optional)">
        <Multiselect
          selectedOptions={sgOptions.filter((o) => sgIds.includes(o.value))}
          options={sgOptions}
          placeholder="Default VPC security group"
          onChange={({ detail }) => setSgIds(detail.selectedOptions.map((o) => o.value!).filter(Boolean))}
        />
      </FormField>

      <Checkbox checked={assignPublicIp} onChange={({ detail }) => setAssignPublicIp(detail.checked)}>
        Auto-assign public IP
      </Checkbox>
    </FormModal>
  );
}

// ---------- Shared Tags Tab ----------

export function ContainersTagsTab(props: {
  endpoint: "/api/ecr/repository" | "/api/ecs/cluster";
  name: string;
  tags: TagPair[];
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<TagPair[]>(props.tags);

  return (
    <>
      <Table
        items={props.tags}
        trackBy="key"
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
              () =>
                api(props.endpoint, {
                  method: "PATCH",
                  body: JSON.stringify({ name: props.name, kind: "tags", tags: draft }),
                }),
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
