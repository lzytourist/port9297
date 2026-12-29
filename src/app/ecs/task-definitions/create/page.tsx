"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { ConsoleLink } from "@/components/ConsoleLink";
import { ecsCrumbs, ecsTaskDefHref, refreshContainers } from "@/components/containers";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { tagsError } from "@/lib/ec2";
import {
  ecsContainersError,
  ecsFamilyNameError,
  FARGATE_CPU_MEMORY,
  type EcrRepositorySummary,
  type EcsContainerDef,
  type EcsTaskDefinitionDetails,
  type TagPair,
} from "@/lib/containers";

export default function CreateTaskDefinitionPage() {
  return (
    <Suspense>
      <CreateTaskDefinitionLoader />
    </Suspense>
  );
}

function CreateTaskDefinitionLoader() {
  const params = useSearchParams();
  const familyParam = params.get("family") ?? "";
  const imageParam = params.get("image") ?? "";
  const { data: existing, isLoading } = useApi<EcsTaskDefinitionDetails>(
    familyParam ? `/api/ecs/task-definition?id=${encodeURIComponent(familyParam)}` : null,
  );
  if (familyParam && isLoading) return <StatusIndicator type="loading">Loading latest revision</StatusIndicator>;
  return (
    <CreateTaskDefinitionForm
      key={`${familyParam}:${existing?.revision ?? 0}:${imageParam}`}
      initialFamily={familyParam}
      initialImage={imageParam}
      existing={existing}
    />
  );
}

interface DraftContainer {
  name: string;
  image: string;
  essential: boolean;
  port: string;
  envText: string;
  enableLogs: boolean;
}

function toDraft(c: EcsContainerDef): DraftContainer {
  return {
    name: c.name,
    image: c.image,
    essential: c.essential,
    port: c.portMappings[0] ? String(c.portMappings[0].containerPort) : "",
    envText: c.environment.map((e) => `${e.name}=${e.value}`).join("\n"),
    enableLogs: Boolean(c.logGroup),
  };
}

