"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { refreshVpc, vpcCrumbs } from "@/components/vpc";
import { api } from "@/lib/api";
import { MAX_TAGS } from "@/lib/ec2";
import { tagsError, type ElasticIp, type Subnet, type TagPair } from "@/lib/vpc";

export default function CreateNatGatewayPage() {
  useBreadcrumbs(vpcCrumbs("nat-gateways", { text: "Create NAT gateway", href: "/vpc/nat-gateways/create" }));
  const router = useRouter();
  const run = useAction();
  const subnets = useApi<{ subnets: Subnet[] }>("/api/vpc/subnets").data?.subnets;
  const eips = useApi<{ addresses: ElasticIp[] }>("/api/vpc/addresses").data?.addresses;
  const free = (eips ?? []).filter((a) => !a.associationId);
  const [name, setName] = useState("");
  const [subnetId, setSubnetId] = useState("");
  const [connectivity, setConnectivity] = useState<"public" | "private">("public");
  const [allocationId, setAllocationId] = useState("");
  const [tags, setTags] = useState<TagPair[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [allocating, setAllocating] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const subnet = subnets?.find((s) => s.id === subnetId);
  const eip = free.find((a) => a.allocationId === allocationId);
  const problem = !subnetId ? "Choose a subnet." : connectivity === "public" && !allocationId ? "Choose an Elastic IP allocation ID, or allocate one." : name.length > 256 ? "The name can have up to 256 characters." : tagsError(tags);
  const allocate = async () => {
    setAllocating(true);
    const r = await run(() => api<{ allocationId: string; publicIp: string }>("/api/vpc/addresses", { method: "POST", body: JSON.stringify({ tags: [] }) }), (x) => `Elastic IP address ${x.publicIp} allocated.`);
    setAllocating(false);
    if (r.ok) {
      await invalidate("/api/vpc/addresses");
      setAllocationId(r.value.allocationId);
    }
  };
  const submit = async () => {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    const r = await run(() => api<{ id: string }>("/api/vpc/nat-gateways", { method: "POST", body: JSON.stringify({ name, subnetId, connectivity, allocationId, tags }) }), (x) => `NAT gateway ${x.id}${name ? ` / ${name}` : ""} was created successfully.`, { successPath: "/vpc/nat-gateways", inlineError: true });
    setBusy(false);
    if (!r.ok) return setFailure(r.error);
    await refreshVpc();
    router.push("/vpc/nat-gateways");
  };
  return (
    <Form
      header={<Header variant="h1" description="A highly available, managed Network Address Translation (NAT) service that instances in private subnets can use to connect to services in other VPCs, on-premises networks, or the internet.">Create NAT gateway</Header>}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/vpc/nat-gateways")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            Create NAT gateway
          </Button>
        </SpaceBetween>
      }
      errorText={touched && problem ? problem : undefined}
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={failure} />
        <Container header={<Header variant="h2">NAT gateway settings</Header>}>
          <SpaceBetween size="l">
            <FormField label={<>Name - <i>optional</i></>} description="Create a tag with a key of 'Name' and a value that you specify." constraintText="The name can be up to 256 characters long.">
              <Input value={name} placeholder="my-nat-gateway-01" onChange={({ detail }) => setName(detail.value)} />
            </FormField>
            <FormField label="Subnet" description="Select a subnet in which to create the NAT gateway. For a public NAT gateway, choose a public subnet." errorText={touched && !subnetId ? "Choose a subnet." : undefined}>
              <Select
                selectedOption={subnet ? { value: subnet.id, label: `${subnet.id}${subnet.name ? ` (${subnet.name})` : ""}` } : null}
                placeholder="Select a subnet"
                filteringType="auto"
                statusType={subnets ? "finished" : "loading"}
                options={(subnets ?? []).map((s) => ({ value: s.id, label: `${s.id}${s.name ? ` (${s.name})` : ""}`, description: `${s.vpcId} · ${s.az} · ${s.cidr}` }))}
                onChange={({ detail }) => setSubnetId(detail.selectedOption.value!)}
              />
            </FormField>
            <FormField label="Connectivity type" description="Select a connectivity type for the NAT gateway.">
              <RadioGroup
                value={connectivity}
                onChange={({ detail }) => setConnectivity(detail.value as "public" | "private")}
                items={[
                  { value: "public", label: "Public" },
                  { value: "private", label: "Private" },
                ]}
              />
            </FormField>
            {connectivity === "public" && (
              <FormField label="Elastic IP allocation ID" description="Assign an Elastic IP address to the NAT gateway." errorText={touched && !allocationId ? "Choose an Elastic IP allocation ID, or allocate one." : undefined} secondaryControl={<Button loading={allocating} onClick={allocate}>Allocate Elastic IP</Button>}>
                <Select
                  selectedOption={eip ? { value: eip.allocationId, label: eip.allocationId, description: eip.publicIp } : null}
                  placeholder="Choose an Elastic IP allocation ID"
                  statusType={eips ? "finished" : "loading"}
                  empty="No unassociated Elastic IP addresses"
                  options={free.map((a) => ({ value: a.allocationId, label: a.allocationId, description: a.publicIp, tags: a.name ? [a.name] : undefined }))}
                  onChange={({ detail }) => setAllocationId(detail.selectedOption.value!)}
                />
              </FormField>
            )}
          </SpaceBetween>
        </Container>
        <Container header={<Header variant="h2">Tags</Header>}>
          <S3TagsEditor tags={tags} onChange={setTags} max={MAX_TAGS - 1} />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
