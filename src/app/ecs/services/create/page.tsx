"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Multiselect from "@cloudscape-design/components/multiselect";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { ConsoleLink } from "@/components/ConsoleLink";
import {
  ecsClusterHref,
  ecsCrumbs,
  ecsServiceHref,
  refreshContainers,
} from "@/components/containers";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { tagsError, type SecurityGroup, type Subnet, type Vpc } from "@/lib/ec2";
import type { TargetGroupSummary } from "@/lib/elb-asg";
import {
  ecsServiceNameError,
  type EcsClusterSummary,
  type EcsTaskDefRevisionItem,
  type TagPair,
} from "@/lib/containers";

export default function CreateEcsServicePage() {
  return (
    <Suspense>
      <CreateEcsServiceView />
    </Suspense>
  );
}

function CreateEcsServiceView() {
  const router = useRouter();
  const params = useSearchParams();
  const initialCluster = params.get("cluster") ?? "";
  const run = useAction();

  const { data: clustersData } = useApi<{ clusters: EcsClusterSummary[] }>("/api/ecs/clusters");
  const { data: tdData } = useApi<{ revisions: EcsTaskDefRevisionItem[] }>("/api/ecs/task-definitions");
  const { data: net } = useApi<{ vpcs: Vpc[]; subnets: Subnet[] }>("/api/ec2/network");
  const { data: sgData } = useApi<{ groups: SecurityGroup[] }>("/api/ec2/security-groups");
  const { data: tgData } = useApi<{ targetGroups: TargetGroupSummary[] }>("/api/ec2/target-groups");

  const [cluster, setCluster] = useState(initialCluster);
  const [serviceName, setServiceName] = useState("");
  const [taskDef, setTaskDef] = useState("");
  const [desiredCount, setDesiredCount] = useState(1);
  const [vpcId, setVpcId] = useState("");
  const [subnetIds, setSubnetIds] = useState<string[]>([]);
  const [sgIds, setSgIds] = useState<string[]>([]);
  const [assignPublicIp, setAssignPublicIp] = useState(true);
  const [attachLb, setAttachLb] = useState(false);
  const [targetGroupArn, setTargetGroupArn] = useState("");
  const [containerName, setContainerName] = useState("app");
  const [containerPort, setContainerPort] = useState(8080);
  const [tags, setTags] = useState<TagPair[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const clusters = clustersData?.clusters ?? [];
  const activeCluster = cluster || clusters[0]?.name || "";
  const revisions = tdData?.revisions ?? [];
  const activeTaskDef = taskDef || (revisions[0] ? `${revisions[0].family}:${revisions[0].revision}` : "");

  const vpcs = net?.vpcs ?? [];
  const activeVpcId = vpcId || vpcs.find((v) => v.isDefault)?.id || vpcs[0]?.id || "";
  const vpcSubnets = (net?.subnets ?? []).filter((s) => s.vpcId === activeVpcId);
  const effectiveSubnets = subnetIds.length ? subnetIds : vpcSubnets.slice(0, 2).map((s) => s.id);
  const vpcSgs = (sgData?.groups ?? []).filter((g) => g.vpcId === activeVpcId);

  // ECS Fargate services using awsvpc require IP target groups already associated with an ALB/NLB listener.
  const eligibleTgs = (tgData?.targetGroups ?? []).filter(
    (g) => g.targetType === "ip" && g.loadBalancerArns.length > 0,
  );
  const unattachedIpTgs = (tgData?.targetGroups ?? []).filter(
    (g) => g.targetType === "ip" && g.loadBalancerArns.length === 0,
  );
  const activeTgArn = targetGroupArn || eligibleTgs[0]?.arn || "";

  useBreadcrumbs(
    ecsCrumbs(
      "clusters",
      ...(activeCluster ? [{ text: activeCluster, href: ecsClusterHref(activeCluster) }] : []),
      { text: "Create service", href: "/ecs/services/create" },
    ),
  );

  const problem =
    (!activeCluster ? "Select an ECS cluster." : null) ||
    ecsServiceNameError(serviceName.trim()) ||
    (!activeTaskDef ? "Select a task definition (register one first if none exist)." : null) ||
    (!Number.isInteger(desiredCount) || desiredCount < 0 || desiredCount > 100
      ? "Desired tasks must be between 0 and 100."
      : null) ||
    (!effectiveSubnets.length ? "Select at least one subnet." : null) ||
    (attachLb && (!activeTgArn || !containerName.trim())
      ? "Select a load-balancer-attached IP target group and enter the container name."
      : null) ||
    tagsError(tags);

  async function onSubmit() {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    setError(null);
    const res = await run(
      () =>
        api<{ name: string }>("/api/ecs/services", {
          method: "POST",
          body: JSON.stringify({
            cluster: activeCluster,
            serviceName: serviceName.trim(),
            taskDefinition: activeTaskDef,
            desiredCount,
            subnetIds: effectiveSubnets,
            securityGroupIds: sgIds,
            assignPublicIp,
            loadBalancers: attachLb
              ? [{ targetGroupArn: activeTgArn, containerName: containerName.trim(), containerPort }]
              : [],
            tags,
          }),
        }),
      (r) => `Service ${r.name} created in ${activeCluster}.`,
      { inlineError: true, successPath: "/ecs/services/service" },
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    await refreshContainers();
    router.push(ecsServiceHref(activeCluster, res.value.name));
  }

  const tdOptions = revisions.map((r) => ({ value: `${r.family}:${r.revision}`, label: `${r.family}:${r.revision}` }));
  const subnetOptions = vpcSubnets.map((s) => ({ value: s.id, label: `${s.az} — ${s.id}`, description: s.cidr }));
  const sgOptions = vpcSgs.map((g) => ({ value: g.id, label: `${g.name} (${g.id})`, description: g.description }));
  const tgOptions = eligibleTgs.map((g) => ({
    value: g.arn,
    label: g.name,
    description: `${g.protocol ?? "HTTP"}:${g.port ?? 80} · attached to ${g.loadBalancerArns.length} LB(s)`,
  }));

  return (
    <Form
      header={<Header variant="h1">Create service</Header>}
      errorText={touched && problem ? problem : undefined}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push(activeCluster ? ecsClusterHref(activeCluster) : "/ecs")}>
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

        <Container header={<Header variant="h2">Deployment configuration</Header>}>
          <SpaceBetween size="m">
            <ColumnLayout columns={2}>
              <FormField label="Cluster">
                <Select
                  selectedOption={activeCluster ? { value: activeCluster, label: activeCluster } : null}
                  options={clusters.map((c) => ({ value: c.name, label: c.name }))}
                  placeholder="Select a cluster"
                  onChange={({ detail }) => setCluster(detail.selectedOption.value ?? "")}
                />
              </FormField>
              <FormField
                label="Service name"
                errorText={touched ? (ecsServiceNameError(serviceName.trim()) ?? undefined) : undefined}
              >
                <Input value={serviceName} placeholder="api-service" onChange={({ detail }) => setServiceName(detail.value)} />
              </FormField>
            </ColumnLayout>

            <ColumnLayout columns={2}>
              <FormField
                label="Task definition"
                description={<ConsoleLink href="/ecs/task-definitions/create">Create a task definition</ConsoleLink>}
              >
                <Select
                  selectedOption={tdOptions.find((o) => o.value === activeTaskDef) ?? null}
                  options={tdOptions}
                  placeholder="Select task definition revision"
                  empty="No active task definitions — register one first"
                  onChange={({ detail }) => setTaskDef(detail.selectedOption.value ?? "")}
                />
              </FormField>
              <FormField label="Desired tasks">
                <Input
                  type="number"
                  value={String(desiredCount)}
                  onChange={({ detail }) => setDesiredCount(Number(detail.value))}
                />
              </FormField>
            </ColumnLayout>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Networking</Header>}>
          <SpaceBetween size="m">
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
              Public IP enabled
            </Checkbox>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Load balancing — optional</Header>}>
          <SpaceBetween size="m">
            <Checkbox checked={attachLb} onChange={({ detail }) => setAttachLb(detail.checked)}>
              Attach to an Application or Network Load Balancer target group (IP target type)
            </Checkbox>

            {attachLb && (
              <SpaceBetween size="m">
                {!eligibleTgs.length && (
                  <Alert type="warning" header="No load-balancer-attached IP target groups found">
                    ECS Fargate services require an <b>IP</b> target group already associated with a Load Balancer listener.{" "}
                    {unattachedIpTgs.length > 0
                      ? `Found ${unattachedIpTgs.length} unattached IP target group(s) — attach one to a Load Balancer listener first. `
                      : ""}
                    <ConsoleLink href="/ec2/load-balancers">Open Load Balancers</ConsoleLink>
                  </Alert>
                )}
                <FormField label="Target group (IP)">
                  <Select
                    selectedOption={tgOptions.find((o) => o.value === activeTgArn) ?? null}
                    options={tgOptions}
                    placeholder="Select an IP target group"
                    empty="No attached IP target groups"
                    onChange={({ detail }) => {
                      const arn = detail.selectedOption.value ?? "";
                      setTargetGroupArn(arn);
                      const tg = eligibleTgs.find((g) => g.arn === arn);
                      if (tg?.port) setContainerPort(tg.port);
                    }}
                  />
                </FormField>
                <ColumnLayout columns={2}>
                  <FormField label="Container name to load balance">
                    <Input value={containerName} onChange={({ detail }) => setContainerName(detail.value)} />
                  </FormField>
                  <FormField label="Container port">
                    <Input
                      type="number"
                      value={String(containerPort)}
                      onChange={({ detail }) => setContainerPort(Number(detail.value))}
                    />
                  </FormField>
                </ColumnLayout>
              </SpaceBetween>
            )}
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Tags — optional</Header>}>
          <S3TagsEditor tags={tags} onChange={setTags} max={50} />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
