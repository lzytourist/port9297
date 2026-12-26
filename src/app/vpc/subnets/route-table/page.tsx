"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { refreshVpc, subnetHref, vpcCrumbs } from "@/components/vpc";
import { RoutesTable } from "@/components/vpc-routes";
import { api } from "@/lib/api";
import type { RouteTable, Subnet } from "@/lib/vpc";

export default function EditSubnetRouteTablePage() {
  return (
    <Suspense>
      <Loader />
    </Suspense>
  );
}

function Loader() {
  const id = useSearchParams().get("id") ?? "";
  const { data, error, isLoading } = useApi<{ subnets: Subnet[] }>("/api/vpc/subnets", { revalidateOnFocus: false });
  useBreadcrumbs(vpcCrumbs("subnets", { text: id, href: subnetHref(id) }, { text: "Edit route table association", href: `/vpc/subnets/route-table?id=${id}` }));
  const s = data?.subnets.find((x) => x.id === id);
  if (isLoading) return <StatusIndicator type="loading">Loading subnet</StatusIndicator>;
  if (error || !s) return <Alert type="error" header="Couldn't load the subnet">{error?.message ?? `The subnet ID '${id}' does not exist.`}</Alert>;
  return <AssociationForm s={s} />;
}

function AssociationForm({ s }: { s: Subnet }) {
  const router = useRouter();
  const run = useAction();
  const tables = useApi<{ routeTables: RouteTable[] }>(`/api/vpc/route-tables?vpc=${s.vpcId}`).data?.routeTables;
  const [rtb, setRtb] = useState(s.routeTableId ?? "");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const chosen = tables?.find((t) => t.id === rtb);
  const save = async () => {
    setBusy(true);
    const r = await run(() => api(`/api/vpc/subnet?id=${s.id}`, { method: "PATCH", body: JSON.stringify({ routeTableId: rtb }) }), `You have successfully changed the route table association for ${s.id}.`, { successPath: subnetHref(s.id), inlineError: true });
    setBusy(false);
    if (!r.ok) return setFailure(r.error);
    await refreshVpc();
    router.push(subnetHref(s.id));
  };
  return (
    <Form
      header={<Header variant="h1">Edit route table association</Header>}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push(subnetHref(s.id))}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={!rtb} onClick={save}>
            Save
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={failure} />
        <Container header={<Header variant="h2">Subnet route table settings</Header>}>
          <SpaceBetween size="m">
            <Field label="Subnet ID">{s.id}</Field>
            <FormField label="Route table ID" description="A subnet uses its VPC's main route table unless it's associated with another one.">
              <Select
                selectedOption={chosen ? { value: chosen.id, label: `${chosen.id}${chosen.name ? ` / ${chosen.name}` : ""}` } : null}
                statusType={tables ? "finished" : "loading"}
                options={(tables ?? []).map((t) => ({ value: t.id, label: `${t.id}${t.name ? ` / ${t.name}` : ""}`, description: t.main ? "Main route table" : undefined }))}
                onChange={({ detail }) => setRtb(detail.selectedOption.value!)}
              />
            </FormField>
          </SpaceBetween>
        </Container>
        {chosen && <RoutesTable routes={chosen.routes} header={<Header variant="h2" counter={`(${chosen.routes.length})`}>Routes</Header>} />}
      </SpaceBetween>
    </Form>
  );
}
