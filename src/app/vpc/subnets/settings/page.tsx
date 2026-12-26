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
import { refreshVpc, subnetHref, vpcCrumbs } from "@/components/vpc";
import { api } from "@/lib/api";
import type { Subnet } from "@/lib/vpc";

export default function EditSubnetSettingsPage() {
  return (
    <Suspense>
      <Loader />
    </Suspense>
  );
}

function Loader() {
  const id = useSearchParams().get("id") ?? "";
  const { data, error, isLoading } = useApi<{ subnets: Subnet[] }>("/api/vpc/subnets", { revalidateOnFocus: false });
  useBreadcrumbs(vpcCrumbs("subnets", { text: id, href: subnetHref(id) }, { text: "Edit subnet settings", href: `/vpc/subnets/settings?id=${id}` }));
  const s = data?.subnets.find((x) => x.id === id);
  if (isLoading) return <StatusIndicator type="loading">Loading subnet</StatusIndicator>;
  if (error || !s) return <Alert type="error" header="Couldn't load the subnet">{error?.message ?? `The subnet ID '${id}' does not exist.`}</Alert>;
  return <SettingsForm s={s} />;
}

function SettingsForm({ s }: { s: Subnet }) {
  const router = useRouter();
  const run = useAction();
  const [mapPublicIp, setMapPublicIp] = useState(s.mapPublicIp);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const save = async () => {
    setBusy(true);
    const r = await run(() => api(`/api/vpc/subnet?id=${s.id}`, { method: "PATCH", body: JSON.stringify({ mapPublicIp }) }), `You have successfully changed subnet settings: Enable auto-assign public IPv4 address for ${s.id}.`.replace("Enable", mapPublicIp ? "Enable" : "Disable"), { successPath: subnetHref(s.id), inlineError: true });
    setBusy(false);
    if (!r.ok) return setFailure(r.error);
    await refreshVpc();
    router.push(subnetHref(s.id));
  };
  return (
    <Form
      header={<Header variant="h1">Edit subnet settings</Header>}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push(subnetHref(s.id))}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={save}>
            Save
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={failure} />
        <Container header={<Header variant="h2">Subnet</Header>}>
          <SpaceBetween size="s">
            <Field label="Subnet ID">{s.id}</Field>
            <Field label="Name">{s.name || "-"}</Field>
          </SpaceBetween>
        </Container>
        <Container header={<Header variant="h2">Auto-assign IP settings</Header>}>
          <FormField description="Enable the subnet to automatically assign a public IPv4 address to new network interfaces, such as those of instances launched in it.">
            <Checkbox checked={mapPublicIp} onChange={({ detail }) => setMapPublicIp(detail.checked)}>
              Enable auto-assign public IPv4 address
            </Checkbox>
          </FormField>
        </Container>
      </SpaceBetween>
    </Form>
  );
}
