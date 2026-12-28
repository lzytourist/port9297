"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Multiselect from "@cloudscape-design/components/multiselect";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Wizard from "@cloudscape-design/components/wizard";
import { ConsoleLink } from "@/components/ConsoleLink";
import { ec2Crumbs } from "@/components/ec2";
import { asgHref, refreshElbAsg } from "@/components/elb-asg";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { Field, S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { tagsError, type Subnet, type Vpc } from "@/lib/ec2";
import {
  asgCapacityError,
  asgNameError,
  asgSubnetsError,
  type LaunchTemplateSummary,
  type TagPair,
  type TargetGroupSummary,
} from "@/lib/elb-asg";

export default function CreateAutoScalingGroupPage() {
  useBreadcrumbs(ec2Crumbs("auto-scaling", { text: "Create Auto Scaling group", href: "/ec2/auto-scaling/create" }));
  const router = useRouter();
  const run = useAction();

  const { data: ltData } = useApi<{ launchTemplates: LaunchTemplateSummary[] }>("/api/ec2/launch-templates");
  const { data: net } = useApi<{ vpcs: Vpc[]; subnets: Subnet[] }>("/api/ec2/network");
  const { data: tgData } = useApi<{ targetGroups: TargetGroupSummary[] }>("/api/ec2/target-groups");

  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [ltId, setLtId] = useState("");
  const [ltVersion, setLtVersion] = useState("$Default");
  const [vpcId, setVpcId] = useState("");
  const [subnetIds, setSubnetIds] = useState<string[]>([]);
  const [targetGroupArns, setTargetGroupArns] = useState<string[]>([]);
  const [healthCheckType, setHealthCheckType] = useState<"EC2" | "ELB">("EC2");
  const [gracePeriod, setGracePeriod] = useState(300);
  const [desired, setDesired] = useState(1);
  const [min, setMin] = useState(1);
  const [max, setMax] = useState(3);
  const [enableCpuPolicy, setEnableCpuPolicy] = useState(false);
  const [targetCpu, setTargetCpu] = useState(50);
  const [tags, setTags] = useState<TagPair[]>([]);
  const [stepError, setStepError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const templates = ltData?.launchTemplates ?? [];
  const activeLtId = ltId || templates[0]?.id || "";
  const activeLt = templates.find((t) => t.id === activeLtId);

  const vpcs = net?.vpcs ?? [];
  const activeVpcId = vpcId || vpcs.find((v) => v.isDefault)?.id || vpcs[0]?.id || "";
  const vpcSubnets = (net?.subnets ?? []).filter((s) => s.vpcId === activeVpcId);
  const subnetOptions = vpcSubnets.map((s) => ({
    value: s.id,
    label: `${s.az} — ${s.name ? `${s.name} (${s.id})` : s.id}`,
    description: s.cidr,
  }));

  const instanceTgs = (tgData?.targetGroups ?? []).filter((g) => g.targetType === "instance");
  const tgOptions = instanceTgs.map((g) => ({
    value: g.arn,
    label: g.name,
    description: `${g.protocol ?? ""}:${g.port ?? ""} · ${g.vpcId ?? ""}`,
  }));

  function validateStep(idx: number): string | null {
    if (idx === 0) {
      return asgNameError(name.trim()) || (!activeLtId ? "Choose a launch template (create one first if none exist)." : null);
    }
    if (idx === 1) return asgSubnetsError(subnetIds);
    if (idx === 3) {
      return (
        asgCapacityError(min, desired, max) ||
        (enableCpuPolicy && (!Number.isFinite(targetCpu) || targetCpu <= 0 || targetCpu > 100)
          ? "Target CPU utilization must be between 1 and 100."
          : null)
      );
    }
    if (idx === 4) return tagsError(tags);
    return null;
  }

  async function onSubmit() {
    for (const i of [0, 1, 3, 4]) {
      const err = validateStep(i);
      if (err) {
        setStep(i);
        setStepError(err);
        return;
      }
    }
    setBusy(true);
    setError(null);
    const res = await run(
      () =>
        api<{ name: string }>("/api/ec2/auto-scaling", {
          method: "POST",
          body: JSON.stringify({
            name: name.trim(),
            launchTemplateId: activeLtId,
            launchTemplateVersion: ltVersion,
            subnetIds,
            targetGroupArns,
            healthCheckType,
            healthCheckGracePeriod: gracePeriod,
            minSize: min,
            desiredCapacity: desired,
            maxSize: max,
            targetTrackingCpu: enableCpuPolicy ? targetCpu : undefined,
            tags,
          }),
        }),
      (r) => `Auto Scaling group ${r.name} created.`,
      { inlineError: true, successPath: "/ec2/auto-scaling/group" },
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    await refreshElbAsg();
    router.push(asgHref(res.value.name));
  }

  const versionOptions = [
    { value: "$Default", label: `$Default${activeLt ? ` (v${activeLt.defaultVersionNumber})` : ""}` },
    { value: "$Latest", label: `$Latest${activeLt ? ` (v${activeLt.latestVersionNumber})` : ""}` },
    ...(activeLt
      ? Array.from({ length: activeLt.latestVersionNumber }, (_, idx) => {
          const v = String(idx + 1);
          return { value: v, label: `Version ${v}` };
        })
      : []),
  ];

  return (
    <SpaceBetween size="m">
      <ActionErrorAlert error={error} />
      <Wizard
        i18nStrings={{
          stepNumberLabel: (n) => `Step ${n}`,
          collapsedStepsLabel: (n, total) => `Step ${n} of ${total}`,
          cancelButton: "Cancel",
          previousButton: "Previous",
          nextButton: "Next",
          submitButton: "Create Auto Scaling group",
        }}
        activeStepIndex={step}
        isLoadingNextStep={busy}
        onCancel={() => router.push("/ec2/auto-scaling")}
        onNavigate={({ detail }) => {
          if (detail.requestedStepIndex > step) {
            const err = validateStep(step);
            if (err) {
              setStepError(err);
              return;
            }
          }
          setStepError(null);
          setStep(detail.requestedStepIndex);
        }}
        onSubmit={() => void onSubmit()}
        steps={[
          {
            title: "Choose launch template",
            errorText: step === 0 ? (stepError ?? undefined) : undefined,
            content: (
              <Container header={<Header variant="h2">Name and launch template</Header>}>
                <SpaceBetween size="m">
                  <FormField label="Auto Scaling group name" constraintText="Up to 255 printable ASCII characters.">
                    <Input value={name} placeholder="web-asg" onChange={({ detail }) => setName(detail.value)} />
                  </FormField>
                  <FormField
                    label="Launch template"
                    description={
                      <ConsoleLink href="/ec2/launch-templates/create">Create a launch template</ConsoleLink>
                    }
                  >
                    <Select
                      selectedOption={
                        activeLt ? { value: activeLt.id, label: `${activeLt.name} (${activeLt.id})` } : null
                      }
                      options={templates.map((t) => ({
                        value: t.id,
                        label: `${t.name} (${t.id})`,
                        description: `Default v${t.defaultVersionNumber} · Latest v${t.latestVersionNumber}`,
                      }))}
                      placeholder="Select a launch template"
                      empty="No launch templates yet — create one first"
                      onChange={({ detail }) => {
                        setLtId(detail.selectedOption.value ?? "");
                        setLtVersion("$Default");
                      }}
                    />
                  </FormField>
                  <FormField label="Version">
                    <Select
                      selectedOption={versionOptions.find((o) => o.value === ltVersion) ?? versionOptions[0]}
                      options={versionOptions}
                      onChange={({ detail }) => setLtVersion(detail.selectedOption.value ?? "$Default")}
                    />
                  </FormField>
                </SpaceBetween>
              </Container>
            ),
          },
          {
            title: "Choose instance launch options",
            errorText: step === 1 ? (stepError ?? undefined) : undefined,
            content: (
              <Container header={<Header variant="h2">Network</Header>}>
                <SpaceBetween size="m">
                  <FormField label="VPC">
                    <Select
                      selectedOption={
                        vpcs.find((v) => v.id === activeVpcId)
                          ? {
                              value: activeVpcId,
                              label: `${activeVpcId} (${vpcs.find((v) => v.id === activeVpcId)!.cidr})${vpcs.find((v) => v.id === activeVpcId)!.isDefault ? " · default" : ""}`,
                            }
                          : null
                      }
                      options={vpcs.map((v) => ({
                        value: v.id,
                        label: `${v.id} (${v.cidr})${v.isDefault ? " · default" : ""}`,
                      }))}
                      onChange={({ detail }) => {
                        setVpcId(detail.selectedOption.value ?? "");
                        setSubnetIds([]);
                      }}
                    />
                  </FormField>
                  <FormField label="Availability Zones and subnets" description="Select one or more subnets where instances will launch.">
                    <Multiselect
                      selectedOptions={subnetOptions.filter((o) => subnetIds.includes(o.value))}
                      options={subnetOptions}
                      placeholder="Select subnets"
                      empty="No subnets in this VPC"
                      onChange={({ detail }) => setSubnetIds(detail.selectedOptions.map((o) => o.value!).filter(Boolean))}
                    />
                  </FormField>
                </SpaceBetween>
              </Container>
            ),
          },
          {
            title: "Integrate with load balancing",
            isOptional: true,
            content: (
              <SpaceBetween size="l">
                <Container header={<Header variant="h2">Load balancing — optional</Header>}>
                  <FormField
                    label="Attach to an existing load balancer target group"
                    description="Instances launched by this Auto Scaling group are automatically registered as targets."
                  >
                    <Multiselect
                      selectedOptions={tgOptions.filter((o) => targetGroupArns.includes(o.value))}
                      options={tgOptions}
                      placeholder="Choose instance target groups (optional)"
                      empty="No instance target groups available"
                      onChange={({ detail }) => setTargetGroupArns(detail.selectedOptions.map((o) => o.value!).filter(Boolean))}
                    />
                  </FormField>
                </Container>
                <Container header={<Header variant="h2">Health checks</Header>}>
                  <SpaceBetween size="m">
                    <FormField label="Health check type">
                      <RadioGroup
                        value={healthCheckType}
                        onChange={({ detail }) => setHealthCheckType(detail.value === "ELB" ? "ELB" : "EC2")}
                        items={[
                          { value: "EC2", label: "EC2", description: "Default EC2 status checks." },
                          { value: "ELB", label: "ELB", description: "Include Elastic Load Balancing target health checks." },
                        ]}
                      />
                    </FormField>
                    <FormField label="Health check grace period (seconds)">
                      <Input type="number" value={String(gracePeriod)} onChange={({ detail }) => setGracePeriod(Number(detail.value))} />
                    </FormField>
                  </SpaceBetween>
                </Container>
              </SpaceBetween>
            ),
          },
          {
            title: "Configure group size and scaling",
            errorText: step === 3 ? (stepError ?? undefined) : undefined,
            content: (
              <SpaceBetween size="l">
                <Container header={<Header variant="h2">Group size</Header>}>
                  <ColumnLayout columns={3}>
                    <FormField label="Desired capacity">
                      <Input type="number" value={String(desired)} onChange={({ detail }) => setDesired(Number(detail.value))} />
                    </FormField>
                    <FormField label="Min desired capacity">
                      <Input type="number" value={String(min)} onChange={({ detail }) => setMin(Number(detail.value))} />
                    </FormField>
                    <FormField label="Max desired capacity">
                      <Input type="number" value={String(max)} onChange={({ detail }) => setMax(Number(detail.value))} />
                    </FormField>
                  </ColumnLayout>
                </Container>
                <Container header={<Header variant="h2">Scaling policies — optional</Header>}>
                  <SpaceBetween size="m">
                    <Checkbox checked={enableCpuPolicy} onChange={({ detail }) => setEnableCpuPolicy(detail.checked)}>
                      Add target tracking scaling policy (Average CPU utilization)
                    </Checkbox>
                    {enableCpuPolicy && (
                      <FormField
                        label="Target value (%)"
                        description="Automatically creates high and low CloudWatch alarms in the emulator."
                      >
                        <Input type="number" value={String(targetCpu)} onChange={({ detail }) => setTargetCpu(Number(detail.value))} />
                      </FormField>
                    )}
                  </SpaceBetween>
                </Container>
              </SpaceBetween>
            ),
          },
          {
            title: "Review and create",
            errorText: step === 4 ? (stepError ?? undefined) : undefined,
            content: (
              <SpaceBetween size="l">
                <Container header={<Header variant="h2">Summary</Header>}>
                  <ColumnLayout columns={3} variant="text-grid">
                    <Field label="Auto Scaling group name">{name || "-"}</Field>
                    <Field label="Launch template">{activeLt ? `${activeLt.name} (${ltVersion})` : "-"}</Field>
                    <Field label="Subnets">{subnetIds.length ? subnetIds.join(", ") : "-"}</Field>
                    <Field label="Capacity (Min / Desired / Max)">
                      {min} / {desired} / {max}
                    </Field>
                    <Field label="Target groups">
                      {targetGroupArns.length
                        ? targetGroupArns.map((a) => instanceTgs.find((g) => g.arn === a)?.name ?? a).join(", ")
                        : "None"}
                    </Field>
                    <Field label="Health check">{`${healthCheckType} (${gracePeriod}s grace)`}</Field>
                    <Field label="Target tracking policy">
                      {enableCpuPolicy ? `Average CPU utilization = ${targetCpu}%` : "None"}
                    </Field>
                  </ColumnLayout>
                </Container>
                <Container header={<Header variant="h2">Tags — optional</Header>}>
                  <Box color="text-body-secondary" margin={{ bottom: "s" }}>
                    Tags are propagated to instances launched by this Auto Scaling group.
                  </Box>
                  <S3TagsEditor tags={tags} onChange={setTags} max={50} />
                </Container>
              </SpaceBetween>
            ),
          },
        ]}
      />
    </SpaceBetween>
  );
}
