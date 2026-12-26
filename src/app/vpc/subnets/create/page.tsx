"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { refreshVpc, useVpcs, VpcSelect, vpcCrumbs } from "@/components/vpc";
import { api } from "@/lib/api";
import { MAX_TAGS } from "@/lib/ec2";
import { nextFreeBlock, parseCidr, subnetCidrError, tagsError, usableAddresses, type Subnet, type TagPair } from "@/lib/vpc";

interface Row {
  name: string;
  az: string;
  vpcCidr: string;
  cidr: string;
  tags: TagPair[];
}

export default function CreateSubnetPage() {
  return (
    <Suspense>
      <CreateSubnet />
    </Suspense>
  );
}

function CreateSubnet() {
  useBreadcrumbs(vpcCrumbs("subnets", { text: "Create subnet", href: "/vpc/subnets/create" }));
  const router = useRouter();
  const run = useAction();
  const vpcs = useVpcs().data?.vpcs ?? [];
  const azs = useApi<{ azs: { name: string; id: string }[] }>("/api/vpc/azs").data?.azs ?? [];
  const [vpcId, setVpcId] = useState(useSearchParams().get("vpc") ?? "");
  const existing = useApi<{ subnets: Subnet[] }>(vpcId ? `/api/vpc/subnets?vpc=${vpcId}` : null).data?.subnets;
  const vpc = vpcs.find((v) => v.id === vpcId);
  const [rows, setRows] = useState<Row[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const taken = (existing ?? []).map((s) => s.cidr);
  // The console suggests the first free /24 (or the VPC's own size, if it's smaller).
  const suggest = (vpcCidr: string, others: string[]) => {
    const p = parseCidr(vpcCidr);
    return p ? (nextFreeBlock(vpcCidr, Math.max(24, p.prefix), others) ?? "") : "";
  };
  const newRow = (others: string[]): Row => ({ name: "", az: "", vpcCidr: vpc?.cidr ?? "", cidr: suggest(vpc?.cidr ?? "", others), tags: [] });
  // Start with one subnet once the VPC and its subnets are known.
  if (vpc && existing && !rows.length) setRows([newRow(taken)]);
  const errors = rows.map((r, i) => subnetCidrError(r.cidr, vpc?.cidrs ?? [], [...taken, ...rows.slice(0, i).map((x) => x.cidr)]) ?? (r.name.length > 256 ? "The name can have up to 256 characters." : null) ?? tagsError(r.tags));
  const problem = !vpcId ? "Choose a VPC." : errors.find(Boolean) ?? null;
  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const submit = async () => {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    const r = await run(
      () => api<{ ids: string[] }>("/api/vpc/subnets", { method: "POST", body: JSON.stringify({ vpcId, subnets: rows.map((x) => ({ name: x.name, az: x.az, cidr: x.cidr, tags: x.tags })) }) }),
      (x) => `You have successfully created ${x.ids.length} subnet${x.ids.length === 1 ? "" : "s"}: ${x.ids.join(", ")}`,
      { successPath: "/vpc/subnets", inlineError: true },
    );
    setBusy(false);
    if (!r.ok) return setFailure(r.error);
    await refreshVpc();
    router.push("/vpc/subnets");
  };
  return (
    <Form
      header={<Header variant="h1">Create subnet</Header>}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/vpc/subnets")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            Create subnet
          </Button>
        </SpaceBetween>
      }
      errorText={touched && problem ? problem : undefined}
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={failure} />
        <Container header={<Header variant="h2">VPC</Header>}>
          <SpaceBetween size="m">
            <FormField label="VPC ID" description="Create subnets in this VPC." errorText={touched && !vpcId ? "Choose a VPC." : undefined}>
              <VpcSelect
                value={vpcId}
                onChange={(id) => {
                  setVpcId(id);
                  setRows([]);
                }}
              />
            </FormField>
            {vpc && (
              <FormField label="Associated VPC CIDRs">
                <Box>IPv4 CIDRs: {vpc.cidrs.join(", ")}</Box>
              </FormField>
            )}
          </SpaceBetween>
        </Container>
        {vpc && (
          <Container header={<Header variant="h2">Subnet settings</Header>}>
            <SpaceBetween size="l">
              <Box color="text-body-secondary">Specify the CIDR blocks and Availability Zone for the subnet.</Box>
              {rows.map((r, i) => {
                const c = parseCidr(r.cidr);
                return (
                  <Container
                    key={i}
                    variant="stacked"
                    header={
                      <Header variant="h3" actions={rows.length > 1 && <Button onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</Button>}>
                        Subnet {i + 1} of {rows.length}
                      </Header>
                    }
                  >
                    <SpaceBetween size="m">
                      <FormField label="Subnet name" description="Create a tag with a key of 'Name' and a value that you specify." constraintText="The name can be up to 256 characters long.">
                        <Input value={r.name} placeholder="my-subnet-01" onChange={({ detail }) => setRow(i, { name: detail.value })} />
                      </FormField>
                      <FormField label="Availability Zone" description="Choose the zone in which your subnet will reside, or let Amazon choose one for you.">
                        <Select
                          selectedOption={r.az ? { value: r.az, label: r.az } : { value: "", label: "No preference" }}
                          options={[{ value: "", label: "No preference" }, ...azs.map((z) => ({ value: z.name, label: z.name, description: z.id }))]}
                          onChange={({ detail }) => setRow(i, { az: detail.selectedOption.value ?? "" })}
                        />
                      </FormField>
                      <ColumnLayout columns={2}>
                        <FormField label="IPv4 VPC CIDR block" description="Choose the VPC's IPv4 CIDR block for the subnet.">
                          <Select
                            selectedOption={{ value: r.vpcCidr, label: r.vpcCidr }}
                            options={vpc.cidrs.map((x) => ({ value: x, label: x }))}
                            onChange={({ detail }) => setRow(i, { vpcCidr: detail.selectedOption.value!, cidr: suggest(detail.selectedOption.value!, [...taken, ...rows.filter((_, j) => j !== i).map((x) => x.cidr)]) })}
                          />
                        </FormField>
                        <FormField label="IPv4 subnet CIDR block" constraintText={c && !errors[i] ? `${usableAddresses(c.prefix).toLocaleString()} IPs` : undefined} errorText={touched || r.cidr ? (errors[i] ?? undefined) : undefined}>
                          <Input value={r.cidr} onChange={({ detail }) => setRow(i, { cidr: detail.value })} ariaLabel="IPv4 subnet CIDR block" />
                        </FormField>
                      </ColumnLayout>
                      <FormField label={<>Tags - <i>optional</i></>}>
                        <S3TagsEditor tags={r.tags} onChange={(tags) => setRow(i, { tags })} max={MAX_TAGS - 1} />
                      </FormField>
                    </SpaceBetween>
                  </Container>
                );
              })}
              <Button onClick={() => setRows([...rows, newRow([...taken, ...rows.map((x) => x.cidr)])])}>Add new subnet</Button>
            </SpaceBetween>
          </Container>
        )}
      </SpaceBetween>
    </Form>
  );
}
