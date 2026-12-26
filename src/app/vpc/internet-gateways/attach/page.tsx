"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { refreshVpc, useVpcs, vpcCrumbs, vpcLabel } from "@/components/vpc";
import { api } from "@/lib/api";
import type { InternetGateway } from "@/lib/vpc";

export default function AttachInternetGatewayPage() {
  return (
    <Suspense>
      <Attach />
    </Suspense>
  );
}

function Attach() {
  const id = useSearchParams().get("id") ?? "";
  useBreadcrumbs(vpcCrumbs("internet-gateways", { text: id, href: "/vpc/internet-gateways" }, { text: "Attach to VPC", href: `/vpc/internet-gateways/attach?id=${id}` }));
  const router = useRouter();
  const run = useAction();
  const vpcs = useVpcs().data?.vpcs;
  const igws = useApi<{ internetGateways: InternetGateway[] }>("/api/vpc/internet-gateways").data?.internetGateways;
  // A VPC can have one internet gateway: offer only the VPCs without one.
  const available = (vpcs ?? []).filter((v) => !(igws ?? []).some((g) => g.vpcId === v.id));
  const [vpcId, setVpcId] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const chosen = available.find((v) => v.id === vpcId);
  const submit = async () => {
    setBusy(true);
    const r = await run(() => api(`/api/vpc/internet-gateway?id=${id}`, { method: "PUT", body: JSON.stringify({ vpcId }) }), `Internet gateway ${id} successfully attached to ${vpcId}.`, { successPath: "/vpc/internet-gateways", inlineError: true });
    setBusy(false);
    if (!r.ok) return setFailure(r.error);
    await refreshVpc();
    router.push("/vpc/internet-gateways");
  };
  return (
    <Form
      header={<Header variant="h1" description="Attach an internet gateway to a VPC to enable the VPC to communicate with the internet. Specify the VPC to attach below.">Attach to VPC ({id})</Header>}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/vpc/internet-gateways")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={!vpcId} onClick={submit}>
            Attach internet gateway
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={failure} />
        <Container header={<Header variant="h2">VPC</Header>}>
          <FormField label="Available VPCs" description="Attach the internet gateway to this VPC.">
            <Select
              selectedOption={chosen ? { value: chosen.id, label: vpcLabel(chosen) } : null}
              placeholder="Select a VPC"
              filteringType="auto"
              statusType={vpcs && igws ? "finished" : "loading"}
              empty="No VPCs without an internet gateway"
              options={available.map((v) => ({ value: v.id, label: vpcLabel(v), description: v.cidr }))}
              onChange={({ detail }) => setVpcId(detail.selectedOption.value!)}
            />
          </FormField>
        </Container>
      </SpaceBetween>
    </Form>
  );
}
