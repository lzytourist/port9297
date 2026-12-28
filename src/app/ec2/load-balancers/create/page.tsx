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
import Multiselect from "@cloudscape-design/components/multiselect";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Tiles from "@cloudscape-design/components/tiles";
import { ConsoleLink } from "@/components/ConsoleLink";
import { ec2Crumbs } from "@/components/ec2";
import { lbHref, refreshElbAsg } from "@/components/elb-asg";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import type { SecurityGroup, Subnet, Vpc } from "@/lib/ec2";
import {
  lbSubnetsError,
  loadBalancerNameError,
  type LbScheme,
  type LbType,
  type TagPair,
  type TargetGroupSummary,
  type TgProtocol,
} from "@/lib/elb-asg";

export default function CreateLoadBalancerPage() {
  useBreadcrumbs(ec2Crumbs("load-balancers", { text: "Create load balancer", href: "/ec2/load-balancers/create" }));
  const router = useRouter();
  const run = useAction();

  const { data: net } = useApi<{ vpcs: Vpc[]; subnets: Subnet[] }>("/api/ec2/network");
  const { data: sgData } = useApi<{ groups: SecurityGroup[] }>("/api/ec2/security-groups");
  const { data: tgData } = useApi<{ targetGroups: TargetGroupSummary[] }>("/api/ec2/target-groups");

  const [type, setType] = useState<LbType>("application");
  const [name, setName] = useState("");
  const [scheme, setScheme] = useState<LbScheme>("internet-facing");
  const [vpcId, setVpcId] = useState("");
  const [selectedByAz, setSelectedByAz] = useState<Record<string, string>>({});
  const [sgIds, setSgIds] = useState<string[]>([]);
  const [addInitialListener, setAddInitialListener] = useState(true);
  const [listenerProto, setListenerProto] = useState<TgProtocol>("HTTP");
  const [listenerPort, setListenerPort] = useState(80);
  const [listenerTgArn, setListenerTgArn] = useState("");
  const [deletionProtection, setDeletionProtection] = useState(false);
  const [tags, setTags] = useState<TagPair[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const vpcs = net?.vpcs ?? [];
  const activeVpcId = vpcId || vpcs.find((v) => v.isDefault)?.id || vpcs[0]?.id || "";
  const vpcSubnets = (net?.subnets ?? []).filter((s) => s.vpcId === activeVpcId);
  const azList = [...new Set(vpcSubnets.map((s) => s.az))].sort();
  const selectedSubnets = Object.entries(selectedByAz).filter(([az, sid]) => azList.includes(az) && Boolean(sid));
  const chosenSubnetIds = selectedSubnets.map(([, sid]) => sid);
  const chosenAzs = selectedSubnets.map(([az]) => az);

  const vpcSgs = (sgData?.groups ?? []).filter((g) => g.vpcId === activeVpcId);
  const tgs = tgData?.targetGroups ?? [];
  const effectiveTgArn = listenerTgArn || tgs[0]?.arn || "";
  const hasListener = addInitialListener && Boolean(effectiveTgArn);

  const problem =
    loadBalancerNameError(name.trim()) ||
    lbSubnetsError(type, chosenAzs) ||
    (addInitialListener && !effectiveTgArn ? "Select a target group for the listener (or uncheck initial listener)." : null);

  async function onSubmit() {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    setError(null);
    const res = await run(
      () =>
        api<{ arn: string; name: string }>("/api/ec2/load-balancers", {
          method: "POST",
          body: JSON.stringify({
            name: name.trim(),
            type,
            scheme,
            subnetIds: chosenSubnetIds,
            securityGroupIds: type === "application" ? sgIds : [],
            deletionProtection,
            listeners: hasListener
              ? [{ protocol: listenerProto, port: listenerPort, defaultAction: { type: "forward", targetGroupArn: effectiveTgArn } }]
              : [],
            tags,
          }),
        }),
      (r) => `Load balancer ${r.name} created.`,
      { inlineError: true, successPath: "/ec2/load-balancers/load-balancer" },
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    await refreshElbAsg();
    router.push(lbHref(res.value.arn));
  }

  return (
    <Form
      header={<Header variant="h1">Create load balancer</Header>}
      errorText={touched && problem ? problem : undefined}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/ec2/load-balancers")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={onSubmit}>
            Create load balancer
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={error} />

        <Container header={<Header variant="h2">Load balancer type</Header>}>
          <Tiles
            columns={2}
            value={type}
            onChange={({ detail }) => {
              const next = detail.value as LbType;
              setType(next);
              setListenerProto(next === "network" ? "TCP" : "HTTP");
            }}
            items={[
              { value: "application", label: "Application Load Balancer", description: "HTTP and HTTPS traffic with path/host routing rules and live Lambda targets." },
              { value: "network", label: "Network Load Balancer", description: "Ultra-low latency TCP, UDP, and TLS layer-4 load balancing." },
            ]}
          />
        </Container>

        <Container header={<Header variant="h2">Basic configuration</Header>}>
          <SpaceBetween size="m">
            <FormField label="Load balancer name" description="Up to 32 alphanumeric characters and hyphens.">
              <Input value={name} placeholder="web-alb" onChange={({ detail }) => setName(detail.value)} />
            </FormField>
            <FormField label="Scheme">
              <RadioGroup
                value={scheme}
                onChange={({ detail }) => setScheme(detail.value as LbScheme)}
                items={[
                  { value: "internet-facing", label: "Internet-facing", description: "Routes requests from clients over the internet to targets." },
                  { value: "internal", label: "Internal", description: "Routes requests from clients within the VPC." },
                ]}
              />
            </FormField>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Network mapping</Header>}>
          <SpaceBetween size="m">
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
                onChange={({ detail }) => {
                  setVpcId(detail.selectedOption.value ?? "");
                  setSelectedByAz({});
                  setSgIds([]);
                }}
              />
            </FormField>

            <FormField
              label="Mappings (Availability Zones & subnets)"
              description={type === "application" ? "Select at least two Availability Zones and one subnet per zone." : "Select at least one Availability Zone."}
            >
              <SpaceBetween size="xs">
                {azList.map((az) => {
                  const subs = vpcSubnets.filter((s) => s.az === az);
                  const chosen = selectedByAz[az] ?? "";
                  return (
                    <ColumnLayout key={az} columns={2}>
                      <Checkbox
                        checked={Boolean(chosen)}
                        onChange={({ detail }) =>
                          setSelectedByAz((prev) => ({ ...prev, [az]: detail.checked ? subs[0]?.id ?? "" : "" }))
                        }
                      >
                        {az}
                      </Checkbox>
                      <Select
                        disabled={!chosen}
                        selectedOption={
                          subs.find((s) => s.id === chosen)
                            ? { value: chosen, label: `${chosen} (${subs.find((s) => s.id === chosen)!.cidr})` }
                            : null
                        }
                        options={subs.map((s) => ({ value: s.id, label: `${s.id} (${s.cidr})`, description: s.name }))}
                        onChange={({ detail }) =>
                          setSelectedByAz((prev) => ({ ...prev, [az]: detail.selectedOption.value ?? "" }))
                        }
                      />
                    </ColumnLayout>
                  );
                })}
              </SpaceBetween>
            </FormField>
          </SpaceBetween>
        </Container>

        {type === "application" && (
          <Container header={<Header variant="h2">Security groups</Header>}>
            <FormField label="Security groups" description="If left empty, the VPC default security group is attached.">
              <Multiselect
                selectedOptions={vpcSgs
                  .filter((g) => sgIds.includes(g.id))
                  .map((g) => ({ value: g.id, label: `${g.name} (${g.id})` }))}
                options={vpcSgs.map((g) => ({ value: g.id, label: `${g.name} (${g.id})`, description: g.description }))}
                placeholder="Choose security groups"
                onChange={({ detail }) => setSgIds(detail.selectedOptions.map((o) => o.value!).filter(Boolean))}
              />
            </FormField>
          </Container>
        )}

        <Container
          header={
            <Header
              variant="h2"
              actions={<ConsoleLink href="/ec2/target-groups/create">Create target group</ConsoleLink>}
            >
              Listeners and routing
            </Header>
          }
        >
          <SpaceBetween size="m">
            <Checkbox checked={addInitialListener} onChange={({ detail }) => setAddInitialListener(detail.checked)}>
              Add initial listener
            </Checkbox>
            {addInitialListener && (
              <ColumnLayout columns={3}>
                <FormField label="Protocol">
                  <Select
                    selectedOption={{ value: listenerProto, label: listenerProto }}
                    options={(type === "network" ? ["TCP", "UDP", "TCP_UDP", "TLS"] : ["HTTP", "HTTPS"]).map((p) => ({
                      value: p,
                      label: p,
                    }))}
                    onChange={({ detail }) => setListenerProto((detail.selectedOption.value as TgProtocol) ?? "HTTP")}
                  />
                </FormField>
                <FormField label="Port">
                  <Input type="number" value={String(listenerPort)} onChange={({ detail }) => setListenerPort(Number(detail.value))} />
                </FormField>
                <FormField label="Default action (forward to target group)">
                  <Select
                    selectedOption={
                      tgs.find((g) => g.arn === effectiveTgArn)
                        ? { value: effectiveTgArn, label: tgs.find((g) => g.arn === effectiveTgArn)!.name }
                        : null
                    }
                    options={tgs.map((g) => ({
                      value: g.arn,
                      label: g.name,
                      description: `${g.targetType}${g.protocol ? ` · ${g.protocol}:${g.port}` : ""}`,
                    }))}
                    placeholder="Select a target group"
                    empty="No target groups yet"
                    onChange={({ detail }) => setListenerTgArn(detail.selectedOption.value ?? "")}
                  />
                </FormField>
              </ColumnLayout>
            )}
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Attributes & tags</Header>}>
          <SpaceBetween size="m">
            <Checkbox checked={deletionProtection} onChange={({ detail }) => setDeletionProtection(detail.checked)}>
              Enable deletion protection
            </Checkbox>
            <FormField label="Tags">
              <S3TagsEditor tags={tags} onChange={setTags} max={50} />
            </FormField>
          </SpaceBetween>
        </Container>
      </SpaceBetween>
    </Form>
  );
}
