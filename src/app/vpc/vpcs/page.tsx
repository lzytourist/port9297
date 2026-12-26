"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import { ConsoleLink } from "@/components/ConsoleLink";
import { TagsModal } from "@/components/ec2";
import { useBreadcrumbs } from "@/components/PageChrome";
import { refreshVpc, ResourceTable, routeTableHref, State, useVpcs, vpcCrumbs, vpcHref } from "@/components/vpc";
import { DeleteVpcModal } from "@/components/vpc-delete";
import type { Vpc } from "@/lib/vpc";

export default function VpcsPage() {
  useBreadcrumbs(vpcCrumbs("vpcs"));
  const router = useRouter();
  const { data, isLoading, mutate } = useVpcs();
  const [action, setAction] = useState<{ kind: "tags" | "delete"; vpc: Vpc; clear: () => void } | null>(null);
  return (
    <>
      <ResourceTable<Vpc>
        title="Your VPCs"
        noun="VPC"
        items={data?.vpcs}
        loading={isLoading}
        trackBy="id"
        onRefresh={() => mutate()}
        text={(v) => [v.id, v.name, v.cidr, v.state, ...v.tags.flatMap((t) => [t.key, t.value])]}
        actions={(selected, clear) => (
          <>
            <ButtonDropdown
              items={[
                { id: "settings", text: "Edit VPC settings", disabled: selected.length !== 1 },
                { id: "tags", text: "Manage tags", disabled: selected.length !== 1 },
                { id: "delete", text: "Delete VPC", disabled: selected.length !== 1 },
              ]}
              onItemClick={({ detail }) => {
                const vpc = selected[0];
                if (detail.id === "settings") router.push(`/vpc/vpcs/settings?id=${vpc.id}`);
                else setAction({ kind: detail.id as "tags" | "delete", vpc, clear });
              }}
            >
              Actions
            </ButtonDropdown>
            <Button variant="primary" onClick={() => router.push("/vpc/vpcs/create")}>
              Create VPC
            </Button>
          </>
        )}
        columns={[
          { id: "name", header: "Name", sortingField: "name", cell: (v) => v.name || "-" },
          { id: "id", header: "VPC ID", sortingField: "id", cell: (v) => <ConsoleLink href={vpcHref(v.id)}>{v.id}</ConsoleLink> },
          { id: "state", header: "State", sortingField: "state", cell: (v) => <State state={v.state} /> },
          { id: "cidr", header: "IPv4 CIDR", sortingField: "cidr", cell: (v) => v.cidr },
          { id: "dhcp", header: "DHCP option set", cell: (v) => v.dhcpOptionsId ?? "-" },
          { id: "rtb", header: "Main route table", cell: (v) => (v.mainRouteTableId ? <ConsoleLink href={routeTableHref(v.mainRouteTableId)}>{v.mainRouteTableId}</ConsoleLink> : "-") },
          { id: "acl", header: "Main network ACL", cell: (v) => v.mainNetworkAclId ?? "-" },
          { id: "tenancy", header: "Tenancy", cell: (v) => v.tenancy },
          { id: "default", header: "Default VPC", sortingField: "isDefault", cell: (v) => (v.isDefault ? "Yes" : "No") },
          { id: "owner", header: "Owner ID", cell: (v) => v.ownerId },
        ]}
      />
      {action?.kind === "tags" && <TagsModal resourceId={action.vpc.id} tags={action.vpc.tags} title="Manage tags" onDismiss={() => setAction(null)} onSaved={refreshVpc} />}
      {action?.kind === "delete" && (
        <DeleteVpcModal
          vpc={action.vpc}
          onDismiss={() => setAction(null)}
          onDone={() => {
            action.clear();
            setAction(null);
          }}
        />
      )}
    </>
  );
}