function CreateTaskDefinitionForm(props: {
  initialFamily: string;
  initialImage: string;
  existing?: EcsTaskDefinitionDetails;
}) {
  useBreadcrumbs(
    ecsCrumbs("task-definitions", {
      text: props.initialFamily ? `Create new revision (${props.initialFamily})` : "Create new task definition",
      href: "/ecs/task-definitions/create",
    }),
  );
  const router = useRouter();
  const run = useAction();

  const { data: reposData } = useApi<{ repositories: EcrRepositorySummary[] }>("/api/ecr/repositories");
  const { data: rolesData } = useApi<{ roles: { name: string; arn: string }[] }>("/api/iam/roles");

  const [family, setFamily] = useState(props.existing?.family ?? props.initialFamily);
  const [cpu, setCpu] = useState(props.existing?.cpu || "256");
  const [memory, setMemory] = useState(props.existing?.memory || "512");
  const [execRoleMode, setExecRoleMode] = useState<"auto" | "existing">(props.existing?.executionRoleArn ? "existing" : "auto");
  const [execRoleArn, setExecRoleArn] = useState(props.existing?.executionRoleArn ?? "");
  const [taskRoleArn, setTaskRoleArn] = useState(props.existing?.taskRoleArn ?? "");
  const [containers, setContainers] = useState<DraftContainer[]>(
    props.existing?.containers.length
      ? props.existing.containers.map(toDraft)
      : [
          {
            name: "app",
            image: props.initialImage || "public.ecr.aws/nginx/nginx:latest",
            essential: true,
            port: "8080",
            envText: "NODE_ENV=production",
            enableLogs: true,
          },
        ],
  );
  const [tags, setTags] = useState<TagPair[]>(props.existing?.tags ?? []);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const cpuEntry = FARGATE_CPU_MEMORY.find((c) => c.cpu === cpu) ?? FARGATE_CPU_MEMORY[0];
  const validMemory = cpuEntry.memoryOptions.some((m) => m.value === memory) ? memory : cpuEntry.memoryOptions[0].value;
  const roles = rolesData?.roles ?? [];
  const activeExecRole = execRoleArn || roles[0]?.arn || "";
  const repos = reposData?.repositories ?? [];

  const parsedContainers: EcsContainerDef[] = containers.map((c) => {
    const portNum = Number(c.port);
    const environment = c.envText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const eq = line.indexOf("=");
        return eq >= 0 ? { name: line.slice(0, eq).trim(), value: line.slice(eq + 1) } : { name: line, value: "" };
      })
      .filter((e) => Boolean(e.name));
    return {
      name: c.name.trim(),
      image: c.image.trim(),
      essential: c.essential,
      portMappings: c.port.trim() ? [{ containerPort: portNum, protocol: "tcp" }] : [],
      environment,
      logGroup: c.enableLogs && family.trim() ? `/ecs/${family.trim()}` : undefined,
      logStreamPrefix: c.enableLogs ? c.name.trim() || "ecs" : undefined,
    };
  });

  const problem =
    ecsFamilyNameError(family.trim()) ||
    ecsContainersError(parsedContainers) ||
    (execRoleMode === "existing" && !activeExecRole ? "Choose an execution role or use automatic role creation." : null) ||
    tagsError(tags);

  function updateContainer(idx: number, patch: Partial<DraftContainer>) {
    setContainers((prev) => prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  }

  async function onSubmit() {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    setError(null);
    const res = await run(
      () =>
        api<{ id: string }>("/api/ecs/task-definitions", {
          method: "POST",
          body: JSON.stringify({
            family: family.trim(),
            cpu,
            memory: validMemory,
            executionRoleArn: execRoleMode === "auto" ? "auto" : activeExecRole,
            taskRoleArn: taskRoleArn || undefined,
            containers: parsedContainers,
            tags,
          }),
        }),
      (r) => `Registered task definition ${r.id}.`,
      { inlineError: true, successPath: "/ecs/task-definitions/revision" },
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    await refreshContainers();
    router.push(ecsTaskDefHref(res.value.id));
  }

  return (
    <Form
      header={
        <Header variant="h1">
          {props.initialFamily ? `Create new revision of ${props.initialFamily}` : "Create new task definition"}
        </Header>
      }
      errorText={touched && problem ? problem : undefined}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/ecs/task-definitions")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void onSubmit()}>
            Create
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={error} />

        <Container header={<Header variant="h2">Task definition configuration</Header>}>
          <SpaceBetween size="m">
            <FormField
              label="Task definition family"
              constraintText="Up to 255 letters, digits, hyphens (-), and underscores (_)."
              errorText={touched ? (ecsFamilyNameError(family.trim()) ?? undefined) : undefined}
            >
              <Input value={family} placeholder="web-api" onChange={({ detail }) => setFamily(detail.value)} />
            </FormField>

            <ColumnLayout columns={2}>
              <FormField label="CPU (AWS Fargate)">
                <Select
                  selectedOption={{ value: cpuEntry.cpu, label: cpuEntry.label }}
                  options={FARGATE_CPU_MEMORY.map((c) => ({ value: c.cpu, label: c.label }))}
                  onChange={({ detail }) => {
                    const nextCpu = detail.selectedOption.value ?? "256";
                    setCpu(nextCpu);
                    const nextEntry = FARGATE_CPU_MEMORY.find((c) => c.cpu === nextCpu) ?? FARGATE_CPU_MEMORY[0];
                    if (!nextEntry.memoryOptions.some((m) => m.value === memory)) {
                      setMemory(nextEntry.memoryOptions[0].value);
                    }
                  }}
                />
              </FormField>
              <FormField label="Memory">
                <Select
                  selectedOption={
                    cpuEntry.memoryOptions.find((m) => m.value === validMemory) ?? cpuEntry.memoryOptions[0]
                  }
                  options={[...cpuEntry.memoryOptions]}
                  onChange={({ detail }) => setMemory(detail.selectedOption.value ?? validMemory)}
                />
              </FormField>
            </ColumnLayout>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Task roles</Header>}>
          <SpaceBetween size="m">
            <FormField label="Task execution role" description="Required by Fargate to pull ECR images and write awslogs to CloudWatch Logs.">
              <RadioGroup
                value={execRoleMode}
                onChange={({ detail }) => setExecRoleMode(detail.value === "existing" ? "existing" : "auto")}
                items={[
                  {
                    value: "auto",
                    label: "Create or use ecsTaskExecutionRole automatically (Recommended)",
                  },
                  {
                    value: "existing",
                    label: "Choose an existing IAM role",
                  },
                ]}
              />
            </FormField>
            {execRoleMode === "existing" && (
              <FormField label="Execution IAM role">
                <Select
                  selectedOption={
                    roles.find((r) => r.arn === activeExecRole)
                      ? { value: activeExecRole, label: roles.find((r) => r.arn === activeExecRole)!.name }
                      : activeExecRole
                        ? { value: activeExecRole, label: activeExecRole }
                        : null
                  }
                  options={roles.map((r) => ({ value: r.arn, label: r.name, description: r.arn }))}
                  onChange={({ detail }) => setExecRoleArn(detail.selectedOption.value ?? "")}
                />
              </FormField>
            )}
            <FormField label="Task role — optional" description="IAM role assumed by application code inside the container.">
              <Select
                selectedOption={
                  taskRoleArn
                    ? { value: taskRoleArn, label: roles.find((r) => r.arn === taskRoleArn)?.name ?? taskRoleArn }
                    : { value: "", label: "None" }
                }
                options={[{ value: "", label: "None" }, ...roles.map((r) => ({ value: r.arn, label: r.name, description: r.arn }))]}
                onChange={({ detail }) => setTaskRoleArn(detail.selectedOption.value ?? "")}
              />
            </FormField>
          </SpaceBetween>
        </Container>

        <Container
          header={
            <Header
              variant="h2"
              counter={`(${containers.length})`}
              actions={
                <Button
                  onClick={() =>
                    setContainers((prev) => [
                      ...prev,
                      {
                        name: `sidecar-${prev.length + 1}`,
                        image: "public.ecr.aws/nginx/nginx:latest",
                        essential: false,
                        port: "",
                        envText: "",
                        enableLogs: true,
                      },
                    ])
                  }
                >
                  Add container
                </Button>
              }
            >
              Container definitions
            </Header>
          }
        >
          <SpaceBetween size="l">
            {containers.map((c, idx) => (
              <Container
                key={idx}
                header={
                  <Header
                    variant="h3"
                    actions={
                      containers.length > 1 ? (
                        <Button onClick={() => setContainers((prev) => prev.filter((_, i) => i !== idx))}>Remove</Button>
                      ) : undefined
                    }
                  >
                    Container {idx + 1}
                  </Header>
                }
              >
                <SpaceBetween size="m">
                  <ColumnLayout columns={3}>
                    <FormField label="Container name">
                      <Input value={c.name} placeholder="api" onChange={({ detail }) => updateContainer(idx, { name: detail.value })} />
                    </FormField>
                    <FormField
                      label="Image URI"
                      description={
                        repos.length ? (
                          <ConsoleLink href="/ecr">Browse ECR repositories</ConsoleLink>
                        ) : (
                          "ECR URI or public image"
                        )
                      }
                    >
                      <Input
                        value={c.image}
                        placeholder="000000000000.dkr.ecr.us-east-1.localhost/web/api:latest"
                        onChange={({ detail }) => updateContainer(idx, { image: detail.value })}
                      />
                    </FormField>
                    <FormField label="Container port (TCP)">
                      <Input
                        type="number"
                        value={c.port}
                        placeholder="8080"
                        onChange={({ detail }) => updateContainer(idx, { port: detail.value })}
                      />
                    </FormField>
                  </ColumnLayout>

                  {repos.length > 0 && (
                    <FormField label="Quick-fill from local ECR repository">
                      <Select
                        selectedOption={null}
                        placeholder="Insert an ECR repository URI..."
                        options={repos.map((r) => ({ value: `${r.uri}:latest`, label: `${r.name}:latest`, description: r.uri }))}
                        onChange={({ detail }) =>
                          detail.selectedOption.value && updateContainer(idx, { image: detail.selectedOption.value })
                        }
                      />
                    </FormField>
                  )}

                  <FormField label="Environment variables (KEY=VALUE, one per line)">
                    <Input
                      value={c.envText}
                      placeholder="NODE_ENV=production"
                      onChange={({ detail }) => updateContainer(idx, { envText: detail.value })}
                    />
                  </FormField>

                  <SpaceBetween direction="horizontal" size="l">
                    <Checkbox checked={c.essential} onChange={({ detail }) => updateContainer(idx, { essential: detail.checked })}>
                      Essential container
                    </Checkbox>
                    <Checkbox checked={c.enableLogs} onChange={({ detail }) => updateContainer(idx, { enableLogs: detail.checked })}>
                      Log collection via CloudWatch Logs ({family.trim() ? `/ecs/${family.trim()}` : "/ecs/<family>"})
                    </Checkbox>
                  </SpaceBetween>
                </SpaceBetween>
              </Container>
            ))}
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Tags — optional</Header>}>
          <Box color="text-body-secondary" margin={{ bottom: "s" }}>
            Attach metadata tags to this task definition revision.
          </Box>
          <S3TagsEditor tags={tags} onChange={setTags} max={50} />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
