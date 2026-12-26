"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import { ConsoleLink } from "@/components/ConsoleLink";
import { TagsModal } from "@/components/ec2";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { DeleteSubnetsModal } from "@/components/vpc-delete";
import { refreshVpc, ResourceTable, routeTableHref, State, subnetHref, vpcCrumbs, vpcHref } from "@/components/vpc";
import type { Subnet } from "@/lib/vpc";

export default function SubnetsPage() {
  useBreadcrumbs(vpcCrumbs("subnets"));
  const router = useRouter();
  const { data, isLoading, mutate } = useApi<{ subnets: Subnet[] }>("/api/vpc/subnets");
  const [action, setAction] = useState<{ kind: "tags" | "delete"; subnets: Subnet[]; clear: () => void } | null>(null);
  return (
    <>
      <ResourceTable<Subnet>
        title="Subnets"
        noun="subnet"
        selection="multi"
        items={data?.subnets}
        loading={isLoading}
        trackBy="id"
        onRefresh={() => mutate()}
        text={(s) => [s.id, s.name, s.cidr, s.vpcId, s.az, s.state, ...s.tags.flatMap((t) => [t.key, t.value])]}
        actions={(selected, clear) => (
          <>
            <ButtonDropdown
              items={[
                { id: "settings", text: "Edit subnet settings", disabled: selected.length !== 1 },
                { id: "route-table", text: "Edit route table association", disabled: selected.length !== 1 },
                { id: "tags", text: "Manage tags", disabled: selected.length !== 1 },
                { id: "delete", text: "Delete subnet", disabled: !selected.length },
              ]}
              onItemClick={({ detail }) => {
                if (detail.id === "settings" || detail.id === "route-table") router.push(`/vpc/subnets/${detail.id}?id=${selected[0].id}`);
                else setAction({ kind: detail.id as "tags" | "delete", subnets: [...selected], clear });
              }}
            >
              Actions
            </ButtonDropdown>
            <Button variant="primary" onClick={() => router.push("/vpc/subnets/create")}>
              Create subnet
            </Button>
          </>
        )}
        columns={[
          { id: "name", header: "Name", sortingField: "name", cell: (s) => s.name || "-" },
          { id: "id", header: "Subnet ID", sortingField: "id", cell: (s) => <ConsoleLink href={subnetHref(s.id)}>{s.id}</ConsoleLink> },
          { id: "state", header: "State", cell: (s) => <State state={s.state} /> },
          { id: "vpc", header: "VPC", sortingField: "vpcId", cell: (s) => <ConsoleLink href={vpcHref(s.vpcId)}>{s.vpcId}</ConsoleLink> },
          { id: "cidr", header: "IPv4 CIDR", sortingField: "cidr", cell: (s) => s.cidr },
          { id: "ips", header: "Available IPv4 addresses", sortingField: "availableIps", cell: (s) => s.availableIps },
          { id: "az", header: "Availability Zone", sortingField: "az", cell: (s) => s.az },
          { id: "azId", header: "Availability Zone ID", cell: (s) => s.azId ?? "-" },
          { id: "rtb", header: "Route table", cell: (s) => (s.routeTableId ? <ConsoleLink href={routeTableHref(s.routeTableId)}>{s.routeTableId}</ConsoleLink> : "-") },
          { id: "acl", header: "Network ACL", cell: (s) => s.networkAclId ?? "-" },
          { id: "default", header: "Default subnet", cell: (s) => (s.isDefault ? "Yes" : "No") },
          { id: "public", header: "Auto-assign public IPv4 address", cell: (s) => (s.mapPublicIp ? "Yes" : "No") },
        ]}
      />
      {action?.kind === "tags" && <TagsModal resourceId={action.subnets[0].id} tags={action.subnets[0].tags} title="Manage tags" onDismiss={() => setAction(null)} onSaved={refreshVpc} />}
      {action?.kind === "delete" && <DeleteSubnetsModal subnets={action.subnets} onDismiss={() => setAction(null)} onDone={() => (action.clear(), setAction(null))} />}
    </>
  );
}
