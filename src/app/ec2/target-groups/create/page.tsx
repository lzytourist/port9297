"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Tiles from "@cloudscape-design/components/tiles";
import { ec2Crumbs } from "@/components/ec2";
import { refreshElbAsg, tgHref } from "@/components/elb-asg";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import type { Vpc } from "@/lib/ec2";
import { targetGroupNameError, type TagPair, type TargetType, type TgProtocol } from "@/lib/elb-asg";

export default function CreateTargetGroupPage() {
  useBreadcrumbs(ec2Crumbs("target-groups", { text: "Create target group", href: "/ec2/target-groups/create" }));
  const router = useRouter();
  const run = useAction();

  const { data: net } = useApi<{ vpcs: Vpc[] }>("/api/ec2/network");
  const { data: fnData } = useApi<{ functions: { name: string; arn: string; runtime?: string }[] }>("/api/lambda/functions");

  const [targetType, setTargetType] = useState<TargetType>("instance");
  const [name, setName] = useState("");
  const [protocol, setProtocol] = useState<TgProtocol>("HTTP");
  const [port, setPort] = useState(80);
  const [vpcId, setVpcId] = useState("");
  const [healthCheckEnabled, setHealthCheckEnabled] = useState(true);
  const [healthCheckPath, setHealthCheckPath] = useState("/");
  const [interval, setIntervalSec] = useState(30);
  const [timeout, setTimeoutSec] = useState(5);
  const [healthyThreshold, setHealthyThreshold] = useState(5);
  const [unhealthyThreshold, setUnhealthyThreshold] = useState(2);
  const [matcherHttpCode, setMatcherHttpCode] = useState("200");
  const [lambdaArn, setLambdaArn] = useState("");
  const [tags, setTags] = useState<TagPair[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const vpcs = net?.vpcs ?? [];
  const activeVpcId = vpcId || vpcs.find((v) => v.isDefault)?.id || vpcs[0]?.id || "";
  const isLambda = targetType === "lambda";
  const isHttp = !isLambda && (protocol === "HTTP" || protocol === "HTTPS");

  const problem =
    targetGroupNameError(name.trim()) ||
    (!isLambda && !activeVpcId ? "Choose a VPC." : null) ||
    (!isLambda && (!Number.isInteger(port) || port < 1 || port > 65535) ? "Port must be between 1 and 65535." : null);

  async function onSubmit() {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    setError(null);
    const res = await run(
      () =>
        api<{ arn: string; name: string }>("/api/ec2/target-groups", {
          method: "POST",
          body: JSON.stringify({
            name: name.trim(),
            targetType,
            ...(!isLambda ? { protocol, port, vpcId: activeVpcId } : {}),
            healthCheckEnabled,
            ...(isHttp ? { healthCheckPath, matcherHttpCode } : {}),
            healthCheckIntervalSeconds: interval,
            healthCheckTimeoutSeconds: timeout,
            healthyThresholdCount: healthyThreshold,
            unhealthyThresholdCount: unhealthyThreshold,
            ...(isLambda && lambdaArn ? { initialTargets: [{ id: lambdaArn }] } : {}),
            tags,
          }),
        }),
      (r) => `Target group ${r.name} created.`,
      { inlineError: true, successPath: "/ec2/target-groups/target-group" },
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    await refreshElbAsg();
    router.push(tgHref(res.value.arn));
  }

  return (
    <Form
      header={<Header variant="h1">Create target group</Header>}
      errorText={touched && problem ? problem : undefined}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/ec2/target-groups")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={onSubmit}>
            Create target group
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={error} />

        <Container header={<Header variant="h2">Basic configuration</Header>}>
          <SpaceBetween size="m">
            <FormField label="Choose a target type">
              <Tiles
                columns={3}
                value={targetType}
                onChange={({ detail }) => setTargetType(detail.value as TargetType)}
                items={[
                  { value: "instance", label: "Instances", description: "Route traffic to EC2 instances (including Auto Scaling groups)." },
                  { value: "ip", label: "IP addresses", description: "Route traffic to specific IPv4 addresses." },
                  { value: "lambda", label: "Lambda function", description: "Invoke a Lambda function directly from an ALB." },
                ]}
              />
            </FormField>

            <FormField label="Target group name" description="Up to 32 alphanumeric characters and hyphens.">
              <Input value={name} placeholder="web-tg" onChange={({ detail }) => setName(detail.value)} />
            </FormField>

            {!isLambda ? (
              <>
                <ColumnLayout columns={2}>
                  <FormField label="Protocol">
                    <Select
                      selectedOption={{ value: protocol, label: protocol }}
                      options={["HTTP", "HTTPS", "TCP", "TLS", "UDP", "TCP_UDP"].map((p) => ({ value: p, label: p }))}
                      onChange={({ detail }) => setProtocol((detail.selectedOption.value as TgProtocol) ?? "HTTP")}
                    />
                  </FormField>
                  <FormField label="Port">
                    <Input type="number" value={String(port)} onChange={({ detail }) => setPort(Number(detail.value))} />
                  </FormField>
                </ColumnLayout>
                <FormField label="VPC">
                  <Select
                    selectedOption={
                      (() => {
                        const v = vpcs.find((x) => x.id === activeVpcId);
                        return v ? { value: v.id, label: v.isDefault ? `Default VPC (${v.id})` : v.name ? `${v.name} (${v.id})` : v.id } : null;
                      })()
                    }
                    options={vpcs.map((v) => ({
                      value: v.id,
                      label: v.isDefault ? `Default VPC (${v.id})` : v.name ? `${v.name} (${v.id})` : v.id,
                      description: v.cidr,
                    }))}
                    onChange={({ detail }) => setVpcId(detail.selectedOption.value ?? "")}
                  />
                </FormField>
              </>
            ) : (
              <FormField
                label="Lambda function (optional)"
                description="Register a Lambda function now, or register it later on the Target Group page."
              >
                <Select
                  selectedOption={
                    (fnData?.functions ?? []).find((f) => f.arn === lambdaArn)
                      ? { value: lambdaArn, label: (fnData?.functions ?? []).find((f) => f.arn === lambdaArn)!.name }
                      : null
                  }
                  options={(fnData?.functions ?? []).map((f) => ({
                    value: f.arn,
                    label: f.name,
                    description: `${f.runtime ?? ""} · ${f.arn}`,
                  }))}
                  placeholder="Select a Lambda function (optional)"
                  empty="No Lambda functions created yet"
                  onChange={({ detail }) => setLambdaArn(detail.selectedOption.value ?? "")}
                />
              </FormField>
            )}
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Health checks</Header>}>
          <SpaceBetween size="m">
            <Checkbox checked={healthCheckEnabled} onChange={({ detail }) => setHealthCheckEnabled(detail.checked)}>
              Enable health checks
            </Checkbox>
            {isHttp && (
              <ColumnLayout columns={2}>
                <FormField label="Health check path">
                  <Input value={healthCheckPath} onChange={({ detail }) => setHealthCheckPath(detail.value)} />
                </FormField>
                <FormField label="Success codes">
                  <Input value={matcherHttpCode} placeholder="200" onChange={({ detail }) => setMatcherHttpCode(detail.value)} />
                </FormField>
              </ColumnLayout>
            )}
            <ColumnLayout columns={4}>
              <FormField label="Healthy threshold">
                <Input type="number" value={String(healthyThreshold)} onChange={({ detail }) => setHealthyThreshold(Number(detail.value))} />
              </FormField>
              <FormField label="Unhealthy threshold">
                <Input type="number" value={String(unhealthyThreshold)} onChange={({ detail }) => setUnhealthyThreshold(Number(detail.value))} />
              </FormField>
              <FormField label="Timeout (seconds)">
                <Input type="number" value={String(timeout)} onChange={({ detail }) => setTimeoutSec(Number(detail.value))} />
              </FormField>
              <FormField label="Interval (seconds)">
                <Input type="number" value={String(interval)} onChange={({ detail }) => setIntervalSec(Number(detail.value))} />
              </FormField>
            </ColumnLayout>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Tags</Header>}>
          <S3TagsEditor tags={tags} onChange={setTags} max={50} />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
