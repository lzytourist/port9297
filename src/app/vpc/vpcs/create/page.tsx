"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Grid from "@cloudscape-design/components/grid";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Tiles from "@cloudscape-design/components/tiles";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { refreshVpc, vpcCrumbs, vpcHref } from "@/components/vpc";
import { api } from "@/lib/api";
import { MAX_TAGS } from "@/lib/ec2";
import { AZ_COUNTS, defaultVpcForm, parseCidr, planVpc, PRIVATE_COUNTS, PUBLIC_COUNTS, usableAddresses, vpcCidrError, vpcFormError, type VpcForm, type VpcPlan } from "@/lib/vpc";

interface Created {
  vpcId: string;
  steps: { label: string; id?: string }[];
}

export default function CreateVpcPage() {
  useBreadcrumbs(vpcCrumbs("vpcs", { text: "Create VPC", href: "/vpc/vpcs/create" }));
  const router = useRouter();
  const run = useAction();
  const azs = (useApi<{ azs: { name: string; id: string }[] }>("/api/vpc/azs").data?.azs ?? []).map((z) => z.name);
  const [f, setF] = useState<VpcForm>(defaultVpcForm);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const [created, setCreated] = useState<Created | null>(null);
  const set = (patch: Partial<VpcForm>) => setF((x) => ({ ...x, ...patch }));
  const more = f.mode === "vpc-and-more";
  const plan = planVpc(f, azs);
  const problem = vpcFormError(f, azs);

  if (busy || created) return <Workflow plan={more ? plan : null} created={created} onView={() => router.push(vpcHref(created!.vpcId))} />;

  const submit = async () => {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    setFailure(null);
    const r = await run(() => api<Created>("/api/vpc/vpcs", { method: "POST", body: JSON.stringify({ form: f }) }), (c) => `You successfully created ${c.vpcId}${f.mode === "vpc-only" && f.name ? ` / ${f.name}` : ""}.`, {
      inlineError: true,
    });
    await refreshVpc();
    setBusy(false);
    if (!r.ok) return setFailure(r.error);
    if (more) setCreated(r.value);
    else router.push(vpcHref(r.value.vpcId));
  };

  const setAzCount = (n: number) => set({ azCount: n, azs: f.azs.length ? azs.slice(0, n).map((a, i) => f.azs[i] ?? a) : [], publicSubnets: f.publicSubnets ? n : 0, privateSubnets: f.privateSubnets ? (f.privateSubnets > f.azCount ? n * 2 : n) : 0, subnetCidrs: [] });
  const form = (
    <SpaceBetween size="l">
      <ActionErrorAlert error={failure} />
      <Container header={<Header variant="h2">VPC settings</Header>}>
        <SpaceBetween size="l">
          <FormField label="Resources to create" description="Create only the VPC resource, or the VPC and other networking resources.">
            <Tiles
              columns={2}
              value={f.mode}
              onChange={({ detail }) => set({ mode: detail.value as VpcForm["mode"], name: detail.value === "vpc-only" ? "" : "project" })}
              items={[
                { value: "vpc-only", label: "VPC only" },
                { value: "vpc-and-more", label: "VPC and more" },
              ]}
            />
          </FormField>
          {more ? (
            <FormField label="Name tag auto-generation" description="Enter a value for the Name tag. It's used to generate Name tags for all the resources in the VPC.">
              <SpaceBetween size="xs">
                <Checkbox checked={f.autoNames} onChange={({ detail }) => set({ autoNames: detail.checked })}>
                  Auto-generate
                </Checkbox>
                <Input value={f.name} disabled={!f.autoNames} onChange={({ detail }) => set({ name: detail.value })} ariaLabel="Name tag auto-generation" />
              </SpaceBetween>
            </FormField>
          ) : (
            <FormField label={<>Name tag - <i>optional</i></>} description="Creates a tag with a key of 'Name' and a value that you specify.">
              <Input value={f.name} placeholder="my-vpc-01" onChange={({ detail }) => set({ name: detail.value })} />
            </FormField>
          )}
          {!more && (
            <FormField label="IPv4 CIDR block">
              <RadioGroup
                value="manual"
                onChange={() => undefined}
                items={[
                  { value: "manual", label: "IPv4 CIDR manual input" },
                  { value: "ipam", label: "IPAM-allocated IPv4 CIDR block", disabled: true, description: "IPAM isn't available in the emulator." },
                ]}
              />
            </FormField>
          )}
          <FormField
            label={more ? "IPv4 CIDR block" : "IPv4 CIDR"}
            description="Determine the starting IP and the size of your VPC using CIDR notation."
            constraintText={(() => {
              const c = parseCidr(f.cidr);
              return c && !vpcCidrError(f.cidr) ? `${(2 ** (32 - c.prefix)).toLocaleString()} IPs. CIDR block size must be between /16 and /28.` : "CIDR block size must be between /16 and /28.";
            })()}
            errorText={touched || f.cidr !== "10.0.0.0/16" ? (vpcCidrError(f.cidr) ?? undefined) : undefined}
          >
            <Input value={f.cidr} onChange={({ detail }) => set({ cidr: detail.value, subnetCidrs: [] })} ariaLabel="IPv4 CIDR block" />
          </FormField>
          <FormField label="IPv6 CIDR block">
            <RadioGroup
              value="none"
              onChange={() => undefined}
              items={[
                { value: "none", label: "No IPv6 CIDR block" },
                { value: "amazon", label: "Amazon-provided IPv6 CIDR block", disabled: true, description: "IPv6 isn't offered here." },
              ]}
            />
          </FormField>
          <FormField label="Tenancy">
            <Select
              selectedOption={{ value: f.tenancy, label: f.tenancy === "default" ? "Default" : "Dedicated" }}
              options={[
                { value: "default", label: "Default" },
                { value: "dedicated", label: "Dedicated" },
              ]}
              onChange={({ detail }) => set({ tenancy: detail.selectedOption.value as VpcForm["tenancy"] })}
            />
          </FormField>
          {more && (
            <>
              <FormField label="Number of Availability Zones (AZs)" description="Choose the number of AZs in which to provision subnets. We recommend at least two AZs for high availability.">
                <Tiles columns={3} value={String(f.azCount)} onChange={({ detail }) => setAzCount(Number(detail.value))} items={AZ_COUNTS.map((n) => ({ value: String(n), label: String(n) }))} />
              </FormField>
              <ExpandableSection headerText="Customize AZs">
                <ColumnLayout columns={3}>
                  {Array.from({ length: f.azCount }, (_, i) => (
                    <FormField key={i} label={`${["First", "Second", "Third"][i]} availability zone`}>
                      <Select
                        selectedOption={{ value: plan.azs[i], label: plan.azs[i] }}
                        options={azs.map((a) => ({ value: a, label: a }))}
                        onChange={({ detail }) => {
                          const next = [...plan.azs];
                          next[i] = detail.selectedOption.value!;
                          set({ azs: next, subnetCidrs: [] });
                        }}
                      />
                    </FormField>
                  ))}
                </ColumnLayout>
              </ExpandableSection>
              <FormField label="Number of public subnets" description="The number of public subnets to add to your VPC. Use public subnets for web applications that need to be publicly accessible over the internet.">
                <Tiles columns={3} value={String(f.publicSubnets)} onChange={({ detail }) => set({ publicSubnets: Number(detail.value), subnetCidrs: [], natGateways: Number(detail.value) ? f.natGateways : "none" })} items={PUBLIC_COUNTS(f.azCount).map((n) => ({ value: String(n), label: String(n) }))} />
              </FormField>
              <FormField label="Number of private subnets" description="The number of private subnets to add to your VPC. Use private subnets to secure backend resources that don't need public access.">
                <Tiles columns={3} value={String(f.privateSubnets)} onChange={({ detail }) => set({ privateSubnets: Number(detail.value), subnetCidrs: [] })} items={PRIVATE_COUNTS(f.azCount).map((n) => ({ value: String(n), label: String(n) }))} />
              </FormField>
              <ExpandableSection headerText="Customize subnets CIDR blocks">
                <SpaceBetween size="s">
                  {plan.subnets.map((s, i) => {
                    const c = parseCidr(s.cidr);
                    return (
                      <FormField key={i} label={`${s.kind === "public" ? "Public" : "Private"} subnet CIDR block in ${s.az}`} constraintText={c ? `${usableAddresses(c.prefix).toLocaleString()} IPs` : undefined}>
                        <Input
                          value={s.cidr}
                          onChange={({ detail }) => {
                            const next = plan.subnets.map((x) => x.cidr);
                            next[i] = detail.value;
                            set({ subnetCidrs: next });
                          }}
                        />
                      </FormField>
                    );
                  })}
                  {!plan.subnets.length && <Box color="text-body-secondary">No subnets.</Box>}
                </SpaceBetween>
              </ExpandableSection>
              <FormField label="NAT gateways" description="Choose the number of AZs in which to create NAT gateways. Each NAT gateway gets a new Elastic IP address.">
                <Tiles
                  columns={3}
                  value={f.natGateways}
                  onChange={({ detail }) => set({ natGateways: detail.value as VpcForm["natGateways"] })}
                  items={[
                    { value: "none", label: "None" },
                    { value: "1az", label: "In 1 AZ", disabled: !f.publicSubnets },
                    { value: "per-az", label: "1 per AZ", disabled: !f.publicSubnets },
                  ]}
                />
              </FormField>
              <FormField label="VPC endpoints" description="Endpoints can help reduce NAT gateway charges and improve security by accessing S3 directly from the VPC.">
                <Tiles
                  columns={3}
                  value={f.s3Endpoint ? "s3" : "none"}
                  onChange={({ detail }) => set({ s3Endpoint: detail.value === "s3" })}
                  items={[
                    { value: "none", label: "None" },
                    { value: "s3", label: "S3 Gateway" },
                  ]}
                />
              </FormField>
              <FormField label="DNS options" errorText={f.dnsHostnames && !f.dnsSupport ? "DNS hostnames need DNS resolution." : undefined}>
                <SpaceBetween size="xs">
                  <Checkbox checked={f.dnsHostnames} onChange={({ detail }) => set({ dnsHostnames: detail.checked })}>
                    Enable DNS hostnames
                  </Checkbox>
                  <Checkbox checked={f.dnsSupport} onChange={({ detail }) => set({ dnsSupport: detail.checked })}>
                    Enable DNS resolution
                  </Checkbox>
                </SpaceBetween>
              </FormField>
            </>
          )}
        </SpaceBetween>
      </Container>
      {more ? (
        <ExpandableSection variant="container" headerText="Additional tags">
          <S3TagsEditor tags={f.tags} onChange={(tags) => set({ tags })} max={MAX_TAGS - 1} />
        </ExpandableSection>
      ) : (
        <Container header={<Header variant="h2">Tags</Header>}>
          <S3TagsEditor tags={f.tags} onChange={(tags) => set({ tags })} max={MAX_TAGS - 1} />
        </Container>
      )}
    </SpaceBetween>
  );

  return (
    <Form
      header={<Header variant="h1" description="A VPC is an isolated portion of the cloud populated by objects such as instances.">Create VPC</Header>}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/vpc/vpcs")}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} disabled={f.dnsHostnames && !f.dnsSupport && more}>
            Create VPC
          </Button>
        </SpaceBetween>
      }
      errorText={touched && problem ? problem : undefined}
    >
      {more ? (
        <Grid gridDefinition={[{ colspan: { default: 12, m: 7 } }, { colspan: { default: 12, m: 5 } }]}>
          {form}
          <Preview plan={plan} cidr={f.cidr} />
        </Grid>
      ) : (
        form
      )}
    </Form>
  );
}

