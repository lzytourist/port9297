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
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { refreshVpc, vpcCrumbs, vpcHref, vpcLabel } from "@/components/vpc";
import { api } from "@/lib/api";
import type { VpcDetails } from "@/lib/vpc";

export default function EditVpcSettingsPage() {
  return (
    <Suspense>
      <EditVpcSettings />
    </Suspense>
  );
}

function EditVpcSettings() {
  const id = useSearchParams().get("id") ?? "";
  const { data: v, error, isLoading } = useApi<VpcDetails>(id ? `/api/vpc/vpc?id=${encodeURIComponent(id)}` : null, { revalidateOnFocus: false });
  useBreadcrumbs(vpcCrumbs("vpcs", { text: id, href: vpcHref(id) }, { text: "Edit VPC settings", href: `/vpc/vpcs/settings?id=${id}` }));
  if (isLoading) return <StatusIndicator type="loading">Loading VPC</StatusIndicator>;
  if (error || !v) return <Alert type="error" header="Couldn't load the VPC">{error?.message}</Alert>;
  return <SettingsForm v={v} />;
}

function SettingsForm({ v }: { v: VpcDetails }) {
  const router = useRouter();
  const run = useAction();
  const [support, setSupport] = useState(v.dnsSupport);
  const [hostnames, setHostnames] = useState(v.dnsHostnames);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const save = async () => {
    setBusy(true);
    const r = await run(() => api(`/api/vpc/vpc?id=${v.id}`, { method: "PATCH", body: JSON.stringify({ dnsSupport: support, dnsHostnames: hostnames }) }), `You have successfully modified the settings for ${v.id}.`, { successPath: vpcHref(v.id), inlineError: true });
    setBusy(false);
    if (!r.ok) return setFailure(r.error);
    await refreshVpc();
    router.push(vpcHref(v.id));
  };
  return (
    <Form
      header={<Header variant="h1">Edit VPC settings</Header>}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push(vpcHref(v.id))}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={hostnames && !support} onClick={save}>
            Save
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={failure} />
        <Container header={<Header variant="h2">VPC details</Header>}>
          <Field label="VPC ID">{vpcLabel(v)}</Field>
        </Container>
        <Container header={<Header variant="h2">DHCP settings</Header>}>
          <Field label="DHCP option set">{v.dhcpOptionsId ?? "-"}</Field>
        </Container>
        <Container header={<Header variant="h2">DNS settings</Header>}>
          <FormField errorText={hostnames && !support ? "DNS hostnames need DNS resolution. Enable DNS resolution too." : undefined}>
            <SpaceBetween size="xs">
              <Checkbox checked={support} onChange={({ detail }) => setSupport(detail.checked)}>
                Enable DNS resolution
              </Checkbox>
              <Checkbox checked={hostnames} onChange={({ detail }) => setHostnames(detail.checked)}>
                Enable DNS hostnames
              </Checkbox>
            </SpaceBetween>
          </FormField>
        </Container>
      </SpaceBetween>
    </Form>
  );
}
