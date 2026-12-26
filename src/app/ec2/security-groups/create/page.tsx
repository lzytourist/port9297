"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { ec2Crumbs, groupHref, refreshGroups, RulesEditor } from "@/components/ec2";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { DEFAULT_OUTBOUND, MAX_TAGS, rulesError, sgDescriptionError, sgNameError, tagsError, type SgRule, type Subnet, type TagPair, type Vpc } from "@/lib/ec2";

export default function CreateSecurityGroupPage() {
  useBreadcrumbs(ec2Crumbs("security-groups", { text: "Create security group", href: "/ec2/security-groups/create" }));
  const router = useRouter();
  const run = useAction();
  const network = useApi<{ vpcs: Vpc[]; subnets: Subnet[] }>("/api/ec2/network");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [vpcId, setVpcId] = useState<string | null>(null);
  const [inbound, setInbound] = useState<SgRule[]>([]);
  const [outbound, setOutbound] = useState<SgRule[]>([DEFAULT_OUTBOUND]);
  const [tags, setTags] = useState<TagPair[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const vpcs = network.data?.vpcs ?? [];
  const vpc = vpcs.find((v) => v.id === vpcId) ?? vpcs.find((v) => v.isDefault);
  const problem = sgNameError(name) ?? sgDescriptionError(description) ?? (vpc ? null : "Choose a VPC.") ?? rulesError(inbound, "inbound") ?? rulesError(outbound, "outbound") ?? tagsError(tags);
  const submit = async () => {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    const r = await run(
      () => api<{ id: string }>("/api/ec2/security-groups", { method: "POST", body: JSON.stringify({ name, description, vpcId: vpc!.id, inbound, outbound, tags }) }),
      (v) => `Security group (${v.id} | ${name}) was created successfully`,
      { inlineError: true, successPath: "/ec2/security-groups/group" },
    );
    setBusy(false);
    if (r.ok) {
      await Promise.all([refreshGroups(), invalidate("/api/ec2/dashboard")]);
      router.push(groupHref(r.value.id));
    } else setFailure(r.error);
  };
  return (
    <Form
      header={<Header variant="h1" description="A security group acts as a virtual firewall for your instance to control inbound and outbound traffic.">Create security group</Header>}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/ec2/security-groups")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            Create security group
          </Button>
        </SpaceBetween>
      }
      errorText={touched && problem ? problem : undefined}
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={failure} />
        <Container header={<Header variant="h2">Basic details</Header>}>
          <SpaceBetween size="l">
            <FormField label="Security group name" constraintText="Name cannot be edited after creation." errorText={touched ? sgNameError(name) : null}>
              <Input value={name} placeholder="MyWebServerGroup" onChange={({ detail }) => setName(detail.value)} ariaLabel="Security group name" />
            </FormField>
            <FormField label="Description" errorText={touched ? sgDescriptionError(description) : null}>
              <Input value={description} placeholder="Allows SSH access to developers" onChange={({ detail }) => setDescription(detail.value)} ariaLabel="Description" />
            </FormField>
            <FormField label="VPC">
              <Select
                selectedOption={vpc ? { value: vpc.id, label: `${vpc.id}${vpc.name ? ` (${vpc.name})` : ""}`, description: vpc.cidr } : null}
                options={vpcs.map((v) => ({ value: v.id, label: `${v.id}${v.name ? ` (${v.name})` : ""}`, description: `${v.cidr}${v.isDefault ? "   (default)" : ""}` }))}
                statusType={network.isLoading ? "loading" : "finished"}
                onChange={({ detail }) => setVpcId(detail.selectedOption.value!)}
                ariaLabel="VPC"
              />
            </FormField>
          </SpaceBetween>
        </Container>
        <Container header={<Header variant="h2">Inbound rules</Header>}>
          <RulesEditor rules={inbound} direction="inbound" onChange={setInbound} touched={touched} />
        </Container>
        <Container header={<Header variant="h2">Outbound rules</Header>}>
          <RulesEditor rules={outbound} direction="outbound" onChange={setOutbound} touched={touched} />
        </Container>
        <Container header={<Header variant="h2" description="A tag is a label that you assign to an AWS resource. Each tag consists of a key and an optional value.">Tags - optional</Header>}>
          <S3TagsEditor tags={tags} onChange={setTags} max={MAX_TAGS} />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
