"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Form from "@cloudscape-design/components/form";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { refreshVpc, routeTableHref, vpcCrumbs } from "@/components/vpc";
import { api } from "@/lib/api";
import type { RouteTable, Subnet } from "@/lib/vpc";

export default function EditAssociationsPage() {
  return (
    <Suspense>
      <Loader />
    </Suspense>
  );
}

function Loader() {
  const id = useSearchParams().get("id") ?? "";
  const { data: r, error, isLoading } = useApi<RouteTable>(id ? `/api/vpc/route-table?id=${encodeURIComponent(id)}` : null, { revalidateOnFocus: false });
  const subnets = useApi<{ subnets: Subnet[] }>(r ? `/api/vpc/subnets?vpc=${r.vpcId}` : null, { revalidateOnFocus: false }).data?.subnets;
  useBreadcrumbs(vpcCrumbs("route-tables", { text: id, href: routeTableHref(id) }, { text: "Edit subnet associations", href: `/vpc/route-tables/associations?id=${id}` }));
  if (isLoading || (r && !subnets)) return <StatusIndicator type="loading">Loading route table</StatusIndicator>;
  if (error || !r || !subnets) return <Alert type="error" header="Couldn't load the route table">{error?.message}</Alert>;
  return <AssociationsForm r={r} subnets={subnets} />;
}

function AssociationsForm({ r, subnets }: { r: RouteTable; subnets: Subnet[] }) {
  const router = useRouter();
  const run = useAction();
  const [selected, setSelected] = useState(subnets.filter((s) => r.subnets.some((a) => a.subnetId === s.id)));
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const save = async () => {
    setBusy(true);
    const res = await run(() => api(`/api/vpc/route-table?id=${r.id}`, { method: "PUT", body: JSON.stringify({ subnetIds: selected.map((s) => s.id) }) }), `You have successfully updated subnet associations for ${r.id}${r.name ? ` / ${r.name}` : ""}.`, {
      successPath: routeTableHref(r.id, "associations"),
      inlineError: true,
    });
    setBusy(false);
    if (!res.ok) return setFailure(res.error);
    await refreshVpc();
    router.push(routeTableHref(r.id, "associations"));
  };
  return (
    <Form
      header={<Header variant="h1" description="Change which subnets are associated with this route table.">Edit subnet associations</Header>}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push(routeTableHref(r.id, "associations"))}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={save}>
            Save associations
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={failure} />
        <Table
          header={<Header variant="h2" counter={`(${selected.length}/${subnets.length})`}>Available subnets</Header>}
          items={subnets}
          trackBy="id"
          selectionType="multi"
          selectedItems={selected}
          onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
          ariaLabels={{ itemSelectionLabel: (_, s) => s.id, allItemsSelectionLabel: () => "Select all subnets", selectionGroupLabel: "Subnets" }}
          columnDefinitions={[
            { id: "name", header: "Name", cell: (s) => s.name || "-" },
            { id: "id", header: "Subnet ID", cell: (s) => s.id },
            { id: "cidr", header: "IPv4 CIDR", cell: (s) => s.cidr },
            { id: "rtb", header: "Route table ID", cell: (s) => s.routeTableId ?? "-" },
          ]}
          empty={<Box textAlign="center" color="inherit">This VPC has no subnets.</Box>}
        />
        {selected.length > 0 && <Box>Selected subnets: {selected.map((s) => s.id).join(", ")}</Box>}
      </SpaceBetween>
    </Form>
  );
}
