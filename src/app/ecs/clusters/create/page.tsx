"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { ecsClusterHref, ecsCrumbs, refreshContainers } from "@/components/containers";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { tagsError } from "@/lib/ec2";
import { ecsClusterNameError, type TagPair } from "@/lib/containers";

export default function CreateEcsClusterPage() {
  useBreadcrumbs(ecsCrumbs("clusters", { text: "Create cluster", href: "/ecs/clusters/create" }));
  const router = useRouter();
  const run = useAction();

  const [name, setName] = useState("");
  const [fargate, setFargate] = useState(true);
  const [fargateSpot, setFargateSpot] = useState(true);
  const [containerInsights, setContainerInsights] = useState(true);
  const [tags, setTags] = useState<TagPair[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const capacityProviders = [
    ...(fargate ? ["FARGATE"] : []),
    ...(fargateSpot ? ["FARGATE_SPOT"] : []),
  ];
  const problem =
    ecsClusterNameError(name.trim()) ||
    (!capacityProviders.length ? "Select at least one capacity provider." : null) ||
    tagsError(tags);

  async function onSubmit() {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    setError(null);
    const res = await run(
      () =>
        api<{ name: string }>("/api/ecs/clusters", {
          method: "POST",
          body: JSON.stringify({
            name: name.trim(),
            containerInsights,
            capacityProviders,
            tags,
          }),
        }),
      (r) => `Cluster ${r.name} created.`,
      { inlineError: true, successPath: "/ecs/clusters/cluster" },
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    await refreshContainers();
    router.push(ecsClusterHref(res.value.name));
  }

  return (
    <Form
      header={<Header variant="h1">Create cluster</Header>}
      errorText={touched && problem ? problem : undefined}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/ecs")}>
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

        <Container header={<Header variant="h2">Cluster configuration</Header>}>
          <FormField
            label="Cluster name"
            constraintText="Up to 255 letters, digits, hyphens (-), and underscores (_)."
            errorText={touched ? (ecsClusterNameError(name.trim()) ?? undefined) : undefined}
          >
            <Input value={name} placeholder="prod-cluster" onChange={({ detail }) => setName(detail.value)} />
          </FormField>
        </Container>

        <Container header={<Header variant="h2">Infrastructure</Header>}>
          <SpaceBetween size="xs">
            <Checkbox checked={fargate} onChange={({ detail }) => setFargate(detail.checked)}>
              AWS Fargate (serverless)
            </Checkbox>
            <Checkbox checked={fargateSpot} onChange={({ detail }) => setFargateSpot(detail.checked)}>
              AWS Fargate Spot
            </Checkbox>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Monitoring — optional</Header>}>
          <Checkbox checked={containerInsights} onChange={({ detail }) => setContainerInsights(detail.checked)}>
            Use Container Insights (collects cluster task, service, memory, and network metrics in CloudWatch)
          </Checkbox>
        </Container>

        <Container header={<Header variant="h2">Tags — optional</Header>}>
          <S3TagsEditor tags={tags} onChange={setTags} max={50} />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
