"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Tiles from "@cloudscape-design/components/tiles";
import { useApi, useInstance } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { r53Crumbs, refreshRoute53, zoneHref } from "@/components/route53";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { tagsError, type Vpc } from "@/lib/ec2";
import { REGIONS } from "@/lib/regions";
import { hostedZoneNameError, type TagPair } from "@/lib/route53";

export default function CreateHostedZonePage() {
  useBreadcrumbs(r53Crumbs("zones", { text: "Create hosted zone", href: "/route53/hosted-zones/create" }));
  const router = useRouter();
  const run = useAction();
  const { region: currentRegion } = useInstance();
  const { data: net } = useApi<{ vpcs: Vpc[] }>("/api/ec2/network");

  const [name, setName] = useState("");
  const [comment, setComment] = useState("");
  const [zoneType, setZoneType] = useState<"public" | "private">("public");
  const [vpcRegion, setVpcRegion] = useState(currentRegion || "us-east-1");
  const [vpcId, setVpcId] = useState("");
  const [tags, setTags] = useState<TagPair[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const vpcs = net?.vpcs ?? [];
  const activeVpcId = vpcId || vpcs.find((v) => v.isDefault)?.id || vpcs[0]?.id || "";
  const privateZone = zoneType === "private";

  const problem =
    hostedZoneNameError(name.trim()) ||
    (privateZone && !activeVpcId ? "Select a VPC to associate with this private hosted zone." : null) ||
    tagsError(tags);

  async function onSubmit() {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    setError(null);
    const res = await run(
      () =>
        api<{ id: string; name: string }>("/api/route53/hosted-zones", {
          method: "POST",
          body: JSON.stringify({
            name: name.trim(),
            comment: comment.trim() || undefined,
            privateZone,
            vpcId: privateZone ? activeVpcId : undefined,
            vpcRegion: privateZone ? vpcRegion : undefined,
            tags,
          }),
        }),
      (r) => `Hosted zone ${r.name} created.`,
      { inlineError: true, successPath: "/route53/hosted-zones/zone" },
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    await refreshRoute53();
    router.push(zoneHref(res.value.id));
  }

  return (
    <Form
      header={<Header variant="h1">Create hosted zone</Header>}
      errorText={touched && problem ? problem : undefined}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/route53/hosted-zones")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void onSubmit()}>
            Create hosted zone
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={error} />

        <Container header={<Header variant="h2">Hosted zone configuration</Header>}>
          <SpaceBetween size="m">
            <FormField
              label="Domain name"
              constraintText="Enter the domain name for your zone (for example, example.com or internal.local)."
              errorText={touched ? (hostedZoneNameError(name.trim()) ?? undefined) : undefined}
            >
              <Input value={name} placeholder="example.com" onChange={({ detail }) => setName(detail.value)} />
            </FormField>

            <FormField label="Description — optional">
              <Input
                value={comment}
                placeholder="Production DNS records"
                onChange={({ detail }) => setComment(detail.value)}
              />
            </FormField>

            <FormField label="Type">
              <Tiles
                value={zoneType}
                onChange={({ detail }) => setZoneType(detail.value === "private" ? "private" : "public")}
                items={[
                  {
                    value: "public",
                    label: "Public hosted zone",
                    description: "Determines how traffic is routed on the internet.",
                  },
                  {
                    value: "private",
                    label: "Private hosted zone",
                    description: "Determines how traffic is routed within one or more Amazon VPCs.",
                  },
                ]}
              />
            </FormField>

            {privateZone && (
              <ColumnLayout columns={2}>
                <FormField label="VPC Region">
                  <Select
                    selectedOption={{ value: vpcRegion, label: vpcRegion }}
                    options={REGIONS.map((r) => ({ value: r.id, label: `${r.id} (${r.name})` }))}
                    onChange={({ detail }) => setVpcRegion(detail.selectedOption.value ?? "us-east-1")}
                  />
                </FormField>
                <FormField label="VPC ID">
                  <Select
                    selectedOption={
                      vpcs.find((v) => v.id === activeVpcId)
                        ? {
                            value: activeVpcId,
                            label: `${activeVpcId} (${vpcs.find((v) => v.id === activeVpcId)!.cidr})${
                              vpcs.find((v) => v.id === activeVpcId)!.isDefault ? " · default" : ""
                            }`,
                          }
                        : null
                    }
                    options={vpcs.map((v) => ({
                      value: v.id,
                      label: `${v.id} (${v.cidr})${v.isDefault ? " · default" : ""}`,
                    }))}
                    placeholder="Select a VPC"
                    onChange={({ detail }) => setVpcId(detail.selectedOption.value ?? "")}
                  />
                </FormField>
              </ColumnLayout>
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