/** The Preview panel: the resources "VPC and more" will create, grouped as the console groups them. */
function Preview({ plan, cidr }: { plan: VpcPlan; cidr: string }) {
  const label = (name: string, fallback: string) => name || fallback;
  const item = (key: string, text: string, sub?: string) => (
    <Box key={key} padding={{ vertical: "xxs" }}>
      <Box fontWeight="bold" fontSize="body-s">
        {text}
      </Box>
      {sub && (
        <Box fontSize="body-s" color="text-body-secondary">
          {sub}
        </Box>
      )}
    </Box>
  );
  const tables = [
    ...(plan.publicRouteTable !== undefined ? [{ name: label(plan.publicRouteTable, "Public route table"), sub: `${plan.subnets.filter((s) => s.kind === "public").length} subnets · 0.0.0.0/0 → internet gateway` }] : []),
    ...plan.privateRouteTables.map((r) => ({ name: label(r.name, "Private route table"), sub: plan.natGateways.length ? "0.0.0.0/0 → NAT gateway" : "local only" })),
  ];
  return (
    <div style={{ position: "sticky", top: 16 }}>
      <Container header={<Header variant="h2">Preview</Header>}>
        <SpaceBetween size="m">
          <div>
            <Box variant="h4">VPC</Box>
            {item("vpc", label(plan.vpcName, "VPC"), cidr)}
          </div>
          <div>
            <Box variant="h4">Subnets ({plan.subnets.length})</Box>
            {plan.azs.map((az) => (
              <Box key={az} padding={{ left: "s" }}>
                <Box fontSize="body-s" color="text-body-secondary">
                  {az}
                </Box>
                {plan.subnets.filter((s) => s.az === az).map((s) => item(`${s.kind}${s.index}`, label(s.name, `${s.kind === "public" ? "Public" : "Private"} subnet ${s.index}`), s.cidr))}
              </Box>
            ))}
          </div>
          <div>
            <Box variant="h4">Route tables ({tables.length})</Box>
            {tables.map((t, i) => item(String(i), t.name, t.sub))}
          </div>
          <div>
            <Box variant="h4">Network connections ({(plan.igwName !== undefined ? 1 : 0) + plan.natGateways.length + (plan.endpointName !== undefined ? 1 : 0)})</Box>
            {plan.igwName !== undefined && item("igw", label(plan.igwName, "Internet gateway"), "Internet gateway")}
            {plan.natGateways.map((n) => item(n.az, label(n.name, "NAT gateway"), `NAT gateway in ${n.az}`))}
            {plan.endpointName !== undefined && item("vpce", label(plan.endpointName, "S3 endpoint"), "Gateway endpoint for S3")}
          </div>
        </SpaceBetween>
      </Container>
    </div>
  );
}

/** "Create VPC workflow": the steps "VPC and more" runs, then View VPC. */
function Workflow({ plan, created, onView }: { plan: VpcPlan | null; created: Created | null; onView: () => void }) {
  return (
    <SpaceBetween size="l">
      <Header variant="h1">Create VPC workflow</Header>
      <Container header={<Header variant="h2">{created ? "Success" : "Creating resources"}</Header>}>
        <SpaceBetween size="xs">
          {created ? (
            created.steps.map((s, i) => (
              <StatusIndicator key={i} type="success">
                {s.label}
                {s.id ? `: ${s.id}` : ""}
              </StatusIndicator>
            ))
          ) : (
            <StatusIndicator type="loading">
              Creating the VPC{plan ? `, ${plan.subnets.length} subnets${plan.natGateways.length ? " and NAT gateways (this takes a little longer)" : ""}` : ""}
            </StatusIndicator>
          )}
        </SpaceBetween>
      </Container>
      {created && (
        <Box float="right">
          <Button variant="primary" onClick={onView}>
            View VPC
          </Button>
        </Box>
      )}
    </SpaceBetween>
  );
}
