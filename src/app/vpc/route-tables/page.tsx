"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import { ConsoleLink } from "@/components/ConsoleLink";
import { TagsModal } from "@/components/ec2";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { refreshVpc, ResourceTable, routeTableHref, subnetHref, vpcCrumbs, vpcHref } from "@/components/vpc";
import { DeleteRouteTableModal, SetMainModal } from "@/components/vpc-delete";
import type { RouteTable } from "@/lib/vpc";

type Kind = "tags" | "delete" | "main";

export default function RouteTablesPage() {
  useBreadcrumbs(vpcCrumbs("route-tables"));
  const router = useRouter();
  const { data, isLoading, mutate } = useApi<{ routeTables: RouteTable[] }>("/api/vpc/route-tables");
  const [action, setAction] = useState<{ kind: Kind; table: RouteTable; clear: () => void } | null>(null);
  return (
    <>
      <ResourceTable<RouteTable>
        title="Route tables"
        noun="route table"
        items={data?.routeTables}
        loading={isLoading}
        trackBy="id"
        onRefresh={() => mutate()}
        text={(r) => [r.id, r.name, r.vpcId, ...r.subnets.map((s) => s.subnetId), ...r.tags.flatMap((t) => [t.key, t.value])]}
        actions={(selected, clear) => {
          const t = selected[0];
          return (
            <>
              <ButtonDropdown
                items={[
                  { id: "main", text: "Set main route table", disabled: !t || t.main },
                  { id: "associations", text: "Edit subnet associations", disabled: !t },
                  { id: "routes", text: "Edit routes", disabled: !t },
                  { id: "tags", text: "Manage tags", disabled: !t },
                  { id: "delete", text: "Delete route table", disabled: !t },
                ]}
                onItemClick={({ detail }) => {
                  if (detail.id === "routes" || detail.id === "associations") router.push(`/vpc/route-tables/${detail.id}?id=${t.id}`);
                  else setAction({ kind: detail.id as Kind, table: t, clear });
                }}
              >
                Actions
              </ButtonDropdown>
              <Button variant="primary" onClick={() => router.push("/vpc/route-tables/create")}>
                Create route table
              </Button>
            </>
          );
        }}
        columns={[
          { id: "name", header: "Name", sortingField: "name", cell: (r) => r.name || "-" },
          { id: "id", header: "Route table ID", sortingField: "id", cell: (r) => <ConsoleLink href={routeTableHref(r.id)}>{r.id}</ConsoleLink> },
          {
            id: "subnets",
            header: "Explicit subnet associations",
            cell: (r) =>
              r.subnets.length === 0 ? "-" : r.subnets.length === 1 ? <ConsoleLink href={subnetHref(r.subnets[0].subnetId)}>{r.subnets[0].subnetId}</ConsoleLink> : `${r.subnets.length} subnets`,
          },
          { id: "edge", header: "Edge associations", cell: () => "-" },
          { id: "main", header: "Main", sortingField: "main", cell: (r) => (r.main ? "Yes" : "No") },
          { id: "vpc", header: "VPC", sortingField: "vpcId", cell: (r) => <ConsoleLink href={vpcHref(r.vpcId)}>{r.vpcId}</ConsoleLink> },
          { id: "owner", header: "Owner ID", cell: (r) => r.ownerId },
        ]}
      />
      {action?.kind === "tags" && <TagsModal resourceId={action.table.id} tags={action.table.tags} title="Manage tags" onDismiss={() => setAction(null)} onSaved={refreshVpc} />}
      {action?.kind === "delete" && <DeleteRouteTableModal table={action.table} onDismiss={() => setAction(null)} onDone={() => (action.clear(), setAction(null))} />}
      {action?.kind === "main" && <SetMainModal table={action.table} onDismiss={() => setAction(null)} />}
    </>
  );
}
