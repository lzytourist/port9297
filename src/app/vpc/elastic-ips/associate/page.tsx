"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { refreshVpc, vpcCrumbs } from "@/components/vpc";
import { api } from "@/lib/api";
import type { InstanceSummary } from "@/lib/ec2";
import type { ElasticIp } from "@/lib/vpc";

type Eni = { id: string; description: string; instanceId?: string; vpcId: string; privateIps: string[] };

export default function AssociateElasticIpPage() {
  return (
    <Suspense>
      <Associate />
    </Suspense>
  );
}

function Associate() {
  const id = useSearchParams().get("id") ?? "";
  useBreadcrumbs(vpcCrumbs("elastic-ips", { text: id, href: "/vpc/elastic-ips" }, { text: "Associate Elastic IP address", href: `/vpc/elastic-ips/associate?id=${id}` }));
  const router = useRouter();
  const run = useAction();
  const eip = useApi<{ addresses: ElasticIp[] }>("/api/vpc/addresses").data?.addresses.find((a) => a.allocationId === id);
  const instances = useApi<{ instances: InstanceSummary[] }>("/api/ec2/instances").data?.instances.filter((i) => i.state === "running" || i.state === "stopped" || i.state === "pending");
  const enis = useApi<{ networkInterfaces: Eni[] }>("/api/vpc/network-interfaces").data?.networkInterfaces;
  const [kind, setKind] = useState<"instance" | "eni">("instance");
  const [targetId, setTargetId] = useState("");
  const [privateIp, setPrivateIp] = useState("");
  const [reassociate, setReassociate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const instance = instances?.find((i) => i.id === targetId);
  const eni = enis?.find((n) => n.id === targetId);
  const ips = kind === "instance" ? (enis ?? []).filter((n) => n.instanceId === targetId).flatMap((n) => n.privateIps) : (eni?.privateIps ?? []);
  const submit = async () => {
    setBusy(true);
    const body = kind === "instance" ? { instanceId: targetId, privateIp, allowReassociation: reassociate } : { networkInterfaceId: targetId, privateIp, allowReassociation: reassociate };
    const r = await run(() => api<{ associationId: string }>(`/api/vpc/address?id=${id}`, { method: "PUT", body: JSON.stringify(body) }), `Elastic IP address associated successfully. Elastic IP address ${eip?.publicIp ?? id} has been associated with ${targetId}.`, {
      successPath: "/vpc/elastic-ips",
      inlineError: true,
    });
    setBusy(false);
    if (!r.ok) return setFailure(r.error);
    await refreshVpc();
    router.push("/vpc/elastic-ips");
  };
  return (
    <Form
      header={<Header variant="h1" description="Choose the instance or network interface to associate to this Elastic IP address.">Associate Elastic IP address</Header>}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/vpc/elastic-ips")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={!targetId} onClick={submit}>
            Associate
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={failure} />
        <Container header={<Header variant="h2">Elastic IP address: {eip?.publicIp ?? id}</Header>}>
          <SpaceBetween size="l">
            <FormField label="Resource type" description="Choose the type of resource with which to associate the Elastic IP address.">
              <RadioGroup
                value={kind}
                onChange={({ detail }) => {
                  setKind(detail.value as "instance" | "eni");
                  setTargetId("");
                  setPrivateIp("");
                }}
                items={[
                  { value: "instance", label: "Instance" },
                  { value: "eni", label: "Network interface" },
                ]}
              />
            </FormField>
            {eip?.associationId && !reassociate && (
              <Alert type="info">This Elastic IP address is associated with {eip.instanceId ?? eip.networkInterfaceId}. To move it, allow reassociation below.</Alert>
            )}
            {kind === "instance" ? (
              <FormField label="Instance">
                <Select
                  selectedOption={instance ? { value: instance.id, label: instance.id, description: instance.name || undefined } : null}
                  placeholder="Choose an instance"
                  filteringType="auto"
                  statusType={instances ? "finished" : "loading"}
                  options={(instances ?? []).map((i) => ({ value: i.id, label: i.id, description: `${i.name ? `${i.name} · ` : ""}${i.state}` }))}
                  onChange={({ detail }) => {
                    setTargetId(detail.selectedOption.value!);
                    setPrivateIp("");
                  }}
                />
              </FormField>
            ) : (
              <FormField label="Network interface">
                <Select
                  selectedOption={eni ? { value: eni.id, label: eni.id } : null}
                  placeholder="Choose a network interface"
                  filteringType="auto"
                  statusType={enis ? "finished" : "loading"}
                  options={(enis ?? []).map((n) => ({ value: n.id, label: n.id, description: n.description || n.instanceId || n.vpcId }))}
                  onChange={({ detail }) => {
                    setTargetId(detail.selectedOption.value!);
                    setPrivateIp("");
                  }}
                />
              </FormField>
            )}
            <FormField label="Private IP address" description="The private IP address with which to associate the Elastic IP address.">
              <Select
                selectedOption={privateIp ? { value: privateIp, label: privateIp } : null}
                placeholder="Choose a private IP address"
                disabled={!targetId}
                options={ips.map((ip) => ({ value: ip, label: ip }))}
                onChange={({ detail }) => setPrivateIp(detail.selectedOption.value!)}
              />
            </FormField>
            <FormField label="Reassociation" description="Specify whether the Elastic IP address can be reassociated with a different resource if it is already associated with a resource.">
              <Checkbox checked={reassociate} onChange={({ detail }) => setReassociate(detail.checked)}>
                Allow this Elastic IP address to be reassociated
              </Checkbox>
            </FormField>
            {eip && <Field label="Allocation ID">{eip.allocationId}</Field>}
          </SpaceBetween>
        </Container>
      </SpaceBetween>
    </Form>
  );
}
