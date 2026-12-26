"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { TagsModal } from "@/components/ec2";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { refreshVpc, ResourceTable, State, subnetHref, vpcCrumbs, vpcHref } from "@/components/vpc";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { NatGateway } from "@/lib/vpc";

export default function NatGatewaysPage() {
  useBreadcrumbs(vpcCrumbs("nat-gateways"));
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ natGateways: NatGateway[] }>("/api/vpc/nat-gateways", {
    refreshInterval: (d) => (d?.natGateways.some((n) => n.state === "pending" || n.state === "deleting") ? 2000 : 0),
  });
  const [action, setAction] = useState<{ kind: "tags" | "delete"; nat: NatGateway } | null>(null);
  const label = (n: NatGateway) => `${n.id}${n.name ? ` / ${n.name}` : ""}`;
  return (
    <>
      <ResourceTable<NatGateway>
        title="NAT gateways"
        noun="NAT gateway"
        items={data?.natGateways}
        loading={isLoading}
        trackBy="id"
        onRefresh={() => mutate()}
        text={(n) => [n.id, n.name, n.state, n.vpcId, n.subnetId, n.publicIp ?? "", n.privateIp ?? "", ...n.tags.flatMap((t) => [t.key, t.value])]}
        actions={(selected) => {
          const n = selected[0];
          const gone = !n || n.state === "deleted" || n.state === "deleting";
          return (
            <>
              <ButtonDropdown
                items={[
                  { id: "tags", text: "Manage tags", disabled: gone },
                  { id: "delete", text: "Delete NAT gateway", disabled: gone },
                ]}
                onItemClick={({ detail }) => setAction({ kind: detail.id as "tags" | "delete", nat: n })}
              >
                Actions
              </ButtonDropdown>
              <Button variant="primary" onClick={() => router.push("/vpc/nat-gateways/create")}>
                Create NAT gateway
              </Button>
            </>
          );
        }}
        columns={[
          { id: "name", header: "Name", sortingField: "name", cell: (n) => n.name || "-" },
          { id: "id", header: "NAT gateway ID", sortingField: "id", cell: (n) => n.id },
          { id: "type", header: "Connectivity type", cell: (n) => (n.connectivity === "private" ? "Private" : "Public") },
          { id: "state", header: "State", sortingField: "state", cell: (n) => <State state={n.state} /> },
          { id: "message", header: "State message", cell: (n) => n.stateMessage ?? "-" },
          { id: "public", header: "Primary public IPv4 address", cell: (n) => n.publicIp ?? "-" },
          { id: "private", header: "Primary private IPv4 address", cell: (n) => n.privateIp ?? "-" },
          { id: "eni", header: "Primary network interface ID", cell: (n) => n.networkInterfaceId ?? "-" },
          { id: "vpc", header: "VPC", cell: (n) => <ConsoleLink href={vpcHref(n.vpcId)}>{n.vpcId}</ConsoleLink> },
          { id: "subnet", header: "Subnet", cell: (n) => <ConsoleLink href={subnetHref(n.subnetId)}>{n.subnetId}</ConsoleLink> },
          { id: "created", header: "Created", sortingField: "createdAt", cell: (n) => (n.createdAt ? formatDate(n.createdAt) : "-") },
        ]}
      />
      {action?.kind === "tags" && <TagsModal resourceId={action.nat.id} tags={action.nat.tags} title="Manage tags" onDismiss={() => setAction(null)} onSaved={refreshVpc} />}
      {action?.kind === "delete" && (
        <ConfirmModal
          visible
          title={`Delete NAT gateway ${action.nat.id}`}
          confirmLabel="Delete"
          confirmPhrase="delete"
          warning="Deleting the NAT gateway disassociates its Elastic IP address, but doesn't release it. Routes that point to the NAT gateway stay, in the blackhole state, until you change them."
          onDismiss={() => setAction(null)}
          onConfirm={async () => {
            await run(() => api(`/api/vpc/nat-gateways?id=${action.nat.id}`, { method: "DELETE" }), `Deleting ${label(action.nat)}.`);
            await refreshVpc();
            setAction(null);
          }}
        >
          <Box>
            Are you sure that you want to delete <b>{label(action.nat)}</b>?
          </Box>
        </ConfirmModal>
      )}
    </>
  );
}
